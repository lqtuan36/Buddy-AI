import type {
  FamilyAudioAssetRecord,
  FamilyBackupChecksumReport,
  FamilyContentExportBundle,
  FamilyGenerationJob,
  FamilyGrowthTopicRecord,
  FamilyIllustrationRecord,
  FamilyParentApprovalRecord,
  FamilySceneTimelineRecord,
  FamilyStoryRecord,
  SerializedBinaryAsset,
  StorageQuotaCheckResult,
} from '../types/familyStudio';
import type { StorySceneCue } from '../types/domain';
import {
  buildWavBytesFromPcm,
  concatenateUint8Arrays,
  isRiffWavBytes,
  parseAudioBytesToNormalizedPcm24kMono,
} from './firebaseAiTtsService';
import { BUDDY_VOICE_VERSION, OFFICIAL_BUDDY_VOICE_ID } from './brandVoiceIdentity';
import { validateAudioBinaryBytes, type AudioManifestEntry, type LoadedAudioAsset } from './audioAssetStore';

/**
 * BUDDY V2.7 — DEDICATED FAMILY CONTENT INDEXEDDB STORE
 * Strictly separates private Family Content & binary Blobs from Built-in seed data and localStorage.
 *
 * 7 Dedicated Object Stores:
 *   1. familyStories
 *   2. familyGrowthTopics
 *   3. familyIllustrations
 *   4. familyAudioAssets
 *   5. familySceneTimelines
 *   6. generationJobs
 *   7. parentApprovals
 *
 * Guarantees:
 * - Never stores large audio/image Blobs as base64 in localStorage.
 * - Checks available browser storage quota before saving Blobs.
 * - Verifies SHA-256 checksums on export/import and integrity audits.
 * - Decodes & validates WAV/audio duration > 0 and image magic headers before storing.
 * - Never writes private family data into shared `public/` paths.
 */

export const FAMILY_STUDIO_DB_NAME = 'buddy_family_studio_v1';
export const FAMILY_STUDIO_DB_VERSION = 1;

export const FAMILY_STORE_NAMES = {
  stories: 'familyStories',
  growthTopics: 'familyGrowthTopics',
  illustrations: 'familyIllustrations',
  audioAssets: 'familyAudioAssets',
  sceneTimelines: 'familySceneTimelines',
  generationJobs: 'generationJobs',
  parentApprovals: 'parentApprovals',
} as const;

export const FAMILY_ASSET_URI_PREFIX = 'family-asset://';

export function buildFamilyAssetUri(assetId: string): string {
  return `${FAMILY_ASSET_URI_PREFIX}${assetId}`;
}

export function extractFamilyAssetId(uriOrId?: string | null): string | null {
  if (!uriOrId) return null;
  if (uriOrId.startsWith(FAMILY_ASSET_URI_PREFIX)) {
    return uriOrId.slice(FAMILY_ASSET_URI_PREFIX.length).trim() || null;
  }
  return null;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

/**
 * Pure-JS fallback hash if SubtleCrypto is unavailable in non-secure HTTP contexts.
 */
function fallbackDeterministicHexHash(bytes: Uint8Array): string {
  let h1 = 0xdeadbeef ^ bytes.byteLength;
  let h2 = 0x41c6ce57 ^ bytes.byteLength;
  for (let i = 0; i < bytes.byteLength; i++) {
    const ch = bytes[i];
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const partA = (h2 >>> 0).toString(16).padStart(8, '0');
  const partB = (h1 >>> 0).toString(16).padStart(8, '0');
  return `fb-${partA}${partB}-${bytes.byteLength.toString(16)}`;
}

export async function computeBytesSha256(bytes: Uint8Array): Promise<string> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    try {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
      return bytesToHex(new Uint8Array(digest));
    } catch {
      // Fall through to deterministic fallback
    }
  }
  return fallbackDeterministicHexHash(bytes);
}

export async function computeTextSha256(text: string): Promise<string> {
  return computeBytesSha256(new TextEncoder().encode(text));
}

export async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    const ab = await blob.arrayBuffer();
    return new Uint8Array(ab);
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
      } else {
        reject(new Error('Failed to read Blob bytes'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsArrayBuffer(blob);
  });
}

export async function computeBlobSha256(blob: Blob): Promise<string> {
  const bytes = await readBlobBytes(blob);
  return computeBytesSha256(bytes);
}

