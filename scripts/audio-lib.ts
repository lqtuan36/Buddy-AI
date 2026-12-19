import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import type { AudioManifestDocument, AudioManifestEntry } from '../src/services/audioAssetStore';
import type { StorySceneCue } from '../src/types/domain';
import {
  buildWavBytesFromPcm,
  concatenateUint8Arrays,
  isRiffWavBytes,
  parseAudioBytesToNormalizedPcm24kMono,
} from '../src/services/firebaseAiTtsService';
import {
  BUDDY_CONTENT_VERSION,
  BUDDY_VOICE_VERSION,
  OFFICIAL_BUDDY_VOICE_ID,
} from '../src/services/brandVoiceIdentity';

export const AUDIO_STORE_DIR = path.resolve(process.cwd(), 'audio-store');
export const AUDIO_STORE_FILES_DIR = path.join(AUDIO_STORE_DIR, 'files');
export const AUDIO_STORE_SEGMENTS_DIR = path.join(AUDIO_STORE_DIR, 'segments');
export const AUDIO_STORE_INDEX_PATH = path.join(AUDIO_STORE_DIR, 'index.json');
export const PUBLIC_AUDIO_DIR = path.resolve(process.cwd(), 'public', 'audio');
export const PUBLIC_AUDIO_MANIFEST_PATH = path.join(PUBLIC_AUDIO_DIR, 'audio-manifest.json');

export const SAMPLE_RATE = 24000;
export const BYTES_PER_SECOND = SAMPLE_RATE * 2; // 16-bit mono = 48,000 bytes/sec

export type AudioPipelineErrorCode =
  | 'MISSING_API_KEY'
  | 'MISSING_EXECUTION_PERMISSION'
  | 'INVALID_API_KEY'
  | 'MODEL_NOT_FOUND'
  | 'UNSUPPORTED_SDK'
  | 'PERMISSION_DENIED'
  | 'RATE_LIMIT'
  | 'DAILY_QUOTA_EXHAUSTED'
  | 'BILLING_REQUIRED'
  | 'NETWORK_ERROR'
  | 'INVALID_AUDIO_FORMAT'
  | 'FILE_WRITE_ERROR'
  | 'MANIFEST_ERROR'
  | 'PROVIDER_POLICY_RESTRICTION';

export type AudioRunStatus = 'COMPLETE' | 'PARTIAL' | 'BLOCKED';

export class AudioPipelineError extends Error {
  readonly code: AudioPipelineErrorCode;
  readonly httpStatus?: number;
  readonly model?: string;

  constructor(
    code: AudioPipelineErrorCode,
    message: string,
    opts?: { httpStatus?: number; model?: string; cause?: unknown }
  ) {
    super(message);
    this.name = 'AudioPipelineError';
    this.code = code;
    this.httpStatus = opts?.httpStatus;
    this.model = opts?.model;
    if (opts?.cause !== undefined) {
      (this as unknown as { cause?: unknown }).cause = opts.cause;
    }
  }
}

export interface LoadedOfflineEnvInfo {
  loadedFiles: string[];
  hasAllowFlag: boolean;
  hasApiKey: boolean;
  apiKeySource: 'system_env' | '.env.local' | '.env' | 'missing';
}

const PLACEHOLDER_KEYS = new Set(['', 'MY_GEMINI_API_KEY', 'YOUR_GEMINI_API_KEY', 'REPLACE_ME']);

function isValidNonPlaceholderKey(val: string | undefined): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed || PLACEHOLDER_KEYS.has(trimmed)) return false;
  return true;
}

/**
 * Unified offline developer env loader shared by audio-prepare.ts and audio-generate.ts.
 * Priority: existing valid system env > .env.local > .env.
 * Never overwrites valid existing system env vars and never logs secret values.
 */
export function loadOfflineAudioEnv(cwd = process.cwd()): LoadedOfflineEnvInfo {
  const hadValidSystemKey = isValidNonPlaceholderKey(process.env.GEMINI_API_KEY);
  let apiKeySource: LoadedOfflineEnvInfo['apiKeySource'] = hadValidSystemKey
    ? 'system_env'
    : 'missing';
  const loadedFiles: string[] = [];

  for (const envFile of ['.env.local', '.env'] as const) {
    const fullPath = path.resolve(cwd, envFile);
    if (!fs.existsSync(fullPath)) continue;
    const raw = fs.readFileSync(fullPath, 'utf8');
    const parsed = dotenv.parse(raw);
    loadedFiles.push(envFile);

    for (const [k, v] of Object.entries(parsed)) {
      const existing = process.env[k];
      if (k === 'GEMINI_API_KEY') {
        if (!isValidNonPlaceholderKey(existing) && isValidNonPlaceholderKey(v)) {
          process.env[k] = v.trim();
          apiKeySource = envFile;
        }
      } else if (existing === undefined || existing.trim() === '') {
        if (v !== undefined && v.trim() !== '') {
          process.env[k] = v.trim();
        }
      }
    }
  }

  return {
    loadedFiles,
    hasAllowFlag: process.env.BUDDY_ALLOW_OFFLINE_TTS === '1',
    hasApiKey: isValidNonPlaceholderKey(process.env.GEMINI_API_KEY),
    apiKeySource,
  };
}

