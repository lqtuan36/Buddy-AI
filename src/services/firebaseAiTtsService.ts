import { StorySceneCue, VoiceContextType, VoiceStyleMode } from '../types/domain';
import {
  BUDDY_VOICE_VERSION,
  OFFICIAL_BUDDY_VOICE_ID,
  getBrandVoiceSituation,
} from './brandVoiceIdentity';
import { AudioAssetError } from './audioAssetStore';

export type OfficialBuddyVoiceName = 'Leda';

export type TtsErrorCategory =
  | 'none'
  | 'autoplay_blocked'
  | 'missing_audio'
  | 'offline'
  | 'html_404_rejected'
  | 'quota_429'
  | 'app_check_error'
  | 'firebase_config_missing'
  | 'api_config'
  | 'server_5xx'
  | 'timeout'
  | 'invalid_wav';

export interface FirebaseAiRuntimeStatus {
  firebaseConfigPresent: boolean;
  firebaseProjectId: string;
  appCheckInitialized: boolean;
  appCheckProvider: 'recaptcha-enterprise' | 'recaptcha-v3' | 'none';
  aiLogicReady: boolean;
  configSource: 'spark-static-hosting';
}

export interface SynthesizedTtsAudioResult {
  wavBlob: Blob;
  pcmBytes: Uint8Array;
  durationSec: number;
  sampleRate: number;
  voiceName: OfficialBuddyVoiceName;
  styleMode: VoiceStyleMode;
  modelUsed: string;
  engineUsed: 'spark-static-audio';
}

export interface SynthesizedPodcastEpisodeResult {
  wavBlob: Blob;
  audioObjectUrl: string;
  actualDurationSeconds: number;
  exactDurationSec: number;
  sceneTimeline: StorySceneCue[];
  timelineSyncMethod: 'exact-per-scene-pcm' | 'word-ratio-calibrated-pcm';
  voiceId: OfficialBuddyVoiceName;
  voiceGender: 'female';
  voiceVersion: string;
  modelUsed: string;
  engineUsed: 'spark-static-audio';
}

export const VOICE_STYLE_COMPANION = getBrandVoiceSituation('chat').styleInstruction;
export const VOICE_STYLE_STORYTELLING = getBrandVoiceSituation('story').styleInstruction;
export const VOICE_STYLE_CELEBRATION = getBrandVoiceSituation('celebration').styleInstruction;
export const VOICE_STYLE_GOODNIGHT = getBrandVoiceSituation('goodnight').styleInstruction;

export const PRIMARY_GEMINI_TTS_MODEL = 'gemini-3.8-flash-tts';
export const FALLBACK_GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';

const SAMPLE_RATE = 24000;

const modelQuotaCooldownUntil = new Map<string, number>();

export function isTtsModelInQuotaCooldown(modelName: string): boolean {
  const until = modelQuotaCooldownUntil.get(modelName) || 0;
  if (Date.now() < until) return true;
  if (until > 0) modelQuotaCooldownUntil.delete(modelName);
  return false;
}

export function recordTtsModelQuotaCooldown(modelName: string, errMessage: string): void {
  if (/429|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(errMessage)) {
    modelQuotaCooldownUntil.set(modelName, Date.now() + 60_000);
  }
}

export function clearTtsModelQuotaCooldowns(): void {
  modelQuotaCooldownUntil.clear();
}

/**
 * Brand Voice Identity V1.0 locks the active Buddy voice strictly to 'Leda'.
 * Legacy values ('Puck', 'Zephyr', gender='male') always resolve to 'Leda'.
 */
export function resolveOfficialBuddyVoiceName(
  _gender?: string,
  _requestedVoiceName?: string,
  _femaleVoiceId?: string
): OfficialBuddyVoiceName {
  return OFFICIAL_BUDDY_VOICE_ID;
}

export function resolveStyleModeFromContext(
  context?: VoiceContextType | 'podcast' | string
): VoiceStyleMode {
  return getBrandVoiceSituation(context).styleMode;
}

export function buildBuddyVoiceStyleInstruction(
  context: VoiceContextType | 'podcast' | string,
  _voiceName: OfficialBuddyVoiceName = 'Leda'
): {
  mode: VoiceStyleMode;
  styleInstruction: string;
} {
  const spec = getBrandVoiceSituation(context);
  return {
    mode: spec.styleMode,
    styleInstruction: spec.styleInstruction,
  };
}