export function validateImageBinaryBytes(
  bytes: Uint8Array,
  mimeHint = ''
): { ok: true; detectedMime: string } | { ok: false; reason: string } {
  if (!bytes || bytes.byteLength < 16) {
    return { ok: false, reason: 'Tệp ảnh quá nhỏ hoặc rỗng.' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { ok: true, detectedMime: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ok: true, detectedMime: 'image/jpeg' };
  }
  // WEBP: RIFF....WEBP
  const head = String.fromCharCode(
    bytes[0],
    bytes[1],
    bytes[2],
    bytes[3],
    bytes[8],
    bytes[9],
    bytes[10],
    bytes[11]
  );
  if (head === 'RIFFWEBP') {
    return { ok: true, detectedMime: 'image/webp' };
  }
  return {
    ok: false,
    reason: `Định dạng ảnh không hợp lệ (${mimeHint || 'unknown'}). Chỉ hỗ trợ PNG, JPG hoặc WebP thực tế.`,
  };
}

/**
 * Computes real decoded duration (seconds) for WAV directly via RIFF/PCM inspection
 * or via AudioContext / HTMLAudioElement metadata for MP3/OGG/M4A.
 */
export async function decodeAudioDurationAndValidate(
  blob: Blob,
  mimeHint = ''
): Promise<
  | { ok: true; durationSec: number; sampleRate: number; detectedMime: string; bytes: Uint8Array }
  | { ok: false; reason: string }
> {
  const bytes = await readBlobBytes(blob);
  const check = validateAudioBinaryBytes(bytes, mimeHint || blob.type);
  if (!check.ok) {
    return { ok: false, reason: check.detail };
  }

  // Exact RIFF/WAVE decoding (works in both Browser and Node/Vitest!)
  if (isRiffWavBytes(bytes)) {
    const parsed = parseAudioBytesToNormalizedPcm24kMono(bytes, 'audio/wav');
    const durationSec = Number((parsed.pcmBytes.byteLength / (24000 * 2)).toFixed(2));
    if (!Number.isFinite(durationSec) || durationSec <= 0.05) {
      return {
        ok: false,
        reason: 'Tệp WAV không có dữ liệu âm thanh hợp lệ (thời lượng <= 0 giây).',
      };
    }
    return {
      ok: true,
      durationSec,
      sampleRate: parsed.sourceSampleRate || 24000,
      detectedMime: 'audio/wav',
      bytes,
    };
  }

  // Browser WebAudio decode fallback for MP3/OGG/M4A
  if (typeof window !== 'undefined') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      let ctx: AudioContext | null = null;
      try {
        ctx = new AudioCtx();
        const copy = bytes.slice().buffer;
        const decoded = await ctx.decodeAudioData(copy);
        if (Number.isFinite(decoded.duration) && decoded.duration > 0.05) {
          return {
            ok: true,
            durationSec: Number(decoded.duration.toFixed(2)),
            sampleRate: decoded.sampleRate || 24000,
            detectedMime: check.detectedMime,
            bytes,
          };
        }
      } catch {
        // Fall through to HTMLAudioElement probe
      } finally {
        if (ctx) {
          void ctx.close().catch(() => {});
        }
      }
    }

    if (typeof Audio !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
      const objUrl = URL.createObjectURL(blob);
      try {
        const dur = await new Promise<number>((resolve, reject) => {
          const el = new Audio();
          el.preload = 'metadata';
          el.onloadedmetadata = () => {
            if (Number.isFinite(el.duration) && el.duration > 0) {
              resolve(el.duration);
            } else {
              reject(new Error('Invalid audio metadata duration'));
            }
          };
          el.onerror = () => reject(new Error('HTMLAudioElement could not decode audio'));
          el.src = objUrl;
        });
        return {
          ok: true,
          durationSec: Number(dur.toFixed(2)),
          sampleRate: 24000,
          detectedMime: check.detectedMime,
          bytes,
        };
      } catch (err) {
        return {
          ok: false,
          reason: `Không giải mã được tệp âm thanh: ${err instanceof Error ? err.message : String(err)}`,
        };
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    }
  }

  return {
    ok: false,
    reason: 'Không thể giải mã độ dài thực tế của tệp âm thanh ngoài định dạng WAV trong môi trường này.',
  };
}

/**
 * Stitches multiple WAV scene segments into one continuous 24kHz 16-bit mono WAV Blob
 * and builds an exact `StorySceneCue[]` timeline from real decoded durations.
 */