export function classifyAudioPipelineError(
  err: unknown,
  model?: string
): AudioPipelineError {
  if (err instanceof AudioPipelineError) {
    return err;
  }

  const errObj = (err && typeof err === 'object' ? err : {}) as Record<string, unknown>;
  const rawMessage = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const lower = rawMessage.toLowerCase();

  let httpStatus: number | undefined;
  if (typeof errObj.status === 'number') {
    httpStatus = errObj.status;
  } else if (typeof errObj.statusCode === 'number') {
    httpStatus = errObj.statusCode;
  } else {
    const m = rawMessage.match(/\b(400|401|402|403|404|429|500|502|503|504)\b/);
    if (m) httpStatus = Number(m[1]);
  }

  // Redact any accidental API key echo in provider messages
  const safeMessage = rawMessage.replace(/AIza[0-9A-Za-z_-]{15,}/g, '[REDACTED_KEY]');

  if (
    /missing_execution_permission|BUDDY_ALLOW_OFFLINE_TTS/i.test(safeMessage)
  ) {
    return new AudioPipelineError('MISSING_EXECUTION_PERMISSION', safeMessage, {
      httpStatus,
      model,
      cause: err,
    });
  }
  if (/missing_api_key|missing gemini_api_key/i.test(safeMessage)) {
    return new AudioPipelineError('MISSING_API_KEY', safeMessage, {
      httpStatus,
      model,
      cause: err,
    });
  }
  if (
    /interactions.*undefined|is not a function|unsupported_sdk|cannot read properties of undefined.*interactions/i.test(
      safeMessage
    )
  ) {
    return new AudioPipelineError('UNSUPPORTED_SDK', safeMessage, {
      httpStatus,
      model,
      cause: err,
    });
  }
  if (
    /manifest_error|failed to package manifest/i.test(safeMessage)
  ) {
    return new AudioPipelineError('MANIFEST_ERROR', safeMessage, {
      httpStatus,
      model,
      cause: err,
    });
  }
  if (
    /file_write_error|eacces|enospc|erofs|ebusy/i.test(safeMessage)
  ) {
    return new AudioPipelineError('FILE_WRITE_ERROR', safeMessage, {
      httpStatus,
      model,
      cause: err,
    });
  }
  if (
    /invalid_audio_format|invalid_wav|not_riff_wav|silent_or_near_silent|audio_too_short|empty_output_audio/i.test(
      safeMessage
    )
  ) {
    return new AudioPipelineError('INVALID_AUDIO_FORMAT', safeMessage, {
      httpStatus,
      model,
      cause: err,
    });
  }
  if (
    httpStatus === 401 ||
    /api_key_invalid|api key not valid|invalid api key|unauthenticated/i.test(safeMessage)
  ) {
    return new AudioPipelineError('INVALID_API_KEY', safeMessage, {
      httpStatus: httpStatus ?? 401,
      model,
      cause: err,
    });
  }
  if (
    httpStatus === 404 ||
    /not_found|model.*not found|models\/.*is not found/i.test(safeMessage)
  ) {
    return new AudioPipelineError('MODEL_NOT_FOUND', safeMessage, {
      httpStatus: httpStatus ?? 404,
      model,
      cause: err,
    });
  }
  if (
    /billing|paid tier|paid api key|enable billing|credit card|upgrade your plan|payment required/i.test(
      lower
    ) &&
    !/per day|requests per day|daily/i.test(lower)
  ) {
    return new AudioPipelineError('BILLING_REQUIRED', safeMessage, {
      httpStatus,
      model,
      cause: err,
    });
  }
  if (
    /prohibited_content|safety|policy|content.*blocked|harm_category|recitation|cannot generate speech for/i.test(
      lower
    )
  ) {
    return new AudioPipelineError('PROVIDER_POLICY_RESTRICTION', safeMessage, {
      httpStatus,
      model,
      cause: err,
    });
  }
  if (httpStatus === 403 || /permission_denied|forbidden|caller does not have permission/i.test(lower)) {
    return new AudioPipelineError('PERMISSION_DENIED', safeMessage, {
      httpStatus: httpStatus ?? 403,
      model,
      cause: err,
    });
  }
  if (
    /per day|requests per day|daily|generaterequestsperday|all_tts_models_daily_quota_exhausted/i.test(
      lower
    )
  ) {
    return new AudioPipelineError('DAILY_QUOTA_EXHAUSTED', safeMessage, {
      httpStatus: httpStatus ?? 429,
      model,
      cause: err,
    });
  }
  if (
    httpStatus === 429 ||
    /resource_exhausted|rate limit|too many requests|quota|per minute|rpm|tpm/i.test(lower)
  ) {
    return new AudioPipelineError('RATE_LIMIT', safeMessage, {
      httpStatus: httpStatus ?? 429,
      model,
      cause: err,
    });
  }
  if (
    /enotfound|econnrefused|econnreset|etimedout|fetch failed|network|socket|und_err|500|502|503|504|unavailable/i.test(
      lower
    )
  ) {
    return new AudioPipelineError('NETWORK_ERROR', safeMessage, {
      httpStatus,
      model,
      cause: err,
    });
  }

  return new AudioPipelineError('NETWORK_ERROR', safeMessage, {
    httpStatus,
    model,
    cause: err,
  });
}

