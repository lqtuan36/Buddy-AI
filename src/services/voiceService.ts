import {
  VoicePreference,
  FemaleVoiceId,
  VoiceContextType,
  VoiceStyleMode,
} from '../types/domain';
import {
  resolveOfficialBuddyVoiceName,
  resolveStyleModeFromContext,
  classifyTtsError,
  TtsErrorCategory,
} from './firebaseAiTtsService';
import {
  BUDDY_VOICE_VERSION,
  OFFICIAL_BUDDY_VOICE_ID,
  canonicalizeVietnameseTextForLookup,
} from './brandVoiceIdentity';
import { audioAssetStore, AudioAssetError } from './audioAssetStore';

export type { VoiceStyleMode };

export type VoiceSpeakContext = VoiceContextType | 'podcast';

export interface VoicePlaybackState {
  status: 'idle' | 'loading' | 'playing' | 'speaking' | 'paused' | 'error';
  isPlaying: boolean;
  isLoading: boolean;
  isPaused: boolean;
  currentText: string;
  lastSpokenText: string;
  currentContext: VoiceSpeakContext;
  currentStyleMode: VoiceStyleMode;
  activeEngine:
    | 'spark-static-audio'
    | 'firebase-ai-logic-tts'
    | 'gemini-server-tts'
    | 'browser-vi-tts'
    | 'none';
  activeVoiceLabel: string;
  activeAudioSourceLabel: string;
  isUsingFallback: boolean;
  activeVoiceId: string;
  requestedVoiceId: string;
  usingFallbackToast: string | null;
  statusMessage: string | null;
  autoplayBlocked: boolean;
  lastErrorCategory?: TtsErrorCategory;
  lastErrorMessage?: string | null;
}

export interface VoiceSpeakResult {
  ok: boolean;
  autoplayBlocked?: boolean;
  cancelled?: boolean;
  superseded?: boolean;
  error?: string;
  errorCategory?: TtsErrorCategory;
  sourceTier?: 'ram' | 'indexeddb' | 'hosting';
  matchedMode?: 'exact' | 'generic_template';
}

export interface VoiceRuntimeCapabilities {
  hasVietnameseMale: boolean;
  hasVietnameseFemale: boolean;
  hasAnyVietnamese: boolean;
  geminiTtsAvailable: boolean;
  firebaseAiConfigured: boolean;
  appCheckInitialized: boolean;
  totalVoicesFound: number;
  voiceAvailabilityNote: string;
}

export interface VoiceQualityCriterion {
  priority: number;
  weightPercent: number;
  title: string;
  description: string;
}

export interface VietnameseVoiceTestCase {
  id: string;
  assetId: string;
  groupLabel: string;
  mode: VoiceStyleMode;
  context: VoiceContextType;
  title: string;
  sampleText: string;
  focusWords: string[];
}

export const VOICE_QUALITY_EVALUATION_CRITERIA: VoiceQualityCriterion[] = [
  {
    priority: 1,
    weightPercent: 40,
    title: 'Phát âm tiếng Việt chuẩn miền Bắc',
    description:
      'Phát âm rõ âm đầu, âm chính, âm cuối và giữ đúng 6 dấu thanh tiếng Việt cho trẻ 6–8 tuổi.',
  },
  {
    priority: 2,
    weightPercent: 30,
    title: 'Ngữ điệu & nhịp điệu tự nhiên',
    description:
      'Ngắt nghỉ hợp lý theo câu ngắn, nhấn nhẹ vào từ khóa hành động, không đọc đều đều như máy.',
  },
  {
    priority: 3,
    weightPercent: 20,
    title: 'Độ rõ chữ & dễ nghe',
    description:
      'Âm lượng ổn định, chữ rõ ràng ở tốc độ 0.85x–1.15x để trẻ dễ làm theo từng bước.',
  },
  {
    priority: 4,
    weightPercent: 10,
    title: 'Bản sắc giọng Buddy thống nhất (Leda)',
    description:
      'Một giọng Leda ấm áp, thân thiện xuyên suốt app và lắng dịu dần khi chúc ngủ ngon.',
  },
];