/**
 * Runtime child app operates strictly on Firebase Hosting Spark static audio assets
 * (`RAM -> IndexedDB -> /audio/...`) with ZERO runtime Firebase AI / Gemini API calls.
 */
export function isFirebaseAiLogicConfigured(): boolean {
  return false;
}

export function getFirebaseAiRuntimeStatus(): FirebaseAiRuntimeStatus {
  return {
    firebaseConfigPresent: false,
    firebaseProjectId: 'ai-buddy-913c2',
    appCheckInitialized: false,
    appCheckProvider: 'none',
    aiLogicReady: false,
    configSource: 'spark-static-hosting',
  };
}

export async function ensureFirebaseAiLogicInitialized(): Promise<{
  app: null;
  ai: null;
  appCheck: null;
  status: FirebaseAiRuntimeStatus;
}> {
  return {
    app: null,
    ai: null,
    appCheck: null,
    status: getFirebaseAiRuntimeStatus(),
  };
}

// ============================================================================
// WAV & PCM 24kHz 16-BIT MONO PROCESSING (PURE UTILITIES)
// ============================================================================

export function decodeBase64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  const buf = Buffer.from(clean, 'base64');
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  const end = Math.min(bytes.length, offset + length);
  for (let i = offset; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export function isRiffWavBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 44) return false;
  return readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WAVE';
}

export function buildWavBytesFromPcm(
  pcmBytes: Uint8Array,
  sampleRate = SAMPLE_RATE,
  numChannels = 1,
  bitsPerSample = 16
): Uint8Array {
  const evenByteLength = pcmBytes.byteLength - (pcmBytes.byteLength % 2);
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;

  const wavBuffer = new ArrayBuffer(44 + evenByteLength);
  const view = new DataView(wavBuffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + evenByteLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, evenByteLength, true);

  const wavBytes = new Uint8Array(wavBuffer);
  wavBytes.set(pcmBytes.subarray(0, evenByteLength), 44);
  return wavBytes;
}

export function buildWavBlobFromPcm(
  pcmBytes: Uint8Array,
  sampleRate = SAMPLE_RATE,
  numChannels = 1,
  bitsPerSample = 16
): Blob {
  const wavBytes = buildWavBytesFromPcm(pcmBytes, sampleRate, numChannels, bitsPerSample);
  return new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
}