export interface StoredAudioRecord {
  id: string;
  kind: 'utterance' | 'podcast_episode' | 'audition';
  voiceId: 'Leda';
  voiceVersion: string;
  context: string;
  contentHash: string;
  fileSha256: string;
  relativeStoreFile: string;
  mimeType: string;
  bytes: number;
  durationSec: number;
  sampleRate: number;
  rmsAmplitude: number;
  peakAmplitude: number;
  textNormalized: string;
  lookupKeys: string[];
  storyId?: string;
  sceneTimeline?: StorySceneCue[];
  reviewStatus: 'pending_human_accent_review' | 'human_approved';
  source: 'offline_gemini_leda_trial' | 'imported_approved_leda';
  modelUsed?: string;
  verifiedAt: string;
}

export interface AudioStoreIndex {
  schemaVersion: number;
  voiceId: 'Leda';
  voiceVersion: string;
  updatedAt: string;
  records: Record<string, StoredAudioRecord>;
}

export function ensureAudioDirectories(): void {
  fs.mkdirSync(AUDIO_STORE_FILES_DIR, { recursive: true });
  fs.mkdirSync(AUDIO_STORE_SEGMENTS_DIR, { recursive: true });
  fs.mkdirSync(path.join(PUBLIC_AUDIO_DIR, 'clips'), { recursive: true });
  fs.mkdirSync(path.join(PUBLIC_AUDIO_DIR, 'podcasts'), { recursive: true });
}

export function getSegmentCheckpointPath(
  itemId: string,
  itemContentHash: string,
  segmentIndex: number,
  segmentText: string
): string {
  const shortItemHash = itemContentHash.slice(0, 12);
  const segHash = crypto.createHash('sha256').update(segmentText, 'utf8').digest('hex').slice(0, 10);
  const dir = path.join(AUDIO_STORE_SEGMENTS_DIR, `${itemId}.${shortItemHash}`);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `seg-${String(segmentIndex + 1).padStart(2, '0')}.${segHash}.wav`);
}