export const VIETNAMESE_VOICE_TEST_SUITE: VietnameseVoiceTestCase[] = [
  {
    id: 'test-greeting-companion',
    assetId: 'audition-greeting',
    groupLabel: 'Tình huống 1 · Chào hỏi vào app',
    mode: 'companion',
    context: 'greeting',
    title: 'Lời chào buổi sáng thân thiện',
    sampleText:
      'Chào bạn nhỏ! Hôm nay trời nắng ấm lắm, chúng mình cùng chuẩn bị một ngày thật vui nhé!',
    focusWords: ['Chào bạn nhỏ', 'nắng ấm', 'thật vui nhé'],
  },
  {
    id: 'test-task-guide',
    assetId: 'task-pack-bag-step-1',
    groupLabel: 'Tình huống 2 · Hướng dẫn bước',
    mode: 'companion',
    context: 'guide',
    title: 'Hướng dẫn Bước 1 chuẩn bị cặp sách',
    sampleText:
      'Mình mở thời khóa biểu ra xem ngày mai có những môn học nào nhé! Tìm thấy rồi thì tụi mình lấy sách vở bỏ vào cặp thôi!',
    focusWords: ['thời khóa biểu', 'môn học nào', 'bỏ vào cặp'],
  },
  {
    id: 'test-storytelling-bedtime',
    assetId: 'audition-storytelling',
    groupLabel: 'Tình huống 3 · Kể chuyện Podcast',
    mode: 'storytelling',
    context: 'story',
    title: 'Kể chuyện cổ tích ấm áp giờ đi ngủ',
    sampleText:
      'Ngày xửa ngày xưa, trong khu rừng nhỏ rợp bóng cây sồi, có một chú sóc nâu luôn biết nói lời cảm ơn dịu dàng với mọi người.',
    focusWords: ['Ngày xửa ngày xưa', 'rợp bóng', 'dịu dàng'],
  },
  {
    id: 'test-celebration-star',
    assetId: 'audition-celebration',
    groupLabel: 'Tình huống 4 · Khen ngợi & tặng sao',
    mode: 'celebration',
    context: 'celebration',
    title: 'Chúc mừng hoàn thành nhiệm vụ',
    sampleText:
      'Tuyệt vời quá! Chiếc cặp sách của bạn đã gọn gàng sẵn sàng cho ngày mai rồi, mình tặng bạn ngôi sao lấp lánh nhé!',
    focusWords: ['Tuyệt vời quá', 'gọn gàng', 'ngôi sao lấp lánh'],
  },
  {
    id: 'test-goodnight-calm',
    assetId: 'utt-goodnight-calm',
    groupLabel: 'Tình huống 5 · Chúc ngủ ngon lắng dịu',
    mode: 'goodnight',
    context: 'goodnight',
    title: 'Khép truyện và chúc ngủ ngon êm ái',
    sampleText:
      'Câu chuyện tối nay khép lại thật êm rồi. Bạn nhỏ nhắm mắt lại, hít thở thật nhẹ và ngủ một giấc thật ngon nhé.',
    focusWords: ['khép lại thật êm', 'hít thở thật nhẹ', 'giấc thật ngon'],
  },
];

type VoiceStateListener = (
  state: VoicePlaybackState,
  capabilities: VoiceRuntimeCapabilities
) => void;

export function normalizeVietnameseForTts(rawText: string): string {
  return canonicalizeVietnameseTextForLookup(rawText);
}

/**
 * Brand Voice Identity V1.0: Buddy strictly uses single voice Leda.
 */
export function resolveFemaleVoiceId(_pref?: Partial<VoicePreference>): FemaleVoiceId {
  return OFFICIAL_BUDDY_VOICE_ID;
}

