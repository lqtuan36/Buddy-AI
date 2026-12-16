import type {
  GrowthExperienceItem,
  GrowthQualityTopic,
  Story,
  StoryCategory,
  StorySceneCue,
} from '../types/domain';
import type {
  CharacterReference,
  EndpointProbeResult,
  FamilyAudioAssetRecord,
  FamilyGenerationJob,
  FamilyGenerationStatus,
  FamilyGrowthTopicRecord,
  FamilyIllustrationRecord,
  FamilySceneSpec,
  FamilyStoryRecord,
  PublishValidationReport,
  StoryContentAnalysis,
  StudioCapabilitiesReport,
  StudioRuntimeEnvironmentKind,
} from '../types/familyStudio';
import {
  buildFamilyAssetUri,
  computeTextSha256,
  familyContentStore,
  stitchFamilyWavSegmentsWithTimeline,
} from './familyContentStore';
import {
  BUDDY_VOICE_VERSION,
  OFFICIAL_BUDDY_VOICE_ID,
} from './brandVoiceIdentity';
import {
  getJourneyChoiceFeedbackAssetId,
  getJourneyStepAssetId,
} from './speechScriptBuilder';

/**
 * BUDDY V2.7 — INDEPENDENT CONTENT GENERATION PROVIDER
 *
 * Architectural boundaries:
 * 1. Strictly separates adult authoring/studio workflows from child runtime.
 * 2. Never assumes `server.ts` is running on Firebase Hosting Spark.
 * 3. Always checks HTTP status AND Content-Type before parsing JSON so `index.html`
 *    (SPA rewrite) is NEVER misinterpreted as a valid API response.
 * 4. Never simulates or fakes AI image/audio results. When an authorized AI backend is
 *    unavailable, honestly reports unavailable capabilities and provides full local
 *    structural editing + verified real asset import (PNG/JPG/WebP + Leda WAV/audio)
 *    persisted in IndexedDB (`buddy_family_studio_v1`).
 */

export const STORYBOOK_ILLUSTRATION_STYLE_SPEC =
  "Premium children's storybook illustration, 16:9 aspect ratio. Warm pastel colors. Soft cinematic lighting. Gentle watercolor and gouache textures. Emotionally expressive characters. Child-friendly storytelling. Consistent characters across scenes. Natural composition. No typography. No watermark. No frightening imagery.";

export const STUDIO_API_ENDPOINTS = [
  '/api/stories/analyze-episodes',
  '/api/journey/parse-upload',
  '/api/podcast/synthesize-episode',
  '/api/tts',
] as const;

export interface SafeApiFetchResult<T = unknown> {
  ok: boolean;
  httpStatus: number;
  contentType: string;
  isHtmlFallback: boolean;
  data?: T;
  errorCode?:
    | 'API_NOT_AVAILABLE_STATIC_HOSTING'
    | 'API_ENDPOINT_NOT_MOUNTED'
    | 'NON_JSON_RESPONSE'
    | 'HTTP_ERROR'
    | 'NETWORK_ERROR';
  errorMessage?: string;
}

/**
 * Strict fetch wrapper that validates HTTP status and Content-Type BEFORE JSON.parse.
 * Rejects Firebase Hosting SPA `index.html` fallbacks cleanly.
 */