export function cleanupSegmentCheckpoints(itemId: string, itemContentHash: string): void {
  const shortItemHash = itemContentHash.slice(0, 12);
  const dir = path.join(AUDIO_STORE_SEGMENTS_DIR, `${itemId}.${shortItemHash}`);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function loadAudioStoreIndex(): AudioStoreIndex {
  ensureAudioDirectories();
  if (!fs.existsSync(AUDIO_STORE_INDEX_PATH)) {
    return {
      schemaVersion: 1,
      voiceId: OFFICIAL_BUDDY_VOICE_ID,
      voiceVersion: BUDDY_VOICE_VERSION,
      updatedAt: new Date().toISOString(),
      records: {},
    };
  }
  const raw = fs.readFileSync(AUDIO_STORE_INDEX_PATH, 'utf8');
  const parsed = JSON.parse(raw) as AudioStoreIndex;
  return {
    schemaVersion: parsed.schemaVersion || 1,
    voiceId: OFFICIAL_BUDDY_VOICE_ID,
    voiceVersion: parsed.voiceVersion || BUDDY_VOICE_VERSION,
    updatedAt: parsed.updatedAt || new Date().toISOString(),
    records: parsed.records || {},
  };
}

export function saveAudioStoreIndex(index: AudioStoreIndex): void {
  ensureAudioDirectories();
  index.updatedAt = new Date().toISOString();
  fs.writeFileSync(AUDIO_STORE_INDEX_PATH, JSON.stringify(index, null, 2), 'utf8');
}

export function sha256Buffer(buf: Uint8Array): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export interface WavAnalysisResult {
  valid: boolean;
  reason?: string;
  bytes: number;
  durationSec: number;
  sampleRate: number;
  rmsAmplitude: number;
  peakAmplitude: number;
  pcmBytes: Uint8Array;
}

export function analyzeWavBuffer(rawBytes: Uint8Array): WavAnalysisResult {
  if (!isRiffWavBytes(rawBytes)) {
    return {
      valid: false,
      reason: 'NOT_RIFF_WAV',
      bytes: rawBytes.byteLength,
      durationSec: 0,
      sampleRate: 0,
      rmsAmplitude: 0,
      peakAmplitude: 0,
      pcmBytes: new Uint8Array(0),
    };
  }

  const parsed = parseAudioBytesToNormalizedPcm24kMono(rawBytes, 'audio/wav');
  const pcm = parsed.pcmBytes;
  if (!pcm || pcm.byteLength < 4800) {
    return {
      valid: false,
      reason: 'AUDIO_TOO_SHORT',
      bytes: rawBytes.byteLength,
      durationSec: Number((pcm.byteLength / BYTES_PER_SECOND).toFixed(2)),
      sampleRate: parsed.sourceSampleRate,
      rmsAmplitude: 0,
      peakAmplitude: 0,
      pcmBytes: pcm,
    };
  }

  const sampleCount = Math.floor(pcm.byteLength / 2);
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < sampleCount; i++) {
    const val = view.getInt16(i * 2, true) / 32768;
    const abs = Math.abs(val);
    if (abs > peak) peak = abs;
    sumSq += val * val;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, sampleCount));
  const durationSec = Number((pcm.byteLength / BYTES_PER_SECOND).toFixed(2));

  if (rms < 0.002 || peak < 0.01) {
    return {
      valid: false,
      reason: `SILENT_OR_NEAR_SILENT_AUDIO (rms=${rms.toFixed(5)}, peak=${peak.toFixed(4)})`,
      bytes: rawBytes.byteLength,
      durationSec,
      sampleRate: SAMPLE_RATE,
      rmsAmplitude: Number(rms.toFixed(5)),
      peakAmplitude: Number(peak.toFixed(4)),
      pcmBytes: pcm,
    };
  }

  return {
    valid: true,
    bytes: rawBytes.byteLength,
    durationSec,
    sampleRate: SAMPLE_RATE,
    rmsAmplitude: Number(rms.toFixed(5)),
    peakAmplitude: Number(peak.toFixed(4)),
    pcmBytes: pcm,
  };
}

/**
 * Applies a gentle cosine fade-out over the final tail of a goodnight PCM clip
 * so the closing voice settles calmly without abrupt cutoff.
 */
export function applyGentleEndFadeToPcm(pcmBytes: Uint8Array, fadeDurationSec = 1.2): Uint8Array {
  const out = new Uint8Array(pcmBytes);
  const totalSamples = Math.floor(out.byteLength / 2);
  const fadeSamples = Math.min(Math.floor(totalSamples * 0.35), Math.floor(SAMPLE_RATE * fadeDurationSec));
  if (fadeSamples <= 0) return out;

  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const startIdx = totalSamples - fadeSamples;
  for (let i = 0; i < fadeSamples; i++) {
    const progress = i / fadeSamples; // 0 -> 1
    // Smooth cosine curve down to 0.32x gentle whisper tail
    const gain = 0.32 + 0.68 * (0.5 * (1 + Math.cos(Math.PI * progress)));
    const idx = startIdx + i;
    const sample = view.getInt16(idx * 2, true);
    const scaled = Math.max(-32768, Math.min(32767, Math.round(sample * gain)));
    view.setInt16(idx * 2, scaled, true);
  }
  return out;
}

export function createSilencePcm24k(durationSec: number): Uint8Array {
  const samples = Math.max(0, Math.round(SAMPLE_RATE * durationSec));
  return new Uint8Array(samples * 2);
}