export async function stitchFamilyWavSegmentsWithTimeline(params: {
  segments: Array<{
    sceneIndex: number;
    paragraphIndex: number;
    blob: Blob;
    imageAssetId?: string;
    caption: string;
    mood?: string;
  }>;
  pauseBetweenSegmentsSec?: number;
}): Promise<{
  wavBlob: Blob;
  totalDurationSec: number;
  sceneTimeline: StorySceneCue[];
  bytes: number;
}> {
  const sampleRate = 24000;
  const bytesPerSec = sampleRate * 2;
  const pauseSec = params.pauseBetweenSegmentsSec ?? 0.65;
  const pausePcm = new Uint8Array(Math.max(0, Math.round(sampleRate * pauseSec)) * 2);

  const pcmChunks: Uint8Array[] = [];
  const sceneTimeline: StorySceneCue[] = [];
  let cursorSec = 0;

  for (let i = 0; i < params.segments.length; i++) {
    const seg = params.segments[i];
    const decoded = await decodeAudioDurationAndValidate(seg.blob, 'audio/wav');
    if (!decoded.ok || !isRiffWavBytes(decoded.bytes)) {
      throw new Error(
        `Cảnh ${i + 1} không phải tệp WAV hợp lệ để ghép nối (${!decoded.ok ? decoded.reason : 'non-wav'}).`
      );
    }
    const normalized = parseAudioBytesToNormalizedPcm24kMono(decoded.bytes, 'audio/wav');
    const isLast = i === params.segments.length - 1;
    const combined = isLast
      ? normalized.pcmBytes
      : concatenateUint8Arrays([normalized.pcmBytes, pausePcm]);
    const durSec = combined.byteLength / bytesPerSec;
    const startTimeSec = Number(cursorSec.toFixed(2));
    const endTimeSec = Number((cursorSec + durSec).toFixed(2));
    cursorSec += durSec;

    pcmChunks.push(combined);
    sceneTimeline.push({
      sceneIndex: seg.sceneIndex,
      paragraphIndex: seg.paragraphIndex,
      startTimeSec,
      endTimeSec,
      imageUrl: seg.imageAssetId ? buildFamilyAssetUri(seg.imageAssetId) : '',
      caption: seg.caption,
      mood: seg.mood || (isLast ? 'bedtime-calm' : 'warm'),
    });
  }

  const fullPcm = concatenateUint8Arrays(pcmChunks);
  const wavBytes = buildWavBytesFromPcm(fullPcm, sampleRate, 1, 16);
  const totalDurationSec = Number((fullPcm.byteLength / bytesPerSec).toFixed(2));
  if (sceneTimeline.length > 0) {
    sceneTimeline[sceneTimeline.length - 1].endTimeSec = totalDurationSec;
  }

  const copy = new Uint8Array(wavBytes.byteLength);
  copy.set(wavBytes);
  const wavBlob = new Blob([copy.buffer], { type: 'audio/wav' });

  return {
    wavBlob,
    totalDurationSec,
    sceneTimeline,
    bytes: wavBytes.byteLength,
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function checkStorageQuotaBeforeSave(
  requiredBytes: number
): Promise<StorageQuotaCheckResult> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.estimate !== 'function'
  ) {
    return {
      ok: true,
      supported: false,
      requiredBytes,
    };
  }
  try {
    const est = await navigator.storage.estimate();
    const usage = est.usage ?? 0;
    const quota = est.quota ?? 0;
    if (quota > 0) {
      const available = Math.max(0, quota - usage);
      // Keep a 5MB safety buffer
      const bufferBytes = 5 * 1024 * 1024;
      if (available < requiredBytes + bufferBytes) {
        return {
          ok: false,
          supported: true,
          usageBytes: usage,
          quotaBytes: quota,
          availableBytes: available,
          requiredBytes,
          warningMessage: `Dung lượng trình duyệt còn trống (~${(available / (1024 * 1024)).toFixed(
            1
          )} MB) không đủ để lưu tệp (~${(requiredBytes / (1024 * 1024)).toFixed(
            1
          )} MB). Ba mẹ hãy sao lưu và xóa bớt nội dung cũ.`,
        };
      }
      return {
        ok: true,
        supported: true,
        usageBytes: usage,
        quotaBytes: quota,
        availableBytes: available,
        requiredBytes,
      };
    }
  } catch {
    // Ignore estimate errors
  }
  return { ok: true, supported: false, requiredBytes };
}