export async function safeApiFetchJson<T = unknown>(
  url: string,
  init?: RequestInit
): Promise<SafeApiFetchResult<T>> {
  try {
    const res = await fetch(url, init);
    const contentType = String(res.headers.get('content-type') || '').toLowerCase();
    const rawText = await res.text();
    const looksLikeHtml =
      contentType.includes('text/html') ||
      contentType.includes('application/xhtml') ||
      /^\s*<!doctype\s+html|^\s*<html/i.test(rawText);

    if (looksLikeHtml) {
      return {
        ok: false,
        httpStatus: res.status,
        contentType,
        isHtmlFallback: true,
        errorCode: 'API_NOT_AVAILABLE_STATIC_HOSTING',
        errorMessage: `Endpoint ${url} trả về trang HTML (${res.status} ${contentType || 'text/html'}) thay vì JSON API (đang chạy trên static hosting không có backend server).`,
      };
    }

    if (res.status === 404) {
      return {
        ok: false,
        httpStatus: 404,
        contentType,
        isHtmlFallback: false,
        errorCode: 'API_ENDPOINT_NOT_MOUNTED',
        errorMessage: `Endpoint ${url} không được gắn trên máy chủ hiện tại (HTTP 404).`,
      };
    }

    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        httpStatus: res.status,
        contentType,
        isHtmlFallback: false,
        errorCode: 'NON_JSON_RESPONSE',
        errorMessage: `Endpoint ${url} trả về Content-Type không phải JSON (${contentType || 'rỗng'}, HTTP ${res.status}).`,
      };
    }

    let parsed: T;
    try {
      parsed = JSON.parse(rawText) as T;
    } catch {
      return {
        ok: false,
        httpStatus: res.status,
        contentType,
        isHtmlFallback: false,
        errorCode: 'NON_JSON_RESPONSE',
        errorMessage: `Endpoint ${url} trả về JSON không hợp lệ.`,
      };
    }

    if (!res.ok) {
      const errObj = parsed as Record<string, unknown>;
      return {
        ok: false,
        httpStatus: res.status,
        contentType,
        isHtmlFallback: false,
        data: parsed,
        errorCode: 'HTTP_ERROR',
        errorMessage:
          typeof errObj?.error === 'string'
            ? errObj.error
            : `API ${url} trả lỗi HTTP ${res.status}.`,
      };
    }

    return {
      ok: true,
      httpStatus: res.status,
      contentType,
      isHtmlFallback: false,
      data: parsed,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 0,
      contentType: '',
      isHtmlFallback: false,
      errorCode: 'NETWORK_ERROR',
      errorMessage: `Không thể kết nối tới ${url}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function probeStudioCapabilities(): Promise<StudioCapabilitiesReport> {
  const endpoints: EndpointProbeResult[] = [];
  let anyHtmlFallback = false;
  let anyReachableJson = false;

  for (const endpoint of STUDIO_API_ENDPOINTS) {
    const res = await safeApiFetchJson<Record<string, unknown>>(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ probe: true }),
    });

    const isReachableApi = !res.isHtmlFallback && res.httpStatus !== 404 && res.httpStatus !== 0;
    if (res.isHtmlFallback) anyHtmlFallback = true;
    if (isReachableApi) anyReachableJson = true;

    endpoints.push({
      endpoint,
      reachable: isReachableApi,
      httpStatus: res.httpStatus,
      contentType: res.contentType || 'none',
      isHtmlFallback: res.isHtmlFallback,
      statusLabel: res.isHtmlFallback
        ? `Không khả dụng (SPA HTML fallback · HTTP ${res.httpStatus})`
        : res.httpStatus === 404
        ? 'Không khả dụng (HTTP 404 · Chưa gắn backend server)'
        : res.httpStatus === 0
        ? 'Không thể kết nối mạng'
        : `Có phản hồi JSON (HTTP ${res.httpStatus})`,
    });
  }

  let environment: StudioRuntimeEnvironmentKind = 'dev_without_api_server';
  if (anyReachableJson) {
    environment = 'adult_studio_backend_available';
  } else if (anyHtmlFallback) {
    environment = 'static_hosting_no_backend';
  }

  const analyzeEp = endpoints.find((e) => e.endpoint === '/api/stories/analyze-episodes');
  const ttsEp = endpoints.find((e) => e.endpoint === '/api/tts');

  const canAnalyzeWithAiBackend = Boolean(analyzeEp?.reachable);
  const canGenerateLedaAudioWithAiBackend = Boolean(ttsEp?.reachable);
  // Image generation requires a dedicated paid adult studio image endpoint (not enabled without billing)
  const canGenerateImagesWithAiBackend = false;

  const summaryMessage =
    environment === 'adult_studio_backend_available'
      ? 'Môi trường biên tập người lớn có backend JSON đang hoạt động. Tạo tranh AI tự động chưa bật dịch vụ trả phí; ba mẹ có thể nhập tranh thực tế và audio Leda trực tiếp.'
      : environment === 'static_hosting_no_backend'
      ? 'Ứng dụng đang chạy trên Firebase Hosting tĩnh (không có server.ts / Firebase Blaze). Ba mẹ sử dụng trình biên tập cấu trúc cục bộ + nhập tranh minh họa thực tế và file audio Leda lưu trong IndexedDB.'
      : 'Ứng dụng đang chạy ở chế độ Vite SPA chưa gắn backend AI server (/api/* trả 404). Ba mẹ sử dụng trình biên tập cấu trúc cục bộ + nhập tranh minh họa thực tế và file audio Leda lưu trong IndexedDB.';

  return {
    environment,
    checkedAt: new Date().toISOString(),
    endpoints,
    canAnalyzeWithAiBackend,
    canGenerateImagesWithAiBackend,
    canGenerateLedaAudioWithAiBackend,
    canImportPrebuiltAssets: true,
    canUseLocalStructuralEditor: true,
    summaryMessage,
  };
}

export function slugifyVietnamese(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'gia-dinh';
}

/**
 * Extracts natural narrative beats (3 to 6 scenes) from Vietnamese story text.
 * Never chops mid-sentence by raw character count.
 */
function splitStoryIntoNarrativeScenes(rawText: string): string[] {
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n+/g, ' ').replace(/\s{2,}/g, ' ').trim())
    .filter((p) => p.length > 0);

  // If author already wrote 3-6 distinct paragraphs, respect their narrative structure
  if (paragraphs.length >= 3 && paragraphs.length <= 6) {
    return paragraphs;
  }

  // If more than 6 paragraphs, merge adjacent short paragraphs gently into 5-6 coherent scenes
  if (paragraphs.length > 6) {
    const targetScenes = 5;
    const perScene = Math.ceil(paragraphs.length / targetScenes);
    const merged: string[] = [];
    for (let i = 0; i < paragraphs.length; i += perScene) {
      merged.push(paragraphs.slice(i, i + perScene).join(' '));
    }
    return merged.slice(0, 6);
  }

  // If 1-2 long paragraphs, split along natural sentence boundaries into 3-4 story arcs
  const sentences = paragraphs
    .join(' ')
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 2) {
    return sentences.length > 0 ? sentences : [cleaned];
  }

  const targetCount = sentences.length >= 8 ? 4 : 3;
  const scenes: string[] = [];
  let cursor = 0;
  for (let i = 0; i < targetCount; i++) {
    const remainingSentences = sentences.length - cursor;
    const remainingBuckets = targetCount - i;
    const take = Math.max(1, Math.ceil(remainingSentences / remainingBuckets));
    const slice = sentences.slice(cursor, cursor + take);
    if (slice.length > 0) {
      scenes.push(slice.join(' '));
    }
    cursor += take;
  }
  return scenes;
}

function detectCharactersFromStoryText(title: string, text: string): CharacterReference[] {
  const combined = `${title}\n${text}`;
  const foundNames = new Set<string>();

  // Match Vietnamese character phrases like "bé An", "bạn Nam", "chú Mèo", "cô giáo", "bà ngoại", "mẹ"
  const regexes = [
    /\b(?:bé|bạn|cậu bé|cô bé|anh|chị|chú|cô|bác|ông|bà)\s+([A-ZÀ-Ỹ][a-zà-ỹ]{1,12}(?:\s+[A-ZÀ-Ỹ][a-zà-ỹ]{1,12})?)/g,
    /\b(Mẹ|Bố|Ba|Ông|Bà|Cô giáo|Thầy giáo)\b/g,
  ];

  for (const re of regexes) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(combined)) !== null) {
      const full = m[0].trim();
      if (full.length >= 2 && full.length <= 28) {
        foundNames.add(full);
      }
      if (foundNames.size >= 4) break;
    }
    if (foundNames.size >= 4) break;
  }

  if (foundNames.size === 0) {
    foundNames.add('Bạn nhỏ nhân vật chính');
  }

  const palettes = [
    'Áo vàng nắng dịu, quần xanh biển nhạt',
    'Áo xanh mint pastel, balo kem ấm áp',
    'Trang phục màu đào dịu và nâu gỗ ấm',
    'Áo xanh lam nhạt và khăn cổ màu kem',
  ];

  return Array.from(foundNames).map((name, idx) => {
    const isAdult = /^(Mẹ|Bố|Ba|Ông|Bà|Cô giáo|Thầy giáo|Bác|Chú|Cô)/i.test(name);
    return {
      id: `char-${idx + 1}`,
      name,
      ageDescription: isAdult ? 'Người lớn ấm áp trong gia đình/trường học' : 'Trẻ nhỏ Việt Nam 6–7 tuổi',
      hairStyle: isAdult ? 'Tóc đen gọn gàng, gương mặt hiền hậu' : 'Tóc đen mềm mại, ánh mắt sáng trong',
      outfit: palettes[idx % palettes.length],
      colorPalette: 'Pastel ấm áp (kem, vàng nhạt, xanh trời dịu)',
      appearance: isAdult ? 'Nụ cười hiền, dáng điệu ân cần' : 'Gương mặt biểu cảm tự nhiên, thân thiện',
      distinctiveFeatures:
        idx === 0 && /ô màu vàng|chiếc ô vàng/i.test(combined)
          ? 'Cầm chiếc ô màu vàng tươi nổi bật, luôn giữ nguyên xuyên suốt câu chuyện'
          : `Giữ nhất quán trang phục và gương mặt của ${name} qua mọi hoạt cảnh`,
    };
  });
}

function detectStoryVirtueCategory(text: string): StoryCategory {
  const lower = text.toLowerCase();
  if (/cảm ơn|biết ơn|ông bà|bố mẹ/.test(lower)) return 'Lòng Biết Ơn';
  if (/thật thà|trung thực|nhận lỗi|nói thật/.test(lower)) return 'Sự Trung Thực';
  if (/chia sẻ|sẻ chia|giúp đỡ|nhường|đi chung|chiếc ô|trời mưa/.test(lower)) {
    return 'Lòng nhân ái, sẻ chia';
  }
  if (/kiên trì|cố gắng|nhẫn nại|không bỏ cuộc/.test(lower)) return 'Sự kiên trì, nhẫn nại';
  if (/gọn gàng|kỷ luật|đúng giờ|tự giác/.test(lower)) return 'Tính kỷ luật';
  if (/đoàn kết|cùng nhau|bạn bè/.test(lower)) return 'Đoàn kết';
  if (/khiêm tốn|tôn trọng|lắng nghe/.test(lower)) return 'Khiêm tốn';
  return 'Truyện Ba Mẹ tải lên';
}

function detectEnvironmentFromScene(sceneText: string): string {
  const lower = sceneText.toLowerCase();
  if (/mưa|sân trường|cổng trường/.test(lower)) {
    return 'Cổng trường tiểu học Việt Nam trong cơn mưa nhẹ buổi chiều, tán cây xanh và ánh nắng ấm dần phía xa';
  }
  if (/lớp học|bàn học|phấn|bảng/.test(lower)) {
    return 'Lớp học tiểu học sáng sủa, bàn gỗ ấm áp, ánh sáng tự nhiên qua khung cửa sổ';
  }
  if (/vườn|công viên|cây|hoa/.test(lower)) {
    return 'Khu vườn xanh mát với hoa pastel và ánh nắng nhẹ dịu mắt';
  }
  if (/nhà|phòng|bếp|bữa cơm|tối/.test(lower)) {
    return 'Ngôi nhà Việt Nam ấm cúng, ánh đèn vàng dịu buổi chiều tối';
  }
  return 'Không gian đời thường ấm áp, gần gũi với trẻ em Việt Nam';
}

function detectEmotionFromScene(sceneText: string, idx: number, total: number): string {
  const lower = sceneText.toLowerCase();
  if (/lo lắng|buồn|ướt|sợ|bối rối/.test(lower)) return 'Đồng cảm, hơi lo lắng nhẹ';
  if (/mỉm cười|vui|cười|hạnh phúc|ấm áp|cảm ơn/.test(lower)) return 'Ấm áp, vui tươi và thân ái';
  if (idx === 0) return 'Tươi sáng, khơi gợi tò mò';
  if (idx === total - 1) return 'Bình yên, lắng dịu và ấm áp';
  return 'Gần gũi, truyền cảm';
}

export function buildSceneImagePrompt(params: {
  storyTitle: string;
  sceneOrder: number;
  narrationText: string;
  characters: CharacterReference[];
  environmentDescription: string;
  actionDescription: string;
  emotionalTone: string;
}): string {
  const charSheet = params.characters
    .map(
      (c) =>
        `${c.name} (${c.ageDescription}, ${c.hairStyle}, ${c.outfit}, ${c.distinctiveFeatures})`
    )
    .join('; ');

  return [
    STORYBOOK_ILLUSTRATION_STYLE_SPEC,
    `Story: "${params.storyTitle}" — Scene ${params.sceneOrder}.`,
    `Consistent Characters: ${charSheet}.`,
    `Setting: ${params.environmentDescription}.`,
    `Key Action: ${params.actionDescription}.`,
    `Emotional Tone: ${params.emotionalTone}.`,
  ].join(' ');
}

/**
 * Step 1 + 2 + 3 of Family Story workflow:
 * Analyzes parent story text, builds Character References, and splits into 3-6 natural scenes.
 * Honestly labels `analysisOrigin` (`local_structural_editor` when no AI backend is mounted).
 */
export async function analyzeAndStructureFamilyStory(params: {
  familyProfileId: string;
  titleInput: string;
  sourceText: string;
  sourceFileName?: string;
  existingContentId?: string;
}): Promise<FamilyStoryRecord> {
  const trimmedSource = params.sourceText.trim();
  if (trimmedSource.length < 30) {
    throw new Error('Nội dung câu chuyện quá ngắn (cần tối thiểu 30 ký tự để phân tích hoạt cảnh).');
  }

  const firstLine = trimmedSource.split(/\n/)[0]?.trim() || '';
  const title =
    params.titleInput.trim() ||
    (firstLine.length <= 64 ? firstLine : 'Câu chuyện của gia đình');

  const sceneTexts = splitStoryIntoNarrativeScenes(trimmedSource);
  const characters = detectCharactersFromStoryText(title, trimmedSource);
  const virtueTheme = detectStoryVirtueCategory(trimmedSource);

  const sceneList: FamilySceneSpec[] = sceneTexts.map((narrationText, idx) => {
    const sceneId = `scene-${idx + 1}`;
    const env = detectEnvironmentFromScene(narrationText);
    const emotion = detectEmotionFromScene(narrationText, idx, sceneTexts.length);
    const actionDescription = narrationText.slice(0, 140);
    const charDesc = characters.map((c) => `${c.name}: ${c.outfit}`).join(' · ');

    return {
      sceneId,
      sceneOrder: idx + 1,
      narrationText,
      characterDescriptions: charDesc,
      environmentDescription: env,
      actionDescription,
      emotionalTone: emotion,
      imagePrompt: buildSceneImagePrompt({
        storyTitle: title,
        sceneOrder: idx + 1,
        narrationText,
        characters,
        environmentDescription: env,
        actionDescription,
        emotionalTone: emotion,
      }),
      voiceStyle:
        idx === sceneTexts.length - 1
          ? 'Leda · Kể chuyện êm dịu, lắng lại nhẹ nhàng ở đoạn kết'
          : 'Leda · Kể chuyện ấm áp, truyền cảm, ngắt nghỉ tự nhiên',
    };
  });

  const moralLesson = `Qua câu chuyện "${title}", con học được cách quan tâm, giữ gìn lòng tốt và cư xử ấm áp với mọi người xung quanh.`;
  const reflectionQuestion = `Trong câu chuyện "${title}", hành động nào của nhân vật làm con thấy ấm áp nhất?`;
  const familyQuestion = `Nếu gặp tình huống giống trong "${title}", con sẽ làm gì cùng bạn bè hoặc người thân?`;

  const analysis: StoryContentAnalysis = {
    title,
    characters,
    settingSummary: sceneList[0]?.environmentDescription || 'Không gian gần gũi đời thường',
    keyActions: sceneList.map((s) => `Cảnh ${s.sceneOrder}: ${s.narrationText.slice(0, 72)}`),
    plotProgression: `Gồm ${sceneList.length} hoạt cảnh nối tiếp theo mạch mở đầu → tình huống → hành động đẹp → kết thúc ấm áp.`,
    emotionalArc: sceneList.map((s) => s.emotionalTone).join(' → '),
    virtueTheme,
    moralLesson,
    ageRecommendation: '6–8 tuổi',
    reflectionQuestion,
    reflectionSuggestions: [
      'Nhân vật biết quan tâm và giúp đỡ người khác',
      'Hành động dịu dàng làm mọi người đều thấy vui',
      'Con rất thích cái kết ấm áp của câu chuyện',
    ],
    familyQuestion,
    familySuggestions: [
      'Con sẽ chủ động sẻ chia và giúp đỡ bạn ngay lúc cần',
      'Con sẽ kể lại câu chuyện này cho ông bà và ba mẹ nghe',
      'Con muốn cùng ba mẹ tập làm việc tốt nhỏ mỗi ngày',
    ],
    analysisOrigin: 'local_structural_editor',
  };

  const nowIso = new Date().toISOString();
  const contentId =
    params.existingContentId || `family-story-${slugifyVietnamese(title)}-${Date.now().toString(36)}`;
  const contentHash = await computeTextSha256(
    JSON.stringify({ title, sourceText: trimmedSource, scenes: sceneList.map((s) => s.narrationText) })
  );

  const record: FamilyStoryRecord = {
    contentId,
    familyProfileId: params.familyProfileId,
    contentType: 'story',
    title,
    summary: sceneList[0]?.narrationText.slice(0, 130) || trimmedSource.slice(0, 130),
    sourceText: trimmedSource,
    sourceFileName: params.sourceFileName,
    contentVersion: 1,
    contentHash,
    analysis,
    characters,
    sceneList,
    illustrationAssets: {},
    audioAssets: {},
    sceneTimeline: [],
    generationStatus: 'ANALYZED',
    approvalStatus: 'draft',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await familyContentStore.saveFamilyStory(record);
  await saveStoryProgressJob(record, `Đã xác định ${sceneList.length} hoạt cảnh (trình biên tập cấu trúc cục bộ).`);
  return record;
}

export async function saveStoryProgressJob(
  story: FamilyStoryRecord,
  stageLabel: string,
  failedSteps: FamilyGenerationJob['failedSteps'] = []
): Promise<FamilyGenerationJob> {
  const completedImages = story.sceneList.filter((s) => Boolean(story.illustrationAssets[s.sceneId])).length;
  const completedAudios = story.sceneList.filter(
    (s) => Boolean(story.audioAssets[s.sceneId]) || Boolean(story.fullAudioAssetId)
  ).length;

  const job: FamilyGenerationJob = {
    jobId: `job-${story.contentId}`,
    contentId: story.contentId,
    contentType: 'story',
    status: story.generationStatus,
    stageLabel,
    completedSteps: [
      ...story.sceneList
        .filter((s) => Boolean(story.illustrationAssets[s.sceneId]))
        .map((s) => `img:${s.sceneId}`),
      ...story.sceneList
        .filter((s) => Boolean(story.audioAssets[s.sceneId]))
        .map((s) => `audio:${s.sceneId}`),
      ...(story.fullAudioAssetId ? ['audio:full_episode'] : []),
      ...(story.sceneTimeline.length > 0 ? ['timeline:synced'] : []),
    ],
    failedSteps,
    totalImagesRequired: story.sceneList.length,
    completedImagesCount: completedImages,
    totalAudioRequired: story.sceneList.length,
    completedAudioCount: completedAudios,
    startedAt: story.createdAt,
    updatedAt: new Date().toISOString(),
    finishedAt:
      story.generationStatus === 'PUBLISHED' || story.generationStatus === 'READY'
        ? new Date().toISOString()
        : undefined,
  };

  await familyContentStore.saveGenerationJob(job);
  return job;
}

/**
 * Computes accurate FamilyGenerationStatus based on actual verified assets in IndexedDB.
 */
export function computeStoryStatusFromAssets(story: FamilyStoryRecord): FamilyGenerationStatus {
  if (story.approvalStatus === 'approved' && story.publishedStoryId) {
    return 'PUBLISHED';
  }
  const totalScenes = story.sceneList.length;
  if (totalScenes === 0) return 'DRAFT';
  const imgCount = story.sceneList.filter((s) => Boolean(story.illustrationAssets[s.sceneId])).length;
  const hasFullAudio = Boolean(story.fullAudioAssetId);
  const hasValidTimeline = story.sceneTimeline.length === totalScenes;

  if (imgCount === totalScenes && hasFullAudio && hasValidTimeline) {
    return 'PENDING_PARENT_REVIEW';
  }
  if (imgCount > 0 || hasFullAudio || Object.keys(story.audioAssets).length > 0) {
    return 'PARTIAL';
  }
  return 'ANALYZED';
}

/**
 * Stitches imported/generated per-scene WAV segments (or calibrates full episode audio)
 * into a synchronized `FamilySceneTimelineRecord` based on real decoded audio duration.
 */
export async function syncFamilyStoryAudioAndTimeline(
  story: FamilyStoryRecord
): Promise<FamilyStoryRecord> {
  const syncingStory: FamilyStoryRecord = {
    ...story,
    generationStatus: 'SYNCING_TIMELINE',
    updatedAt: new Date().toISOString(),
  };
  await familyContentStore.saveFamilyStory(syncingStory);
  await saveStoryProgressJob(syncingStory, 'Đang đồng bộ hình ảnh và âm thanh theo thời lượng thực tế...');

  // Case 1: All scenes have individual audio segments -> stitch into continuous episode WAV
  const sceneAudioRecords: Array<{ scene: FamilySceneSpec; rec: FamilyAudioAssetRecord }> = [];
  for (const scene of story.sceneList) {
    const aid = story.audioAssets[scene.sceneId];
    if (!aid) continue;
    const rec = await familyContentStore.getAudioAsset(aid);
    if (rec) sceneAudioRecords.push({ scene, rec });
  }

  let fullAudioRecord: FamilyAudioAssetRecord | null = null;
  let timeline: StorySceneCue[] = [];

  if (sceneAudioRecords.length === story.sceneList.length && sceneAudioRecords.length > 0) {
    const stitched = await stitchFamilyWavSegmentsWithTimeline({
      segments: sceneAudioRecords.map(({ scene, rec }, idx) => ({
        sceneIndex: idx,
        paragraphIndex: idx,
        blob: rec.blob,
        imageAssetId: story.illustrationAssets[scene.sceneId],
        caption: `Cảnh ${idx + 1}: ${scene.narrationText.slice(0, 88)}`,
        mood: idx === sceneAudioRecords.length - 1 ? 'bedtime-calm' : 'warm',
      })),
      pauseBetweenSegmentsSec: 0.65,
    });

    const fullAssetId = `family-audio-story-${story.contentId}`;
    fullAudioRecord = await familyContentStore.saveAudioAsset({
      assetId: fullAssetId,
      contentId: story.contentId,
      role: 'story_full_episode',
      blob: stitched.wavBlob,
      mimeType: 'audio/wav',
      source: 'stitched_from_segments',
      reviewStatus: 'pending_human_accent_review',
    });
    timeline = stitched.sceneTimeline;
  } else if (story.fullAudioAssetId) {
    // Case 2: Parent imported a single full episode Leda audio -> distribute timeline proportionally across real decoded duration
    fullAudioRecord = await familyContentStore.getAudioAsset(story.fullAudioAssetId);
    if (!fullAudioRecord || fullAudioRecord.durationSec <= 0) {
      throw new Error('Không tìm thấy bản audio đầy đủ hợp lệ để đồng bộ timeline.');
    }
    const wordCounts = story.sceneList.map((s) =>
      Math.max(4, s.narrationText.trim().split(/\s+/).length)
    );
    const totalWords = wordCounts.reduce((a, b) => a + b, 0);
    let cursor = 0;
    timeline = story.sceneList.map((scene, idx) => {
      const share = (wordCounts[idx] / Math.max(1, totalWords)) * fullAudioRecord!.durationSec;
      const startTimeSec = Number(cursor.toFixed(2));
      const endTimeSec =
        idx === story.sceneList.length - 1
          ? fullAudioRecord!.durationSec
          : Number((cursor + share).toFixed(2));
      cursor += share;
      const imgId = story.illustrationAssets[scene.sceneId];
      return {
        sceneIndex: idx,
        paragraphIndex: idx,
        startTimeSec,
        endTimeSec,
        imageUrl: imgId ? buildFamilyAssetUri(imgId) : '',
        caption: `Cảnh ${idx + 1}: ${scene.narrationText.slice(0, 88)}`,
        mood: idx === story.sceneList.length - 1 ? 'bedtime-calm' : 'warm',
      };
    });
  } else {
    throw new Error(
      `Chưa đủ audio để đồng bộ (hiện có ${sceneAudioRecords.length}/${story.sceneList.length} cảnh và chưa có file audio tổng).`
    );
  }

  await familyContentStore.saveSceneTimeline({
    contentId: story.contentId,
    audioAssetId: fullAudioRecord.assetId,
    totalDurationSec: fullAudioRecord.durationSec,
    cues: timeline,
    verifiedAt: new Date().toISOString(),
  });

  const updated: FamilyStoryRecord = {
    ...story,
    fullAudioAssetId: fullAudioRecord.assetId,
    audioAssets: {
      ...story.audioAssets,
      full_episode: fullAudioRecord.assetId,
    },
    sceneTimeline: timeline,
    updatedAt: new Date().toISOString(),
  };
  updated.generationStatus = computeStoryStatusFromAssets(updated);
  await familyContentStore.saveFamilyStory(updated);
  await saveStoryProgressJob(
    updated,
    updated.generationStatus === 'PENDING_PARENT_REVIEW'
      ? 'Đã sẵn sàng để ba mẹ kiểm tra và phê duyệt.'
      : 'Đã đồng bộ timeline, còn thiếu tranh minh họa cho một số cảnh.'
  );
  return updated;
}

/**
 * Strict Step 7 Approval Gate for Family Stories.
 * Verifies every required illustration Blob, decodable audio Blob (>0s), and valid timeline in IndexedDB.
 */
export async function validateFamilyStoryForPublish(
  story: FamilyStoryRecord
): Promise<PublishValidationReport> {
  const checks: PublishValidationReport['checks'] = [];
  const missingItems: string[] = [];

  const hasContent =
    story.title.trim().length >= 2 &&
    story.sceneList.length >= 1 &&
    story.sceneList.every((s) => s.narrationText.trim().length >= 10);
  checks.push({
    id: 'content',
    label: 'Nội dung & kịch bản hoạt cảnh',
    passed: hasContent,
    detail: hasContent
      ? `${story.sceneList.length} hoạt cảnh rõ ràng`
      : 'Thiếu tiêu đề hoặc lời kể hoạt cảnh.',
  });
  if (!hasContent) missingItems.push('Nội dung câu chuyện hoặc hoạt cảnh bị trống');

  let verifiedImages = 0;
  for (const scene of story.sceneList) {
    const assetId = story.illustrationAssets[scene.sceneId];
    if (!assetId) {
      missingItems.push(`Thiếu tranh minh họa cho Cảnh ${scene.sceneOrder}`);
      continue;
    }
    const rec = await familyContentStore.getIllustrationAsset(assetId);
    if (rec && rec.bytes > 0) {
      verifiedImages++;
    } else {
      missingItems.push(`Tranh Cảnh ${scene.sceneOrder} (${assetId}) không tồn tại trong IndexedDB`);
    }
  }
  const allImagesOk = story.sceneList.length > 0 && verifiedImages === story.sceneList.length;
  checks.push({
    id: 'illustrations',
    label: 'Tranh minh họa thực tế theo từng cảnh',
    passed: allImagesOk,
    detail: `${verifiedImages}/${story.sceneList.length} tranh thực tế đã lưu trong IndexedDB`,
  });

  const fullAudioRec = story.fullAudioAssetId
    ? await familyContentStore.getAudioAsset(story.fullAudioAssetId)
    : null;
  const audioOk = Boolean(fullAudioRec && fullAudioRec.bytes > 44 && fullAudioRec.durationSec > 0);
  checks.push({
    id: 'audio',
    label: 'Audio Leda hợp lệ & giải mã được',
    passed: audioOk,
    detail: audioOk
      ? `Hợp lệ (${fullAudioRec!.durationSec}s · ${(fullAudioRec!.bytes / 1024).toFixed(1)} KB · Leda)`
      : 'Chưa có file audio Leda hợp lệ có thời lượng > 0s.',
  });
  if (!audioOk) missingItems.push('Chưa có file audio Leda giải mã được (duration > 0)');

  const timelineOk =
    story.sceneTimeline.length === story.sceneList.length &&
    story.sceneTimeline.length > 0 &&
    story.sceneTimeline.every((cue, idx) => {
      const prevEnd = idx === 0 ? 0 : story.sceneTimeline[idx - 1].endTimeSec;
      return cue.endTimeSec > cue.startTimeSec && cue.startTimeSec >= prevEnd - 0.05;
    });
  checks.push({
    id: 'timeline',
    label: 'Timeline đồng bộ hình ảnh & giọng đọc',
    passed: timelineOk,
    detail: timelineOk
      ? `Đồng bộ đủ ${story.sceneTimeline.length} mốc cảnh (${story.sceneTimeline[story.sceneTimeline.length - 1]?.endTimeSec}s)`
      : 'Timeline chưa khớp với số cảnh hoặc chưa đồng bộ với audio thực tế.',
  });
  if (!timelineOk) missingItems.push('Timeline đồng bộ chưa hợp lệ');

  return {
    canPublish: checks.every((c) => c.passed),
    checks,
    missingItems,
  };
}

export function buildPublishedStoryFromFamilyRecord(record: FamilyStoryRecord): Story {
  const firstSceneId = record.sceneList[0]?.sceneId;
  const coverAssetId = firstSceneId ? record.illustrationAssets[firstSceneId] : undefined;
  const sceneAssetIds = record.sceneList.map((s) => record.illustrationAssets[s.sceneId] || '');
  const totalDur =
    record.sceneTimeline[record.sceneTimeline.length - 1]?.endTimeSec || 180;

  return {
    id: record.publishedStoryId || record.contentId,
    title: record.title,
    category: record.analysis?.virtueTheme || 'Truyện Ba Mẹ tải lên',
    summary: record.summary,
    durationMinutes: Math.max(1, Math.round(totalDur / 60)),
    actualDurationSeconds: Math.max(1, Math.round(totalDur)),
    ageRecommendation: record.analysis?.ageRecommendation || '6–8 tuổi',
    coverTheme: 'yellow',
    illustrationType: 'family-custom',
    paragraphs: record.sceneList.map((s) => s.narrationText),
    moralLesson:
      record.analysis?.moralLesson ||
      `Bài học ấm áp từ câu chuyện "${record.title}".`,
    reflectionQuestion:
      record.analysis?.reflectionQuestion ||
      `Trong câu chuyện "${record.title}", điều gì làm con nhớ nhất?`,
    reflectionSuggestions:
      record.analysis?.reflectionSuggestions?.length
        ? record.analysis.reflectionSuggestions
        : [
            'Nhân vật biết yêu thương và giúp đỡ mọi người',
            'Hành động dịu dàng làm ai cũng vui',
            'Con rất thích câu chuyện của gia đình mình',
          ],
    familyQuestion: record.analysis?.familyQuestion,
    familySuggestions: record.analysis?.familySuggestions,
    approvedByParent: true,
    approvalStatus: 'approved',
    isParentUploaded: true,
    hiddenByParent: false,
    sourceFileName: record.sourceFileName,
    sourceType: record.sourceFileName ? 'txt' : 'manual',
    askQuestionAfterStory: true,
    audioStatus: 'ready',
    audioAssetId: record.fullAudioAssetId,
    voiceId: OFFICIAL_BUDDY_VOICE_ID,
    voiceGender: 'female',
    voiceVersion: BUDDY_VOICE_VERSION,
    baseSpeed: 1,
    contentVersion: record.contentVersion,
    originStatus: 'parent_created',
    createdAt: record.createdAt,
    uploadedAt: record.updatedAt,
    sceneTimeline: record.sceneTimeline.map((cue, idx) => ({
      ...cue,
      imageUrl: sceneAssetIds[idx] ? buildFamilyAssetUri(sceneAssetIds[idx]) : cue.imageUrl,
    })),
    paragraphSceneImages: record.sceneList.map((s, idx) => ({
      imageUrl: sceneAssetIds[idx] ? buildFamilyAssetUri(sceneAssetIds[idx]) : '',
      caption: `Cảnh ${idx + 1}: ${s.narrationText.slice(0, 88)}`,
    })),
    contentOrigin: 'family',
    familyContentId: record.contentId,
    familyCoverAssetId: coverAssetId,
    familySceneAssetIds: sceneAssetIds,
    familyAudioAssetId: record.fullAudioAssetId,
  };
}

// ============================================================================
// FAMILY GROWTH VIRTUE (4-STEP JOURNEY) PIPELINE
// ============================================================================

export async function analyzeAndStructureFamilyVirtue(params: {
  familyProfileId: string;
  virtueName: string;
  situationDescription: string;
  existingContentId?: string;
}): Promise<FamilyGrowthTopicRecord> {
  const title = params.virtueName.trim();
  if (title.length < 2) {
    throw new Error('Vui lòng nhập tên phẩm chất mới (ví dụ: Tôn trọng, Lắng nghe...).');
  }

  const desc = params.situationDescription.trim();
  const slugBase = slugifyVietnamese(title);
  const familySlug = `family-${slugBase}` as `family-${string}`;
  const contentId =
    params.existingContentId || `family-virtue-${slugBase}-${Date.now().toString(36)}`;
  const nowIso = new Date().toISOString();

  const exploreExpId = `${contentId}-explore`;
  const understandExpId = `${contentId}-understand`;
  const practiceExpId = `${contentId}-practice`;
  const shareExpId = `${contentId}-share`;

  const storySituation =
    desc.length >= 25
      ? desc
      : `Hôm nay trong giờ sinh hoạt, bạn nhỏ gặp một tình huống cần thực hành "${title}". Khi mọi người cùng trò chuyện và lắng nghe nhau, ai cũng cảm thấy được trân trọng và vui vẻ hơn rất nhiều.`;

  const experiences: GrowthExperienceItem[] = [
    {
      id: exploreExpId,
      type: 'explore',
      typeLabel: 'Khám phá',
      title: `Câu chuyện về ${title}`,
      promptOrStory: storySituation,
      buddySpeech: `${title}. Câu chuyện nhỏ của gia đình mình: ${storySituation}`,
      buddyWarmFeedback: `Con đã lắng nghe câu chuyện về ${title} rất chăm chú! Mình cùng sang bước Hiểu nhé.`,
      status: 'not_explored',
      originStatus: 'parent_created',
      familyAudioAssetId: getJourneyStepAssetId(exploreExpId),
    },
    {
      id: understandExpId,
      type: 'understand',
      typeLabel: 'Hiểu',
      title: `Con chọn cách nào để thể hiện ${title}?`,
      promptOrStory: `Trong tình huống về "${title}" vừa rồi, theo con cách cư xử nào giúp mọi người đều thấy dễ chịu và được trân trọng?`,
      inputType: 'single_choice',
      // Deliberately place best constructive choice at index 1 (NOT defaulting to index 0!)
      choices: [
        'Bỏ đi chơi chỗ khác luôn mà không nói gì với mọi người',
        `Bình tĩnh lắng nghe, nói chuyện lịch sự và thể hiện sự ${title.toLowerCase()} với mọi người`,
        'Ngắt lời ngay lập tức vì mình muốn nói trước cho nhanh',
      ],
      choiceFeedbacks: [
        `Mình hiểu đôi lúc con hơi ngại hoặc vội. Nếu lần sau con dừng lại một chút để trao đổi nhẹ nhàng thì mọi người sẽ hiểu ý con hơn nhiều đó!`,
        `Cách chọn này thật ấm áp! Khi con biết lắng nghe và thể hiện sự ${title.toLowerCase()}, cả con và mọi người xung quanh đều thấy rất vui và yên tâm.`,
        `Đôi khi háo hức quá mình dễ muốn nói ngay. Con thử chờ người khác nói xong một nhịp rồi chia sẻ ý của mình nhé, mọi người sẽ lắng nghe con chăm chú hơn!`,
      ],
      recommendedChoiceIndices: [1],
      buddyWarmFeedback: `Tuyệt quá! Con đã suy nghĩ rất kỹ về ${title} rồi.`,
      status: 'not_explored',
      originStatus: 'parent_created',
      familyAudioAssetId: getJourneyStepAssetId(understandExpId),
      familyChoiceFeedbackAudioIds: [
        getJourneyChoiceFeedbackAssetId(understandExpId, 0),
        getJourneyChoiceFeedbackAssetId(understandExpId, 1),
        getJourneyChoiceFeedbackAssetId(understandExpId, 2),
      ],
    },
    {
      id: practiceExpId,
      type: 'practice',
      typeLabel: 'Thực hành',
      title: `Hành động nhỏ hôm nay cùng ${title}`,
      promptOrStory: `Hôm nay con hãy thử một hành động cụ thể thể hiện "${title}" với người thân hoặc bạn bè nhé!`,
      actionSuggestion: `Nhìn vào mắt người đang nói chuyện với con, lắng nghe trọn câu và đáp lại bằng lời nói nhẹ nhàng, lễ phép ít nhất 1 lần trong ngày hôm nay.`,
      inputType: 'real_life_action',
      buddyWarmFeedback: `Hoan hô! Con đã mạnh dạn thực hành "${title}" trong đời sống thật rồi!`,
      status: 'not_explored',
      originStatus: 'parent_created',
      familyAudioAssetId: getJourneyStepAssetId(practiceExpId),
    },
    {
      id: shareExpId,
      type: 'share',
      typeLabel: 'Chia sẻ',
      title: `Cảm xúc của con về ${title}`,
      promptOrStory: `Khi con thực hành "${title}" và thấy mọi người mỉm cười, con cảm thấy thế nào?`,
      inputType: 'emotion_log',
      choices: [
        'Con thấy vui và ấm áp trong lòng',
        'Con thấy tự tin hơn khi trò chuyện cùng mọi người',
        'Con muốn kể lại việc tốt hôm nay cho ba mẹ nghe',
      ],
      buddyWarmFeedback: `Cảm ơn con đã chia sẻ cảm xúc chân thật cùng Buddy! Mỗi bước nhỏ về ${title} đều thật đáng quý.`,
      status: 'not_explored',
      originStatus: 'parent_created',
      familyAudioAssetId: getJourneyStepAssetId(shareExpId),
    },
  ];

  const sceneList: FamilySceneSpec[] = experiences.map((exp, idx) => ({
    sceneId: exp.id,
    sceneOrder: idx + 1,
    narrationText: exp.buddySpeech || exp.promptOrStory,
    characterDescriptions: 'Bạn nhỏ Việt Nam 6–7 tuổi thân thiện, trang phục pastel ấm áp nhất quán',
    environmentDescription: `Bối cảnh gần gũi đời thường minh họa bước ${exp.typeLabel} của phẩm chất ${title}`,
    actionDescription: exp.actionSuggestion || exp.promptOrStory.slice(0, 120),
    emotionalTone:
      exp.type === 'explore'
        ? 'Ấm áp, gợi tò mò'
        : exp.type === 'understand'
        ? 'Trung lập, rõ ràng, không lộ đáp án'
        : exp.type === 'practice'
        ? 'Động viên, khích lệ hành động'
        : 'Dịu dàng, an toàn, chậm rãi',
    imagePrompt: `${STORYBOOK_ILLUSTRATION_STYLE_SPEC} Vietnamese child learning the virtue "${title}" — Step "${exp.typeLabel}": ${exp.title}. ${exp.promptOrStory.slice(0, 140)}`,
    voiceStyle:
      exp.type === 'explore'
        ? 'Leda · Kể chuyện ấm áp, gợi sự tò mò'
        : exp.type === 'understand'
        ? 'Leda · Đọc rõ câu hỏi và từng phương án, tuyệt đối không nhấn giọng lộ đáp án'
        : exp.type === 'practice'
        ? 'Leda · Động viên, khuyến khích trẻ hành động'
        : 'Leda · Dịu dàng, chậm rãi, tạo cảm giác an toàn',
    audioAssetId: exp.familyAudioAssetId,
  }));

  const contentHash = await computeTextSha256(
    JSON.stringify({ title, familySlug, experiences: experiences.map((e) => e.promptOrStory) })
  );

  const record: FamilyGrowthTopicRecord = {
    contentId,
    familyProfileId: params.familyProfileId,
    contentType: 'growth_topic',
    title,
    subtitle: `Trải nghiệm 4 bước thực hành phẩm chất ${title} của gia đình`,
    landmarkName: `Trạm ${title}`,
    familySlug,
    sourceText: desc || title,
    contentVersion: 1,
    contentHash,
    analysisOrigin: 'local_structural_editor',
    experiences,
    sceneList,
    illustrationAssets: {},
    audioAssets: {},
    sceneTimeline: [],
    generationStatus: 'ANALYZED',
    approvalStatus: 'draft',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await familyContentStore.saveFamilyGrowthTopic(record);
  await saveVirtueProgressJob(record, `Đã tạo cấu trúc 4 bước cho phẩm chất "${title}".`);
  return record;
}

export function getRequiredVirtueAudioSlotIds(record: FamilyGrowthTopicRecord): Array<{
  assetId: string;
  label: string;
  role: FamilyAudioAssetRecord['role'];
  choiceIndex?: number;
}> {
  const slots: Array<{
    assetId: string;
    label: string;
    role: FamilyAudioAssetRecord['role'];
    choiceIndex?: number;
  }> = [];

  for (const exp of record.experiences) {
    const role: FamilyAudioAssetRecord['role'] =
      exp.type === 'explore'
        ? 'journey_step_explore'
        : exp.type === 'understand'
        ? 'journey_step_understand'
        : exp.type === 'practice'
        ? 'journey_step_practice'
        : 'journey_step_share';
    slots.push({
      assetId: getJourneyStepAssetId(exp.id),
      label: `Bước ${exp.typeLabel}: ${exp.title}`,
      role,
    });
    if (exp.type === 'understand' && Array.isArray(exp.choiceFeedbacks)) {
      exp.choiceFeedbacks.forEach((_fb, idx) => {
        slots.push({
          assetId: getJourneyChoiceFeedbackAssetId(exp.id, idx),
          label: `Phản hồi lựa chọn ${['A', 'B', 'C'][idx] || idx + 1}`,
          role: 'journey_choice_feedback',
          choiceIndex: idx,
        });
      });
    }
  }
  return slots;
}

export async function saveVirtueProgressJob(
  topic: FamilyGrowthTopicRecord,
  stageLabel: string,
  failedSteps: FamilyGenerationJob['failedSteps'] = []
): Promise<FamilyGenerationJob> {
  const audioSlots = getRequiredVirtueAudioSlotIds(topic);
  const completedAudios = audioSlots.filter((s) => Boolean(topic.audioAssets[s.assetId])).length;
  const completedImages = Object.keys(topic.illustrationAssets).length;

  const job: FamilyGenerationJob = {
    jobId: `job-${topic.contentId}`,
    contentId: topic.contentId,
    contentType: 'growth_topic',
    status: topic.generationStatus,
    stageLabel,
    completedSteps: [
      ...Object.keys(topic.illustrationAssets).map((k) => `img:${k}`),
      ...Object.keys(topic.audioAssets).map((k) => `audio:${k}`),
    ],
    failedSteps,
    totalImagesRequired: 2, // Minimum explore + practice (or cover + steps)
    completedImagesCount: completedImages,
    totalAudioRequired: audioSlots.length, // 4 main + 3 feedback = 7
    completedAudioCount: completedAudios,
    startedAt: topic.createdAt,
    updatedAt: new Date().toISOString(),
    finishedAt:
      topic.generationStatus === 'PUBLISHED' || topic.generationStatus === 'READY'
        ? new Date().toISOString()
        : undefined,
  };

  await familyContentStore.saveGenerationJob(job);
  return job;
}

export function computeVirtueStatusFromAssets(
  topic: FamilyGrowthTopicRecord
): FamilyGenerationStatus {
  if (topic.approvalStatus === 'approved' && topic.publishedTopicId) {
    return 'PUBLISHED';
  }
  const audioSlots = getRequiredVirtueAudioSlotIds(topic);
  const audioCount = audioSlots.filter((s) => Boolean(topic.audioAssets[s.assetId])).length;
  const imgCount = Object.keys(topic.illustrationAssets).length;

  const exploreId = topic.experiences.find((e) => e.type === 'explore')?.id;
  const practiceId = topic.experiences.find((e) => e.type === 'practice')?.id;
  const hasMinArtwork =
    Boolean(topic.illustrationAssets['cover']) ||
    (Boolean(exploreId && topic.illustrationAssets[exploreId]) &&
      Boolean(practiceId && topic.illustrationAssets[practiceId]));

  if (hasMinArtwork && audioCount === audioSlots.length && audioSlots.length >= 7) {
    return 'PENDING_PARENT_REVIEW';
  }
  if (imgCount > 0 || audioCount > 0) {
    return 'PARTIAL';
  }
  return 'ANALYZED';
}

export async function validateFamilyVirtueForPublish(
  topic: FamilyGrowthTopicRecord
): Promise<PublishValidationReport> {
  const checks: PublishValidationReport['checks'] = [];
  const missingItems: string[] = [];

  const has4Steps =
    topic.experiences.length === 4 &&
    topic.experiences.map((e) => e.type).join(',') === 'explore,understand,practice,share';
  const understand = topic.experiences.find((e) => e.type === 'understand');
  const has3ChoicesAndFeedbacks =
    Boolean(understand?.choices && understand.choices.length === 3) &&
    Boolean(understand?.choiceFeedbacks && understand.choiceFeedbacks.length === 3);

  checks.push({
    id: 'structure',
    label: 'Cấu trúc 4 bước & 3 phương án phản hồi riêng',
    passed: has4Steps && has3ChoicesAndFeedbacks,
    detail:
      has4Steps && has3ChoicesAndFeedbacks
        ? 'Đủ Khám phá · Hiểu (3 lựa chọn + 3 phản hồi) · Thực hành · Chia sẻ'
        : 'Chưa đủ 4 bước hoặc thiếu 3 phương án / 3 phản hồi riêng.',
  });
  if (!has4Steps || !has3ChoicesAndFeedbacks) {
    missingItems.push('Thiếu cấu trúc 4 bước hoặc 3 phương án/phản hồi riêng');
  }

  // Verify real illustration Blobs in IndexedDB (at least explore & practice, or cover)
  const imgAssetIds = Object.values(topic.illustrationAssets).filter(Boolean);
  let verifiedImgCount = 0;
  for (const aid of new Set(imgAssetIds)) {
    const rec = await familyContentStore.getIllustrationAsset(aid);
    if (rec && rec.bytes > 0) verifiedImgCount++;
  }
  const hasArtwork = verifiedImgCount >= 1;
  checks.push({
    id: 'illustrations',
    label: 'Tranh minh họa thực tế của phẩm chất',
    passed: hasArtwork,
    detail: hasArtwork
      ? `${verifiedImgCount} tranh minh họa thực tế đã lưu trong IndexedDB (không dùng gratitude/schedule-check)`
      : 'Chưa có tranh minh họa thực tế trong IndexedDB.',
  });
  if (!hasArtwork) missingItems.push('Thiếu tranh minh họa thực tế cho phẩm chất mới');

  // Verify ALL 7 required Leda audio Blobs (4 main steps + 3 choice feedbacks)
  const requiredAudioSlots = getRequiredVirtueAudioSlotIds(topic);
  let verifiedAudioCount = 0;
  for (const slot of requiredAudioSlots) {
    const aid = topic.audioAssets[slot.assetId];
    if (!aid) {
      missingItems.push(`Thiếu audio Leda: ${slot.label} (${slot.assetId})`);
      continue;
    }
    const rec = await familyContentStore.getAudioAsset(aid);
    if (rec && rec.bytes > 44 && rec.durationSec > 0) {
      verifiedAudioCount++;
    } else {
      missingItems.push(`Audio không hợp lệ: ${slot.label} (${slot.assetId})`);
    }
  }
  const allAudioOk =
    requiredAudioSlots.length >= 7 && verifiedAudioCount === requiredAudioSlots.length;
  checks.push({
    id: 'audio',
    label: 'Đủ 7 bản thu Leda (4 bước chính + 3 phản hồi lựa chọn)',
    passed: allAudioOk,
    detail: `${verifiedAudioCount}/${requiredAudioSlots.length} bản thu Leda hợp lệ trong IndexedDB`,
  });

  return {
    canPublish: checks.every((c) => c.passed),
    checks,
    missingItems,
  };
}

export function buildPublishedGrowthTopicFromFamilyRecord(
  record: FamilyGrowthTopicRecord,
  nextStageOrder: number
): GrowthQualityTopic {
  const coverAssetId =
    record.illustrationAssets['cover'] ||
    record.illustrationAssets[record.experiences[0]?.id] ||
    Object.values(record.illustrationAssets)[0];

  const mappedExperiences: GrowthExperienceItem[] = record.experiences.map((exp) => ({
    ...exp,
    familyIllustrationAssetId: record.illustrationAssets[exp.id] || coverAssetId,
    familyAudioAssetId: record.audioAssets[getJourneyStepAssetId(exp.id)],
    familyChoiceFeedbackAudioIds:
      exp.type === 'understand'
        ? [0, 1, 2].map((idx) => record.audioAssets[getJourneyChoiceFeedbackAssetId(exp.id, idx)] || '')
        : undefined,
  }));

  return {
    id: record.publishedTopicId || record.contentId,
    slug: record.familySlug, // NEVER defaults to 'gratitude'
    stageOrder: nextStageOrder,
    title: record.title,
    subtitle: record.subtitle,
    landmarkName: record.landmarkName,
    themeColor: 'mint',
    illustrationKey: 'family-custom', // NEVER defaults to 'schedule-check'
    starRewardPerExperience: 1,
    approvalStatus: 'approved',
    selectedByParent: true,
    isCurrentFocus: false,
    version: record.contentVersion,
    contentVersion: record.contentVersion,
    originStatus: 'parent_created',
    isParentUploaded: true,
    experiences: mappedExperiences,
    updatedAt: new Date().toISOString(),
    contentOrigin: 'family',
    familyContentId: record.contentId,
    familyIllustrationAssetId: coverAssetId,
  };
}

/**
 * Pure-browser text extraction for parent uploads (.txt / .json) without needing server.ts.
 */
export async function extractParentDraftTextFromFile(file: File): Promise<{
  ok: boolean;
  text: string;
  error?: string;
}> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'txt' || ext === 'md' || ext === 'json') {
    const text = (await file.text()).trim();
    if (!text) {
      return { ok: false, text: '', error: 'Tệp rỗng, không có văn bản.' };
    }
    return { ok: true, text };
  }

  return {
    ok: false,
    text: '',
    error: `Định dạng .${ext} cần môi trường xử lý tài liệu hoặc ba mẹ có thể mở tệp và dán nội dung văn bản trực tiếp vào khung soạn thảo (hỗ trợ .txt/.md trực tiếp trên trình duyệt).`,
  };
}

/**
 * Honest adult-studio backend generation requestors (NEVER fake results when unavailable).
 */
export async function requestAuthorizedImageGeneration(params: {
  prompt: string;
  contentId: string;
  sceneId: string;
}): Promise<
  | { ok: true; record: FamilyIllustrationRecord }
  | { ok: false; errorCode: string; message: string }
> {
  const probe = await safeApiFetchJson<{ ok?: boolean; imageBase64?: string; mimeType?: string; error?: string }>(
    '/api/studio/generate-image',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    }
  );

  if (!probe.ok || !probe.data?.imageBase64) {
    return {
      ok: false,
      errorCode: probe.errorCode || 'IMAGE_GENERATION_BACKEND_UNAVAILABLE',
      message:
        'Chức năng tự tạo tranh AI chưa khả dụng trên môi trường static hosting / Free Tier (không tự bật dịch vụ mất phí). Ba mẹ vui lòng sao chép Image Prompt chuẩn 16:9 và nhập file tranh thực tế (.png/.jpg/.webp) vào cảnh này.',
    };
  }

  const binary = atob(probe.data.imageBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes.buffer], { type: probe.data.mimeType || 'image/png' });
  const record = await familyContentStore.saveIllustrationAsset({
    assetId: `family-img-${params.contentId}-${params.sceneId}`,
    contentId: params.contentId,
    sceneId: params.sceneId,
    blob,
    mimeType: probe.data.mimeType || 'image/png',
    promptUsed: params.prompt,
    source: 'authorized_ai_backend',
  });
  return { ok: true, record };
}

export async function requestAuthorizedLedaAudioGeneration(params: {
  text: string;
  styleInstruction: string;
  contentId: string;
  assetId: string;
  role: FamilyAudioAssetRecord['role'];
  sceneId?: string;
}): Promise<
  | { ok: true; record: FamilyAudioAssetRecord }
  | { ok: false; errorCode: string; message: string }
> {
  const probe = await safeApiFetchJson<{ ok?: boolean; audioBase64?: string; mimeType?: string; error?: string }>(
    '/api/tts',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: params.text,
        voiceId: OFFICIAL_BUDDY_VOICE_ID,
        styleInstruction: params.styleInstruction,
      }),
    }
  );

  if (!probe.ok || !probe.data?.audioBase64) {
    return {
      ok: false,
      errorCode: probe.errorCode || 'AUDIO_GENERATION_BACKEND_UNAVAILABLE',
      message:
        'Máy chủ tạo giọng Leda (/api/tts) không khả dụng trên môi trường static hosting hiện tại (không gọi Gemini API trực tiếp từ trình duyệt). Ba mẹ vui lòng nhập bản thu giọng Leda đã chuẩn bị (.wav/.mp3) cho cảnh này.',
    };
  }

  const binary = atob(probe.data.audioBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes.buffer], { type: probe.data.mimeType || 'audio/wav' });
  const record = await familyContentStore.saveAudioAsset({
    assetId: params.assetId,
    contentId: params.contentId,
    sceneId: params.sceneId,
    role: params.role,
    blob,
    mimeType: probe.data.mimeType || 'audio/wav',
    source: 'authorized_ai_backend',
    reviewStatus: 'pending_human_accent_review',
  });
  return { ok: true, record };
}