export function stitchSegmentsToWavWithTimeline(params: {
  segmentPcms: Uint8Array[];
  captions: string[];
  moods: string[];
  pauseBetweenSegmentsSec?: number;
}): {
  wavBytes: Uint8Array;
  durationSec: number;
  sceneTimeline: StorySceneCue[];
} {
  const pauseSec = params.pauseBetweenSegmentsSec ?? 0.55;
  const pausePcm = createSilencePcm24k(pauseSec);
  const chunks: Uint8Array[] = [];
  const sceneTimeline: StorySceneCue[] = [];
  let cursorSec = 0;

  for (let i = 0; i < params.segmentPcms.length; i++) {
    const segPcm = params.segmentPcms[i];
    const isLast = i === params.segmentPcms.length - 1;
    const combined = isLast ? segPcm : concatenateUint8Arrays([segPcm, pausePcm]);
    const durSec = combined.byteLength / BYTES_PER_SECOND;
    const startTimeSec = Number(cursorSec.toFixed(2));
    const endTimeSec = Number((cursorSec + durSec).toFixed(2));
    cursorSec += durSec;

    chunks.push(combined);
    sceneTimeline.push({
      sceneIndex: i,
      paragraphIndex: i,
      startTimeSec,
      endTimeSec,
      imageUrl: '',
      caption: params.captions[i] || `Cảnh ${i + 1}`,
      mood: params.moods[i] || 'warm',
    });
  }

  const fullPcm = concatenateUint8Arrays(chunks);
  const wavBytes = buildWavBytesFromPcm(fullPcm, SAMPLE_RATE, 1, 16);
  const totalDur = Number((fullPcm.byteLength / BYTES_PER_SECOND).toFixed(2));
  if (sceneTimeline.length > 0) {
    sceneTimeline[sceneTimeline.length - 1].endTimeSec = totalDur;
  }

  return {
    wavBytes,
    durationSec: totalDur,
    sceneTimeline,
  };
}

/**
 * Packages all verified records in `audio-store/index.json` into `public/audio/`
 * with content-hashed filenames and writes `public/audio/audio-manifest.json`.
 */
export function packageStoreToPublicManifest(index: AudioStoreIndex): AudioManifestDocument {
  ensureAudioDirectories();
  const entries: AudioManifestEntry[] = [];
  const expectedFiles = new Set<string>();

  for (const record of Object.values(index.records)) {
    if (record.voiceId !== OFFICIAL_BUDDY_VOICE_ID || record.voiceVersion !== BUDDY_VOICE_VERSION) {
      continue;
    }
    const storeFilePath = path.resolve(AUDIO_STORE_DIR, record.relativeStoreFile);
    if (!fs.existsSync(storeFilePath)) continue;

    const ext = record.mimeType === 'audio/mpeg' ? 'mp3' : 'wav';
    const subDir = record.kind === 'podcast_episode' ? 'podcasts' : 'clips';
    const shortHash = record.contentHash.slice(0, 12);
    const fileName = `${record.id}.${shortHash}.${ext}`;
    const publicTargetPath = path.resolve(PUBLIC_AUDIO_DIR, subDir, fileName);
    expectedFiles.add(publicTargetPath);

    if (
      storeFilePath !== publicTargetPath &&
      (!fs.existsSync(publicTargetPath) || fs.statSync(publicTargetPath).size !== record.bytes)
    ) {
      fs.copyFileSync(storeFilePath, publicTargetPath);
    }

    entries.push({
      id: record.id,
      kind: record.kind,
      voiceId: 'Leda',
      voiceVersion: record.voiceVersion,
      context: record.context,
      contentHash: record.contentHash,
      contentVersion: BUDDY_CONTENT_VERSION,
      textNormalized: record.textNormalized,
      lookupKeys: record.lookupKeys,
      url: `/audio/${subDir}/${fileName}`,
      mimeType: record.mimeType,
      bytes: record.bytes,
      durationSec: record.durationSec,
      sampleRate: record.sampleRate,
      storyId: record.storyId,
      sceneTimeline: record.sceneTimeline,
      status: 'ready',
      reviewStatus: record.reviewStatus,
      source: record.source,
      verifiedAt: record.verifiedAt,
    });
  }

  // Prune stale hashed files in public/audio/clips & public/audio/podcasts
  for (const subDir of ['clips', 'podcasts']) {
    const dir = path.join(PUBLIC_AUDIO_DIR, subDir);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      const full = path.join(dir, f);
      if (!expectedFiles.has(full)) {
        fs.unlinkSync(full);
      }
    }
  }

  entries.sort((a, b) => a.id.localeCompare(b.id));

  const manifest: AudioManifestDocument = {
    schemaVersion: 1,
    contentVersion: BUDDY_CONTENT_VERSION,
    voiceId: 'Leda',
    voiceVersion: BUDDY_VOICE_VERSION,
    generatedAt: new Date().toISOString(),
    entries,
  };

  fs.writeFileSync(PUBLIC_AUDIO_MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
  return manifest;
}