export function resolveActiveGeminiVoiceId(_pref?: Partial<VoicePreference>): 'Leda' {
  return OFFICIAL_BUDDY_VOICE_ID;
}

export function splitStoryIntoParagraphSegments(rawText: string): string[] {
  const paragraphs = rawText
    .split(/\n{2,}|\r\n{2,}/)
    .map((p) => normalizeVietnameseForTts(p))
    .filter((p) => p.length > 0);

  if (paragraphs.length > 1) {
    return paragraphs;
  }

  const normalized = normalizeVietnameseForTts(rawText);
  if (normalized.length <= 260) {
    return normalized ? [normalized] : [];
  }

  const sentences = normalized
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';
  for (const s of sentences) {
    if ((current + ' ' + s).trim().length <= 260) {
      current = (current + ' ' + s).trim();
    } else {
      if (current) chunks.push(current);
      current = s;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

class BuddyVoiceService {
  private currentAudio: HTMLAudioElement | null = null;
  private currentObjectUrl: string | null = null;
  private currentAbortController: AbortController | null = null;
  private goodnightFadeTimer: ReturnType<typeof setInterval> | null = null;
  private listeners: Set<VoiceStateListener> = new Set();

  private requestToken = 0;

  private lastRequest: {
    text: string;
    preference: VoicePreference;
    context: VoiceSpeakContext;
    explicitAssetId?: string;
  } | null = null;

  private livePreference: VoicePreference = {
    gender: 'female',
    femaleVoiceId: 'Leda',
    voiceVersion: BUDDY_VOICE_VERSION,
    speechRate: 1.0,
    volume: 0.9,
    muted: false,
    preferServerTts: false,
    updatedAt: new Date().toISOString(),
  };

  private state: VoicePlaybackState = {
    status: 'idle',
    isPlaying: false,
    isLoading: false,
    isPaused: false,
    currentText: '',
    lastSpokenText: '',
    currentContext: 'chat',
    currentStyleMode: 'companion',
    activeEngine: 'spark-static-audio',
    activeVoiceLabel: 'Giọng Buddy duy nhất · Leda',
    activeAudioSourceLabel: `Kho âm thanh tĩnh Leda (${BUDDY_VOICE_VERSION})`,
    isUsingFallback: false,
    activeVoiceId: 'Leda',
    requestedVoiceId: 'Leda',
    usingFallbackToast: null,
    statusMessage: null,
    autoplayBlocked: false,
    lastErrorCategory: 'none',
    lastErrorMessage: null,
  };

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        this.currentAudio = new Audio();
        this.currentAudio.preload = 'auto';
      } catch {
        // Ignore in headless environments
      }
      void audioAssetStore.ensureManifestLoaded().then(() => {
        this.notify();
      });
    }
  }

  public setGeminiTtsAvailable(_available: boolean): void {
    this.notify();
  }

  public getCapabilities(): VoiceRuntimeCapabilities {
    const diag = audioAssetStore.getDiagnostics();
    const ready = diag.manifestLoaded && diag.manifestEntryCount > 0;
    const note = ready
      ? `Kho âm thanh tĩnh giọng Leda (${BUDDY_VOICE_VERSION}) sẵn sàng với ${diag.manifestEntryCount} bản thu (RAM → IndexedDB → Hosting, 0 lượt gọi AI trực tiếp).`
      : 'Đang kiểm tra kho âm thanh tĩnh giọng Leda của Buddy.';

    return {
      hasVietnameseMale: false,
      hasVietnameseFemale: ready,
      hasAnyVietnamese: ready,
      geminiTtsAvailable: ready,
      firebaseAiConfigured: false,
      appCheckInitialized: false,
      totalVoicesFound: ready ? 1 : 0,
      voiceAvailabilityNote: note,
    };
  }

  public getState(): VoicePlaybackState {
    return { ...this.state };
  }

  public subscribe(listener: VoiceStateListener): () => void {
    this.listeners.add(listener);
    listener(this.getState(), this.getCapabilities());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const st = this.getState();
    const caps = this.getCapabilities();
    this.listeners.forEach((fn) => fn(st, caps));
  }

  private updateState(partial: Partial<VoicePlaybackState>): void {
    this.state = { ...this.state, ...partial };
    this.notify();
  }

  public getSelectedVoiceStatus(_preference?: VoicePreference): {
    label: string;
    isExactGenderMatch: boolean;
    engineBadge: string;
    activeVoiceId: string;
  } {
    return {
      label: 'Giọng Buddy duy nhất · Leda (Ấm áp, rõ chữ, thân thiện)',
      isExactGenderMatch: true,
      engineBadge: `Leda · ${BUDDY_VOICE_VERSION}`,
      activeVoiceId: 'Leda',
    };
  }

  public syncLivePreference(nextPref: VoicePreference): void {
    const normalized: VoicePreference = {
      ...nextPref,
      gender: 'female',
      femaleVoiceId: 'Leda',
      voiceVersion: BUDDY_VOICE_VERSION,
    };
    this.livePreference = normalized;

    if (this.lastRequest) {
      this.lastRequest = {
        ...this.lastRequest,
        preference: normalized,
      };
    }

    if (normalized.muted) {
      this.stop();
      return;
    }

    if (this.currentAudio) {
      this.currentAudio.volume = Math.max(0.1, Math.min(1.0, normalized.volume ?? 0.9));
      const baseRate = Math.max(0.8, Math.min(1.25, normalized.speechRate || 1.0));
      this.currentAudio.playbackRate =
        this.state.currentContext === 'goodnight'
          ? Math.max(0.78, Math.min(0.95, baseRate * 0.92))
          : baseRate;
    }
  }

  private getSharedAudioElement(): HTMLAudioElement {
    if (!this.currentAudio) {
      this.currentAudio = new Audio();
      this.currentAudio.preload = 'auto';
    }
    return this.currentAudio;
  }

  public unlockAudioFromUserGesture(): void {
    if (typeof window === 'undefined') return;
    try {
      const audio = this.getSharedAudioElement();
      if (!this.state.isPlaying && !this.state.isLoading && audio.paused) {
        const unlockToken = this.requestToken;
        audio.muted = true;
        audio.src =
          'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
        const p = audio.play();
        if (p !== undefined) {
          p.then(() => {
            // Only reset if no real speak() request superseded this gesture unlock
            if (this.requestToken === unlockToken && !this.state.isPlaying && !this.state.isLoading) {
              audio.pause();
              audio.currentTime = 0;
              audio.muted = false;
            }
          }).catch(() => {
            if (this.requestToken === unlockToken) {
              audio.muted = false;
            }
          });
        } else {
          audio.muted = false;
        }
      }
      if (this.state.autoplayBlocked) {
        this.updateState({ autoplayBlocked: false, usingFallbackToast: null });
      }
    } catch {
      // Ignore unlock errors
    }
  }

  private clearGoodnightFade(): void {
    if (this.goodnightFadeTimer) {
      clearInterval(this.goodnightFadeTimer);
      this.goodnightFadeTimer = null;
    }
  }

  private cleanupAudioResources(): void {
    this.clearGoodnightFade();

    if (this.currentAbortController) {
      try {
        this.currentAbortController.abort();
      } catch {
        // Ignore abort errors
      }
      this.currentAbortController = null;
    }

    if (this.currentAudio) {
      try {
        this.currentAudio.onended = null;
        this.currentAudio.onerror = null;
        this.currentAudio.pause();
        // Do NOT call removeAttribute('src') + load() here: in Safari/Chrome that queues
        // an async MEDIA_ERR_SRC_NOT_SUPPORTED event that can race with Step 1 playback.
      } catch {
        // Ignore cleanup errors
      }
    }

    if (this.currentObjectUrl) {
      try {
        URL.revokeObjectURL(this.currentObjectUrl);
      } catch {
        // Ignore revoke errors
      }
      this.currentObjectUrl = null;
    }
  }

  public stop(): void {
    this.requestToken++;
    this.cleanupAudioResources();

    this.updateState({
      status: 'idle',
      isPlaying: false,
      isLoading: false,
      isPaused: false,
      currentText: '',
      usingFallbackToast: null,
    });
  }

  public cancel(): void {
    this.stop();
  }

  public clearAutoplayBlocked(): void {
    if (this.state.autoplayBlocked) {
      this.updateState({
        autoplayBlocked: false,
        lastErrorCategory: 'none',
        lastErrorMessage: null,
        usingFallbackToast: null,
      });
    }
  }

  public pause(): void {
    if (this.currentAudio && !this.currentAudio.paused) {
      this.currentAudio.pause();
      this.updateState({ status: 'paused', isPlaying: false, isPaused: true });
    }
  }

  public resume(): void {
    if (this.currentAudio && this.state.isPaused) {
      void this.currentAudio
        .play()
        .then(() => {
          this.updateState({
            status: 'playing',
            isPlaying: true,
            isPaused: false,
            autoplayBlocked: false,
            lastErrorCategory: 'none',
            lastErrorMessage: null,
          });
        })
        .catch((err) => {
          const errName = err instanceof Error ? err.name : '';
          if (errName === 'NotAllowedError') {
            this.updateState({
              status: 'paused',
              isPlaying: false,
              isPaused: true,
              autoplayBlocked: true,
              lastErrorCategory: 'autoplay_blocked',
              lastErrorMessage: 'Bạn chạm nút “Nghe Buddy nói” để mình đọc tiếp nhé!',
              usingFallbackToast: 'Bạn chạm nút “Nghe Buddy nói” để mình đọc tiếp nhé!',
            });
          }
        });
    }
  }

  public replayLast(): void {
    this.unlockAudioFromUserGesture();
    if (this.lastRequest) {
      void this.speak(
        this.lastRequest.text,
        { ...this.livePreference, muted: false },
        this.lastRequest.context,
        this.lastRequest.explicitAssetId
      );
    }
  }

  /**
   * Plays a pre-built, verified static Leda audio clip via RAM -> IndexedDB -> Firebase Hosting.
   * For personalized sentences with child names, plays generic static Leda audio while keeping
   * the child's full personalized text displayed on screen (0 Gemini API calls, 0 child PII sent).
   * Strictly NEVER uses browser speechSynthesis or Google Translate.
   */
  public async speak(
    text: string,
    preference: VoicePreference,
    context: VoiceSpeakContext = 'chat',
    explicitAssetId?: string
  ): Promise<VoiceSpeakResult> {
    const rawTrimmed = String(text || '').trim();
    const cleanText = normalizeVietnameseForTts(rawTrimmed);
    if (!cleanText) {
      return { ok: false, error: 'EMPTY_TEXT' };
    }

    const normalizedPref: VoicePreference = {
      ...preference,
      gender: 'female',
      femaleVoiceId: 'Leda',
      voiceVersion: BUDDY_VOICE_VERSION,
    };

    this.livePreference = normalizedPref;
    this.lastRequest = {
      text: rawTrimmed,
      preference: normalizedPref,
      context,
      explicitAssetId,
    };

    if (normalizedPref.muted) {
      this.stop();
      return { ok: false, error: 'MUTED' };
    }

    this.requestToken++;
    const myToken = this.requestToken;
    this.cleanupAudioResources();

    const requestedVoiceId = resolveOfficialBuddyVoiceName();
    const styleMode = resolveStyleModeFromContext(context);

    this.updateState({
      status: 'loading',
      isLoading: true,
      isPlaying: false,
      isPaused: false,
      currentText: cleanText,
      lastSpokenText: rawTrimmed,
      currentContext: context,
      currentStyleMode: styleMode,
      activeVoiceId: requestedVoiceId,
      requestedVoiceId,
      isUsingFallback: false,
      autoplayBlocked: false,
      lastErrorCategory: 'none',
      lastErrorMessage: null,
      usingFallbackToast: null,
    });

    const abortController = new AbortController();
    this.currentAbortController = abortController;

    try {
      const loaded = await audioAssetStore.loadUtteranceAudio(rawTrimmed, context, {
        signal: abortController.signal,
        explicitAssetId,
      });

      if (this.requestToken !== myToken) {
        return { ok: false, cancelled: true, superseded: true };
      }

      const objectUrl = URL.createObjectURL(loaded.blob);
      this.currentObjectUrl = objectUrl;

      const audio = this.getSharedAudioElement();
      audio.muted = false;
      audio.src = objectUrl;
      const baseVolume = Math.max(0.1, Math.min(1.0, this.livePreference.volume ?? 0.9));
      const baseRate = Math.max(0.8, Math.min(1.25, this.livePreference.speechRate || 1.0));
      const isGoodnight = context === 'goodnight' || styleMode === 'goodnight';

      audio.volume = isGoodnight ? Math.max(0.12, baseVolume * 0.85) : baseVolume;
      audio.playbackRate = isGoodnight ? Math.max(0.78, Math.min(0.94, baseRate * 0.92)) : baseRate;

      const tierLabel =
        loaded.sourceTier === 'ram'
          ? 'RAM'
          : loaded.sourceTier === 'indexeddb'
          ? 'IndexedDB'
          : 'Hosting tĩnh';
      const voiceLabel = 'Giọng Buddy duy nhất · Leda';
      const sourceLabel = `Leda (${BUDDY_VOICE_VERSION}) · ${tierLabel}`;

      return await new Promise<VoiceSpeakResult>((resolve) => {
        audio.onended = () => {
          this.clearGoodnightFade();
          if (this.requestToken === myToken) {
            this.cleanupAudioResources();
            this.updateState({
              status: 'idle',
              isPlaying: false,
              isLoading: false,
              isPaused: false,
              autoplayBlocked: false,
            });
          }
          resolve({
            ok: true,
            sourceTier: loaded.sourceTier,
            matchedMode: loaded.matchedMode,
          });
        };

        audio.onerror = () => {
          // Ignore stale error events from an earlier src (e.g. gesture unlock data URI)
          if (this.requestToken !== myToken || (audio.src && audio.src !== objectUrl)) {
            return;
          }
          this.clearGoodnightFade();
          this.cleanupAudioResources();
          this.updateState({
            status: 'error',
            isPlaying: false,
            isLoading: false,
            isPaused: false,
            lastErrorCategory: 'invalid_wav',
            lastErrorMessage: 'Không giải mã được tệp âm thanh Leda này.',
          });
          resolve({
            ok: false,
            error: 'AUDIO_ELEMENT_ERROR',
            errorCategory: 'invalid_wav',
          });
        };

        const startGoodnightGentleFade = () => {
          if (!isGoodnight) return;
          this.clearGoodnightFade();
          const startVol = audio.volume;
          this.goodnightFadeTimer = setInterval(() => {
            if (!audio || audio.paused || !Number.isFinite(audio.duration) || audio.duration <= 0) {
              return;
            }
            const remaining = audio.duration - audio.currentTime;
            if (remaining <= 1.8 && remaining >= 0) {
              const factor = Math.max(0.28, remaining / 1.8);
              audio.volume = Math.max(0.08, Math.min(startVol, startVol * factor));
            }
          }, 120);
        };

        const playPromise = audio.play();
        if (playPromise !== undefined) {
          playPromise
            .then(() => {
              if (this.requestToken !== myToken) {
                audio.pause();
                resolve({ ok: false, cancelled: true });
                return;
              }
              startGoodnightGentleFade();
              this.updateState({
                status: 'playing',
                isLoading: false,
                isPlaying: true,
                isPaused: false,
                autoplayBlocked: false,
                isUsingFallback: false,
                lastErrorCategory: 'none',
                lastErrorMessage: null,
                activeEngine: 'spark-static-audio',
                activeVoiceId: requestedVoiceId,
                requestedVoiceId,
                activeVoiceLabel: voiceLabel,
                activeAudioSourceLabel: sourceLabel,
                usingFallbackToast: null,
              });
            })
            .catch((err) => {
              const errName = err instanceof Error ? err.name : '';
              const errMsg = err instanceof Error ? err.message : String(err);

              if (errName === 'AbortError' || this.requestToken !== myToken) {
                resolve({ ok: false, cancelled: true });
                return;
              }

              if (
                errName === 'NotAllowedError' ||
                /NotAllowedError|user didn't interact/i.test(errMsg)
              ) {
                this.updateState({
                  status: 'idle',
                  isLoading: false,
                  isPlaying: false,
                  isPaused: false,
                  autoplayBlocked: true,
                  isUsingFallback: false,
                  lastErrorCategory: 'autoplay_blocked',
                  lastErrorMessage:
                    'Bạn chạm nút “Nghe Buddy nói” để mình đọc cho bạn nghe nhé!',
                  activeEngine: 'spark-static-audio',
                  activeVoiceId: requestedVoiceId,
                  requestedVoiceId,
                  activeVoiceLabel: voiceLabel,
                  activeAudioSourceLabel: sourceLabel,
                  usingFallbackToast:
                    'Bạn chạm nút “Nghe Buddy nói” để mình đọc cho bạn nghe nhé!',
                });
                resolve({
                  ok: false,
                  autoplayBlocked: true,
                  error: 'NotAllowedError',
                  errorCategory: 'autoplay_blocked',
                });
                return;
              }

              this.cleanupAudioResources();
              this.updateState({
                status: 'error',
                isLoading: false,
                isPlaying: false,
                isPaused: false,
                lastErrorCategory: 'invalid_wav',
                lastErrorMessage: errMsg,
              });
              resolve({
                ok: false,
                error: errMsg,
                errorCategory: 'invalid_wav',
              });
            });
        } else {
          startGoodnightGentleFade();
          this.updateState({
            status: 'playing',
            isLoading: false,
            isPlaying: true,
            isPaused: false,
            autoplayBlocked: false,
            isUsingFallback: false,
            activeEngine: 'spark-static-audio',
            activeVoiceId: requestedVoiceId,
            requestedVoiceId,
            activeVoiceLabel: voiceLabel,
            activeAudioSourceLabel: sourceLabel,
          });
        }
      });
    } catch (err) {
      const errName = err instanceof Error ? err.name : '';
      const isAborted =
        errName === 'AbortError' ||
        (err instanceof AudioAssetError && err.code === 'aborted');
      if (isAborted || this.requestToken !== myToken) {
        return { ok: false, cancelled: true, superseded: true };
      }

      const classified = classifyTtsError(err);
      this.cleanupAudioResources();
      this.updateState({
        status: 'error',
        isLoading: false,
        isPlaying: false,
        isPaused: false,
        autoplayBlocked: classified.category === 'autoplay_blocked',
        lastErrorCategory: classified.category,
        lastErrorMessage: classified.userFriendlyMessage,
        statusMessage: classified.userFriendlyMessage,
        usingFallbackToast: classified.userFriendlyMessage,
      });

      return {
        ok: false,
        autoplayBlocked: classified.category === 'autoplay_blocked',
        error: classified.technicalDetail,
        errorCategory: classified.category,
      };
    }
  }
}

export const voiceService = new BuddyVoiceService();