export class BuddyFamilyContentStore {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private ramIllustrationUrls = new Map<string, string>();

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB không khả dụng trong môi trường này.'));
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(FAMILY_STUDIO_DB_NAME, FAMILY_STUDIO_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(FAMILY_STORE_NAMES.stories)) {
          db.createObjectStore(FAMILY_STORE_NAMES.stories, { keyPath: 'contentId' });
        }
        if (!db.objectStoreNames.contains(FAMILY_STORE_NAMES.growthTopics)) {
          db.createObjectStore(FAMILY_STORE_NAMES.growthTopics, { keyPath: 'contentId' });
        }
        if (!db.objectStoreNames.contains(FAMILY_STORE_NAMES.illustrations)) {
          const store = db.createObjectStore(FAMILY_STORE_NAMES.illustrations, {
            keyPath: 'assetId',
          });
          store.createIndex('by_contentId', 'contentId', { unique: false });
        }
        if (!db.objectStoreNames.contains(FAMILY_STORE_NAMES.audioAssets)) {
          const store = db.createObjectStore(FAMILY_STORE_NAMES.audioAssets, {
            keyPath: 'assetId',
          });
          store.createIndex('by_contentId', 'contentId', { unique: false });
        }
        if (!db.objectStoreNames.contains(FAMILY_STORE_NAMES.sceneTimelines)) {
          db.createObjectStore(FAMILY_STORE_NAMES.sceneTimelines, { keyPath: 'contentId' });
        }
        if (!db.objectStoreNames.contains(FAMILY_STORE_NAMES.generationJobs)) {
          const store = db.createObjectStore(FAMILY_STORE_NAMES.generationJobs, {
            keyPath: 'jobId',
          });
          store.createIndex('by_contentId', 'contentId', { unique: false });
        }
        if (!db.objectStoreNames.contains(FAMILY_STORE_NAMES.parentApprovals)) {
          const store = db.createObjectStore(FAMILY_STORE_NAMES.parentApprovals, {
            keyPath: 'approvalId',
          });
          store.createIndex('by_contentId', 'contentId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        this.dbPromise = null;
        reject(req.error || new Error('Không thể mở cơ sở dữ liệu IndexedDB của gia đình.'));
      };
    });
    return this.dbPromise;
  }

  private async putRecord<T>(storeName: string, record: T): Promise<void> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error(`IDB write failed on ${storeName}`));
    });
  }

  private async getRecord<T>(storeName: string, key: string): Promise<T | null> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error || new Error(`IDB read failed on ${storeName}`));
    });
  }

  private async getAllRecords<T>(storeName: string): Promise<T[]> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[] | undefined) ?? []);
      req.onerror = () => reject(req.error || new Error(`IDB getAll failed on ${storeName}`));
    });
  }

  private async deleteRecord(storeName: string, key: string): Promise<void> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error(`IDB delete failed on ${storeName}`));
    });
  }

  // ---- Stories ----
  public async saveFamilyStory(record: FamilyStoryRecord): Promise<void> {
    await this.putRecord(FAMILY_STORE_NAMES.stories, {
      ...record,
      updatedAt: new Date().toISOString(),
    });
  }

  public async getFamilyStory(contentId: string): Promise<FamilyStoryRecord | null> {
    return this.getRecord<FamilyStoryRecord>(FAMILY_STORE_NAMES.stories, contentId);
  }

  public async listFamilyStories(): Promise<FamilyStoryRecord[]> {
    const list = await this.getAllRecords<FamilyStoryRecord>(FAMILY_STORE_NAMES.stories);
    return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  // ---- Growth Topics ----
  public async saveFamilyGrowthTopic(record: FamilyGrowthTopicRecord): Promise<void> {
    await this.putRecord(FAMILY_STORE_NAMES.growthTopics, {
      ...record,
      updatedAt: new Date().toISOString(),
    });
  }

  public async getFamilyGrowthTopic(contentId: string): Promise<FamilyGrowthTopicRecord | null> {
    return this.getRecord<FamilyGrowthTopicRecord>(FAMILY_STORE_NAMES.growthTopics, contentId);
  }

  public async listFamilyGrowthTopics(): Promise<FamilyGrowthTopicRecord[]> {
    const list = await this.getAllRecords<FamilyGrowthTopicRecord>(FAMILY_STORE_NAMES.growthTopics);
    return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  // ---- Illustrations ----
  public async saveIllustrationAsset(params: {
    assetId: string;
    contentId: string;
    sceneId?: string;
    stepType?: FamilyIllustrationRecord['stepType'];
    blob: Blob;
    mimeType?: string;
    width?: number;
    height?: number;
    aspectRatio?: string;
    promptUsed?: string;
    source: FamilyIllustrationRecord['source'];
    fileName?: string;
  }): Promise<FamilyIllustrationRecord> {
    const bytes = await readBlobBytes(params.blob);
    const check = validateImageBinaryBytes(bytes, params.mimeType || params.blob.type);
    if (!check.ok) {
      throw new Error(check.reason);
    }

    const quota = await checkStorageQuotaBeforeSave(bytes.byteLength);
    if (!quota.ok) {
      throw new Error(quota.warningMessage || 'Không đủ dung lượng trình duyệt để lưu tranh minh họa.');
    }

    const sha256 = await computeBytesSha256(bytes);
    const normalizedBlob = new Blob([bytes.slice().buffer], { type: check.detectedMime });
    const record: FamilyIllustrationRecord = {
      assetId: params.assetId,
      contentId: params.contentId,
      sceneId: params.sceneId,
      stepType: params.stepType,
      mimeType: check.detectedMime,
      bytes: bytes.byteLength,
      width: params.width,
      height: params.height,
      aspectRatio: params.aspectRatio || '16:9',
      sha256,
      promptUsed: params.promptUsed,
      source: params.source,
      fileName: params.fileName,
      createdAt: new Date().toISOString(),
      blob: normalizedBlob,
    };

    await this.putRecord(FAMILY_STORE_NAMES.illustrations, record);
    const existingUrl = this.ramIllustrationUrls.get(params.assetId);
    if (existingUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
      URL.revokeObjectURL(existingUrl);
      this.ramIllustrationUrls.delete(params.assetId);
    }
    return record;
  }

  public async getIllustrationAsset(assetId: string): Promise<FamilyIllustrationRecord | null> {
    return this.getRecord<FamilyIllustrationRecord>(FAMILY_STORE_NAMES.illustrations, assetId);
  }

  public async listIllustrationsForContent(contentId: string): Promise<FamilyIllustrationRecord[]> {
    const all = await this.getAllRecords<FamilyIllustrationRecord>(FAMILY_STORE_NAMES.illustrations);
    return all.filter((item) => item.contentId === contentId);
  }

  public async getIllustrationObjectUrl(assetId: string): Promise<string | null> {
    const cached = this.ramIllustrationUrls.get(assetId);
    if (cached) return cached;
    const rec = await this.getIllustrationAsset(assetId);
    if (!rec?.blob) return null;
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return null;
    }
    const url = URL.createObjectURL(rec.blob);
    this.ramIllustrationUrls.set(assetId, url);
    return url;
  }

  // ---- Audio Assets ----
  public async saveAudioAsset(params: {
    assetId: string;
    contentId: string;
    sceneId?: string;
    role: FamilyAudioAssetRecord['role'];
    choiceIndex?: number;
    blob: Blob;
    mimeType?: string;
    source: FamilyAudioAssetRecord['source'];
    reviewStatus?: FamilyAudioAssetRecord['reviewStatus'];
    fileName?: string;
  }): Promise<FamilyAudioAssetRecord> {
    const decoded = await decodeAudioDurationAndValidate(params.blob, params.mimeType || params.blob.type);
    if (!decoded.ok) {
      throw new Error(decoded.reason);
    }

    const quota = await checkStorageQuotaBeforeSave(decoded.bytes.byteLength);
    if (!quota.ok) {
      throw new Error(quota.warningMessage || 'Không đủ dung lượng trình duyệt để lưu âm thanh.');
    }

    const sha256 = await computeBytesSha256(decoded.bytes);
    const normalizedBlob = new Blob([decoded.bytes.slice().buffer], { type: decoded.detectedMime });
    const record: FamilyAudioAssetRecord = {
      assetId: params.assetId,
      contentId: params.contentId,
      sceneId: params.sceneId,
      role: params.role,
      choiceIndex: params.choiceIndex,
      voiceId: OFFICIAL_BUDDY_VOICE_ID,
      voiceVersion: BUDDY_VOICE_VERSION,
      mimeType: decoded.detectedMime,
      bytes: decoded.bytes.byteLength,
      durationSec: decoded.durationSec,
      sampleRate: decoded.sampleRate,
      sha256,
      source: params.source,
      reviewStatus: params.reviewStatus || 'pending_human_accent_review',
      fileName: params.fileName,
      createdAt: new Date().toISOString(),
      blob: normalizedBlob,
    };

    await this.putRecord(FAMILY_STORE_NAMES.audioAssets, record);
    return record;
  }

  public async getAudioAsset(assetId: string): Promise<FamilyAudioAssetRecord | null> {
    return this.getRecord<FamilyAudioAssetRecord>(FAMILY_STORE_NAMES.audioAssets, assetId);
  }

  public async listAudioAssetsForContent(contentId: string): Promise<FamilyAudioAssetRecord[]> {
    const all = await this.getAllRecords<FamilyAudioAssetRecord>(FAMILY_STORE_NAMES.audioAssets);
    return all.filter((item) => item.contentId === contentId);
  }

  // ---- Scene Timelines ----
  public async saveSceneTimeline(record: FamilySceneTimelineRecord): Promise<void> {
    await this.putRecord(FAMILY_STORE_NAMES.sceneTimelines, record);
  }

  public async getSceneTimeline(contentId: string): Promise<FamilySceneTimelineRecord | null> {
    return this.getRecord<FamilySceneTimelineRecord>(FAMILY_STORE_NAMES.sceneTimelines, contentId);
  }

  // ---- Generation Jobs ----
  public async saveGenerationJob(job: FamilyGenerationJob): Promise<void> {
    await this.putRecord(FAMILY_STORE_NAMES.generationJobs, {
      ...job,
      updatedAt: new Date().toISOString(),
    });
  }

  public async listGenerationJobs(): Promise<FamilyGenerationJob[]> {
    const all = await this.getAllRecords<FamilyGenerationJob>(FAMILY_STORE_NAMES.generationJobs);
    return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  // ---- Parent Approvals ----
  public async saveParentApproval(approval: FamilyParentApprovalRecord): Promise<void> {
    await this.putRecord(FAMILY_STORE_NAMES.parentApprovals, approval);
  }

  public async listParentApprovals(): Promise<FamilyParentApprovalRecord[]> {
    const all = await this.getAllRecords<FamilyParentApprovalRecord>(FAMILY_STORE_NAMES.parentApprovals);
    return all.sort((a, b) => b.approvedAt.localeCompare(a.approvedAt));
  }

  // ---- Runtime Playback Bridge (Zero Gemini calls in child runtime!) ----
  public async loadFamilyStoryAudioForRuntime(storyId: string): Promise<LoadedAudioAsset | null> {
    try {
      const stories = await this.listFamilyStories();
      const match = stories.find(
        (s) => s.contentId === storyId || s.publishedStoryId === storyId
      );
      const audioAssetId = match?.fullAudioAssetId || match?.audioAssets?.full_episode;

      let audioRec: FamilyAudioAssetRecord | null = null;
      if (audioAssetId) {
        audioRec = await this.getAudioAsset(audioAssetId);
      } else {
        // Direct lookup by storyId if imported via importStoryAudio on an existing parent story
        audioRec = await this.getAudioAsset(`family-audio-story-${storyId}`);
      }

      if (!audioRec?.blob) return null;

      const timelineRec = match ? await this.getSceneTimeline(match.contentId) : null;
      const cues = timelineRec?.cues || match?.sceneTimeline || [];

      const entry: AudioManifestEntry = {
        id: audioRec.assetId,
        kind: 'podcast_episode',
        voiceId: 'Leda',
        voiceVersion: audioRec.voiceVersion || BUDDY_VOICE_VERSION,
        context: 'story',
        contentHash: audioRec.sha256,
        textNormalized: match?.title || storyId,
        url: buildFamilyAssetUri(audioRec.assetId),
        mimeType: audioRec.mimeType,
        bytes: audioRec.bytes,
        durationSec: audioRec.durationSec,
        sampleRate: audioRec.sampleRate || 24000,
        storyId,
        sceneTimeline: cues,
        status: 'ready',
        reviewStatus: audioRec.reviewStatus,
        source: 'imported_approved_leda',
        verifiedAt: audioRec.createdAt,
      };

      return {
        entry,
        blob: audioRec.blob,
        sourceTier: 'indexeddb',
        matchedMode: 'exact',
      };
    } catch {
      return null;
    }
  }

  public async loadFamilyUtteranceAudioForRuntime(
    explicitAssetId?: string
  ): Promise<LoadedAudioAsset | null> {
    if (!explicitAssetId) return null;
    try {
      const audioRec = await this.getAudioAsset(explicitAssetId);
      if (!audioRec?.blob) return null;

      const entry: AudioManifestEntry = {
        id: audioRec.assetId,
        kind: 'utterance',
        voiceId: 'Leda',
        voiceVersion: audioRec.voiceVersion || BUDDY_VOICE_VERSION,
        context: 'explore',
        contentHash: audioRec.sha256,
        textNormalized: audioRec.assetId,
        url: buildFamilyAssetUri(audioRec.assetId),
        mimeType: audioRec.mimeType,
        bytes: audioRec.bytes,
        durationSec: audioRec.durationSec,
        sampleRate: audioRec.sampleRate || 24000,
        status: 'ready',
        reviewStatus: audioRec.reviewStatus,
        source: 'imported_approved_leda',
        verifiedAt: audioRec.createdAt,
      };

      return {
        entry,
        blob: audioRec.blob,
        sourceTier: 'indexeddb',
        matchedMode: 'exact',
      };
    } catch {
      return null;
    }
  }

  // ---- Delete Family Content & Associated Binary Blobs ----
  public async deleteFamilyContent(contentId: string, kind: 'story' | 'growth_topic'): Promise<void> {
    if (kind === 'story') {
      await this.deleteRecord(FAMILY_STORE_NAMES.stories, contentId);
    } else {
      await this.deleteRecord(FAMILY_STORE_NAMES.growthTopics, contentId);
    }
    await this.deleteRecord(FAMILY_STORE_NAMES.sceneTimelines, contentId);

    const imgs = await this.listIllustrationsForContent(contentId);
    for (const img of imgs) {
      await this.deleteRecord(FAMILY_STORE_NAMES.illustrations, img.assetId);
      const url = this.ramIllustrationUrls.get(img.assetId);
      if (url && typeof URL !== 'undefined' && URL.revokeObjectURL) {
        URL.revokeObjectURL(url);
      }
      this.ramIllustrationUrls.delete(img.assetId);
    }

    const audios = await this.listAudioAssetsForContent(contentId);
    for (const aud of audios) {
      await this.deleteRecord(FAMILY_STORE_NAMES.audioAssets, aud.assetId);
    }
  }

  // ---- Integrity Checksum Audit ----
  public async verifyAllChecksums(): Promise<FamilyBackupChecksumReport> {
    const imgs = await this.getAllRecords<FamilyIllustrationRecord>(FAMILY_STORE_NAMES.illustrations);
    const audios = await this.getAllRecords<FamilyAudioAssetRecord>(FAMILY_STORE_NAMES.audioAssets);
    const corrupted: FamilyBackupChecksumReport['corruptedAssets'] = [];

    for (const img of imgs) {
      const actual = await computeBlobSha256(img.blob);
      if (actual !== img.sha256) {
        corrupted.push({
          assetId: img.assetId,
          kind: 'illustration',
          reason: `Checksum mismatch (expected=${img.sha256.slice(0, 12)}, actual=${actual.slice(0, 12)})`,
        });
      }
    }

    for (const aud of audios) {
      const actual = await computeBlobSha256(aud.blob);
      if (actual !== aud.sha256) {
        corrupted.push({
          assetId: aud.assetId,
          kind: 'audio',
          reason: `Checksum mismatch (expected=${aud.sha256.slice(0, 12)}, actual=${actual.slice(0, 12)})`,
        });
      }
    }

    return {
      ok: corrupted.length === 0,
      checkedIllustrations: imgs.length,
      checkedAudioAssets: audios.length,
      corruptedAssets: corrupted,
      verifiedAt: new Date().toISOString(),
    };
  }

  // ---- Portable Family Content Export / Import (Backup & Restore) ----
  public async exportFamilyBundle(familyProfileId: string): Promise<FamilyContentExportBundle> {
    const [stories, growthTopics, timelines, approvals, imgs, audios] = await Promise.all([
      this.listFamilyStories(),
      this.listFamilyGrowthTopics(),
      this.getAllRecords<FamilySceneTimelineRecord>(FAMILY_STORE_NAMES.sceneTimelines),
      this.listParentApprovals(),
      this.getAllRecords<FamilyIllustrationRecord>(FAMILY_STORE_NAMES.illustrations),
      this.getAllRecords<FamilyAudioAssetRecord>(FAMILY_STORE_NAMES.audioAssets),
    ]);

    const binaryAssets: SerializedBinaryAsset[] = [];
    for (const img of imgs) {
      const bytes = await readBlobBytes(img.blob);
      const { blob: _omit, ...metadata } = img;
      binaryAssets.push({
        assetId: img.assetId,
        contentId: img.contentId,
        kind: 'illustration',
        metadata,
        sha256: img.sha256,
        base64Data: uint8ToBase64(bytes),
      });
    }

    for (const aud of audios) {
      const bytes = await readBlobBytes(aud.blob);
      const { blob: _omit, ...metadata } = aud;
      binaryAssets.push({
        assetId: aud.assetId,
        contentId: aud.contentId,
        kind: 'audio',
        metadata,
        sha256: aud.sha256,
        base64Data: uint8ToBase64(bytes),
      });
    }

    return {
      bundleFormat: 'buddy-family-content-v1',
      exportedAt: new Date().toISOString(),
      familyProfileId,
      syncNotice:
        'Gói sao lưu cục bộ của gia đình (IndexedDB). Chưa có đồng bộ đám mây đa thiết bị; ba mẹ hãy lưu tệp này an toàn và nhập lại khi cần khôi phục.',
      stories,
      growthTopics,
      timelines,
      approvals,
      binaryAssets,
    };
  }

  public async importFamilyBundle(bundle: FamilyContentExportBundle): Promise<{
    ok: boolean;
    importedStories: number;
    importedTopics: number;
    importedIllustrations: number;
    importedAudioAssets: number;
    checksumErrors: string[];
  }> {
    if (!bundle || bundle.bundleFormat !== 'buddy-family-content-v1') {
      throw new Error('Định dạng gói sao lưu không hợp lệ (cần buddy-family-content-v1).');
    }

    const checksumErrors: string[] = [];
    let importedIllustrations = 0;
    let importedAudioAssets = 0;

    // 1. Validate & import binary assets first with strict SHA-256 verification
    for (const asset of bundle.binaryAssets || []) {
      const bytes = base64ToUint8(asset.base64Data);
      const actualHash = await computeBytesSha256(bytes);
      if (actualHash !== asset.sha256) {
        checksumErrors.push(
          `${asset.assetId}: sai checksum SHA-256 (kỳ vọng ${asset.sha256.slice(0, 12)}, thực tế ${actualHash.slice(0, 12)})`
        );
        continue;
      }

      const meta = asset.metadata as Record<string, unknown>;
      const mime = String(meta.mimeType || (asset.kind === 'illustration' ? 'image/png' : 'audio/wav'));
      const blob = new Blob([bytes.slice().buffer], { type: mime });

      if (asset.kind === 'illustration') {
        await this.saveIllustrationAsset({
          assetId: asset.assetId,
          contentId: asset.contentId,
          sceneId: meta.sceneId ? String(meta.sceneId) : undefined,
          stepType: meta.stepType as FamilyIllustrationRecord['stepType'],
          blob,
          mimeType: mime,
          width: typeof meta.width === 'number' ? meta.width : undefined,
          height: typeof meta.height === 'number' ? meta.height : undefined,
          aspectRatio: String(meta.aspectRatio || '16:9'),
          promptUsed: meta.promptUsed ? String(meta.promptUsed) : undefined,
          source: 'approved_package_import',
          fileName: meta.fileName ? String(meta.fileName) : undefined,
        });
        importedIllustrations++;
      } else {
        await this.saveAudioAsset({
          assetId: asset.assetId,
          contentId: asset.contentId,
          sceneId: meta.sceneId ? String(meta.sceneId) : undefined,
          role: (meta.role as FamilyAudioAssetRecord['role']) || 'story_full_episode',
          choiceIndex: typeof meta.choiceIndex === 'number' ? meta.choiceIndex : undefined,
          blob,
          mimeType: mime,
          source: 'approved_package_import',
          reviewStatus:
            (meta.reviewStatus as FamilyAudioAssetRecord['reviewStatus']) ||
            'pending_human_accent_review',
          fileName: meta.fileName ? String(meta.fileName) : undefined,
        });
        importedAudioAssets++;
      }
    }

    // 2. Import structured records
    for (const st of bundle.stories || []) {
      await this.saveFamilyStory(st);
    }
    for (const tp of bundle.growthTopics || []) {
      await this.saveFamilyGrowthTopic(tp);
    }
    for (const tl of bundle.timelines || []) {
      await this.saveSceneTimeline(tl);
    }
    for (const ap of bundle.approvals || []) {
      await this.saveParentApproval(ap);
    }

    return {
      ok: checksumErrors.length === 0,
      importedStories: (bundle.stories || []).length,
      importedTopics: (bundle.growthTopics || []).length,
      importedIllustrations,
      importedAudioAssets,
      checksumErrors,
    };
  }

  public async clearAllForTesting(): Promise<void> {
    const db = await this.openDb();
    const storeList = Object.values(FAMILY_STORE_NAMES);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeList, 'readwrite');
      for (const name of storeList) {
        tx.objectStore(name).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to clear family studio IDB'));
    });
    for (const url of this.ramIllustrationUrls.values()) {
      if (typeof URL !== 'undefined' && URL.revokeObjectURL) {
        URL.revokeObjectURL(url);
      }
    }
    this.ramIllustrationUrls.clear();
  }

  public resetConnectionForReloadTesting(): void {
    if (this.dbPromise) {
      void this.dbPromise.then((db) => db.close()).catch(() => {});
    }
    this.dbPromise = null;
    for (const url of this.ramIllustrationUrls.values()) {
      if (typeof URL !== 'undefined' && URL.revokeObjectURL) {
        URL.revokeObjectURL(url);
      }
    }
    this.ramIllustrationUrls.clear();
  }
}

export const familyContentStore = new BuddyFamilyContentStore();