export function parseAudioBytesToNormalizedPcm24kMono(
  rawBytes: Uint8Array,
  mimeType = 'audio/pcm;rate=24000'
): {
  pcmBytes: Uint8Array;
  sourceSampleRate: number;
  sourceChannels: number;
  wasRiffWav: boolean;
} {
  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = SAMPLE_RATE;
  let bitsPerSample = 16;
  let dataSlice = rawBytes;
  let wasRiffWav = false;

  const rateMatch = String(mimeType).match(/rate=(\d+)/i);
  if (rateMatch) {
    const parsedRate = parseInt(rateMatch[1], 10);
    if (parsedRate >= 8000 && parsedRate <= 96000) {
      sampleRate = parsedRate;
    }
  }

  if (isRiffWavBytes(rawBytes)) {
    wasRiffWav = true;
    const view = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
    let offset = 12;
    let foundData = false;

    while (offset + 8 <= rawBytes.byteLength) {
      const chunkId = readAscii(rawBytes, offset, 4);
      const chunkSize = view.getUint32(offset + 4, true);
      const chunkDataStart = offset + 8;

      if (chunkId === 'fmt ' && chunkSize >= 16 && chunkDataStart + 16 <= rawBytes.byteLength) {
        audioFormat = view.getUint16(chunkDataStart, true);
        numChannels = Math.max(1, view.getUint16(chunkDataStart + 2, true));
        sampleRate = view.getUint32(chunkDataStart + 4, true) || SAMPLE_RATE;
        bitsPerSample = view.getUint16(chunkDataStart + 14, true) || 16;
      } else if (chunkId === 'data') {
        const safeEnd = Math.min(rawBytes.byteLength, chunkDataStart + chunkSize);
        dataSlice = rawBytes.subarray(chunkDataStart, safeEnd);
        foundData = true;
        break;
      }
      offset = chunkDataStart + chunkSize + (chunkSize % 2);
    }

    if (!foundData) {
      dataSlice = rawBytes.subarray(44);
    }
  }

  const isBigEndianL16 =
    !wasRiffWav && /audio\/L16/i.test(mimeType) && !/endianness=little/i.test(mimeType);

  if (
    audioFormat === 1 &&
    numChannels === 1 &&
    sampleRate === SAMPLE_RATE &&
    bitsPerSample === 16 &&
    !isBigEndianL16
  ) {
    const evenLen = dataSlice.byteLength - (dataSlice.byteLength % 2);
    const out = new Uint8Array(evenLen);
    out.set(dataSlice.subarray(0, evenLen));
    return {
      pcmBytes: out,
      sourceSampleRate: sampleRate,
      sourceChannels: numChannels,
      wasRiffWav,
    };
  }

  const bytesPerSample = Math.max(1, Math.floor(bitsPerSample / 8));
  const frameSize = bytesPerSample * numChannels;
  const totalFrames = Math.floor(dataSlice.byteLength / frameSize);
  const monoFloat = new Float32Array(totalFrames);
  const sliceView = new DataView(dataSlice.buffer, dataSlice.byteOffset, dataSlice.byteLength);

  for (let f = 0; f < totalFrames; f++) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const pos = f * frameSize + ch * bytesPerSample;
      let sampleVal = 0;
      if (audioFormat === 3 && bitsPerSample === 32 && pos + 4 <= dataSlice.byteLength) {
        sampleVal = sliceView.getFloat32(pos, true);
      } else if (bitsPerSample === 8) {
        sampleVal = (sliceView.getUint8(pos) - 128) / 128;
      } else if (bitsPerSample === 16 && pos + 2 <= dataSlice.byteLength) {
        sampleVal = sliceView.getInt16(pos, !isBigEndianL16) / 32768;
      } else if (bitsPerSample === 32 && pos + 4 <= dataSlice.byteLength) {
        sampleVal = sliceView.getInt32(pos, true) / 2147483648;
      }
      sum += sampleVal;
    }
    monoFloat[f] = Math.max(-1, Math.min(1, sum / numChannels));
  }

  let resampledFloat = monoFloat;
  if (sampleRate !== SAMPLE_RATE && monoFloat.length > 1) {
    const outLength = Math.max(1, Math.round((monoFloat.length * SAMPLE_RATE) / sampleRate));
    resampledFloat = new Float32Array(outLength);
    const ratio = sampleRate / SAMPLE_RATE;
    for (let i = 0; i < outLength; i++) {
      const srcPos = i * ratio;
      const idx0 = Math.floor(srcPos);
      const idx1 = Math.min(monoFloat.length - 1, idx0 + 1);
      const frac = srcPos - idx0;
      resampledFloat[i] = monoFloat[idx0] * (1 - frac) + monoFloat[idx1] * frac;
    }
  }

  const outBuffer = new ArrayBuffer(resampledFloat.length * 2);
  const outView = new DataView(outBuffer);
  for (let i = 0; i < resampledFloat.length; i++) {
    const clamped = Math.max(-1, Math.min(1, resampledFloat[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    outView.setInt16(i * 2, int16, true);
  }

  return {
    pcmBytes: new Uint8Array(outBuffer),
    sourceSampleRate: sampleRate,
    sourceChannels: numChannels,
    wasRiffWav,
  };
}

export function concatenateUint8Arrays(arrays: Uint8Array[]): Uint8Array {
  const totalLength = arrays.reduce((sum, arr) => sum + arr.byteLength, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const arr of arrays) {
    result.set(arr, offset);
    offset += arr.byteLength;
  }
  return result;
}

export function splitParagraphIntoNaturalSentenceChunksClient(
  normalizedParagraph: string,
  maxChars = 360
): string[] {
  const trimmed = normalizedParagraph.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  const sentences = trimmed
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const pieces =
    sentences.length > 1
      ? sentences
      : trimmed
          .split(/(?<=[;:,])\s+/)
          .map((c) => c.trim())
          .filter(Boolean);

  const chunks: string[] = [];
  let current = '';
  for (const piece of pieces) {
    if ((current + ' ' + piece).trim().length <= maxChars) {
      current = (current + ' ' + piece).trim();
    } else {
      if (current) chunks.push(current);
      current = piece;
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [trimmed];
}

export function classifyTtsError(err: unknown): {
  category: TtsErrorCategory;
  userFriendlyMessage: string;
  technicalDetail: string;
} {
  if (err instanceof AudioAssetError) {
    if (err.code === 'offline') {
      return {
        category: 'offline',
        userFriendlyMessage: err.userMessage,
        technicalDetail: err.message,
      };
    }
    if (err.code === 'html_404_rejected') {
      return {
        category: 'html_404_rejected',
        userFriendlyMessage: err.userMessage,
        technicalDetail: err.message,
      };
    }
    if (err.code === 'invalid_audio_bytes') {
      return {
        category: 'invalid_wav',
        userFriendlyMessage: err.userMessage,
        technicalDetail: err.message,
      };
    }
    if (err.code === 'missing_audio' || err.code === 'missing_manifest') {
      return {
        category: 'missing_audio',
        userFriendlyMessage: err.userMessage,
        technicalDetail: err.message,
      };
    }
    if (err.code === 'aborted') {
      return {
        category: 'timeout',
        userFriendlyMessage: err.userMessage,
        technicalDetail: err.message,
      };
    }
  }

  const detail = err instanceof Error ? err.message : String(err || '');

  if (/NotAllowedError|play\(\) failed because the user didn't interact/i.test(detail)) {
    return {
      category: 'autoplay_blocked',
      userFriendlyMessage: 'Bạn chạm nút “Nghe Buddy nói” để mình đọc cho bạn nghe nhé!',
      technicalDetail: detail,
    };
  }
  if (/429|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(detail)) {
    return {
      category: 'quota_429',
      userFriendlyMessage:
        'Giọng đọc của Buddy đang nghỉ giải lao một chút do hết lượt gọi tạm thời (429). Bạn thử lại sau ít phút nhé!',
      technicalDetail: detail,
    };
  }
  if (/app.?check|recaptcha|appCheck/i.test(detail)) {
    return {
      category: 'app_check_error',
      userFriendlyMessage:
        'Chưa xác thực được dịch vụ giọng đọc. Ba mẹ vui lòng kiểm tra lại cấu hình nhé!',
      technicalDetail: detail,
    };
  }
  if (/NO_API_KEY|NO_APP_ID|NO_PROJECT_ID|FIREBASE_CONFIG_MISSING/i.test(detail)) {
    return {
      category: 'firebase_config_missing',
      userFriendlyMessage:
        'Ứng dụng đang chạy kho âm thanh tĩnh Firebase Spark (không gọi API giọng nói trực tiếp từ máy trẻ).',
      technicalDetail: detail,
    };
  }
  if (/API_NOT_ENABLED|api-not-enabled|PERMISSION_DENIED|UNAUTHENTICATED|401|403/i.test(detail)) {
    return {
      category: 'api_config',
      userFriendlyMessage: 'Không thể truy cập tệp âm thanh tĩnh của Buddy.',
      technicalDetail: detail,
    };
  }
  if (/timeout|DEADLINE_EXCEEDED|AbortError|ETIMEDOUT/i.test(detail)) {
    return {
      category: 'timeout',
      userFriendlyMessage: 'Kết nối hơi chậm một chút. Bạn bấm nghe lại cùng mình nhé!',
      technicalDetail: detail,
    };
  }
  if (/EMPTY_PCM|WAV|RIFF|invalid_wav|invalid_audio/i.test(detail)) {
    return {
      category: 'invalid_wav',
      userFriendlyMessage: 'Dữ liệu âm thanh chưa hoàn chỉnh. Bạn thử bấm nghe lại nhé!',
      technicalDetail: detail,
    };
  }

  return {
    category: 'server_5xx',
    userFriendlyMessage: 'Ôi, tệp giọng đọc Leda tạm chưa tải được. Bạn thử bấm nghe lại nhé!',
    technicalDetail: detail,
  };
}

/**
 * Runtime TTS synthesis is intentionally disabled in child experience (Firebase Spark static-only).
 * Audio assets must be pre-built offline via `npm run audio:generate` or `npm run audio:import`
 * and served statically from `/audio/...` through `audioAssetStore`.
 */
export async function synthesizeSpeechSegmentViaFirebaseAi(): Promise<SynthesizedTtsAudioResult> {
  throw new AudioAssetError(
    'missing_audio',
    'Ứng dụng trẻ em chỉ phát tệp âm thanh tĩnh Leda đã xuất bản (không gọi Gemini API trực tiếp).',
    `RUNTIME_TTS_DISABLED_SPARK_MODE:${BUDDY_VOICE_VERSION}`
  );
}

export async function synthesizePodcastEpisodeViaFirebaseAi(): Promise<SynthesizedPodcastEpisodeResult> {
  throw new AudioAssetError(
    'missing_audio',
    'Podcast của Buddy chỉ phát tệp âm thanh tĩnh Leda đã xuất bản trên Firebase Hosting Spark.',
    `RUNTIME_TTS_DISABLED_SPARK_MODE:${BUDDY_VOICE_VERSION}`
  );
}
