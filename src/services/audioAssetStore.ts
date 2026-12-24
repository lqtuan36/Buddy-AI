import { StorySceneCue, VoiceContextType } from '../types/domain';
import {
  BUDDY_VOICE_VERSION,
  OFFICIAL_BUDDY_VOICE_ID,
  normalizeLookupKey,
} from './brandVoiceIdentity';

export type AudioAssetKind = 'utterance' | 'podcast_episode' | 'audition';

export type AudioReviewStatus = 'pending_human_accent_review' | 'human_approved';

export type AudioStoreErrorCode =
  | 'missing_manifest'
  | 'missing_audio'
  | 'offline'
  | 'html_404_rejected'
  | 'invalid_audio_bytes'
  | 'network_error'
  | 'quota_exceeded'
  | 'aborted';

export interface AudioManifestEntry {
  id: string;
  kind: AudioAssetKind;
  voiceId: 'Leda';
  voiceVersion: string;
  context: string;
  contentHash: string;
  contentVersion?: string;
  textNormalized: string;
  lookupKeys?: string[];
  url: string;
  mimeType: string;
  bytes: number;
  durationSec: number;
  sampleRate?: number;
  storyId?: string;
  sceneTimeline?: StorySceneCue[];
  status?: 'ready' | 'missing';
  reviewStatus: AudioReviewStatus;
  source: 'offline_gemini_leda_trial' | 'imported_approved_leda';
  verifiedAt: string;
}

export interface AudioManifestDocument {
  schemaVersion: number;
  contentVersion: string;
  voiceId: 'Leda';
  voiceVersion: string;
  generatedAt: string;
  entries: AudioManifestEntry[];
}

export interface LoadedAudioAsset {
  entry: AudioManifestEntry;
  blob: Blob;
  sourceTier: 'ram' | 'indexeddb' | 'hosting';
  matchedMode: 'exact' | 'generic_template';
}

export interface AudioStoreDiagnostics {
  manifestLoaded: boolean;
  manifestEntryCount: number;
  voiceVersion: string;
  ramEntries: number;
  ramHits: number;
  idbHits: number;
  hostingFetches: number;
  ttsApiCalls: 0; // Architectural guarantee: ALWAYS 0 in child runtime (Firebase Spark static only)
  lastQuotaEvictions: number;
  lastErrorCode: AudioStoreErrorCode | null;
}

const IDB_DB_NAME = 'buddy_audio_spark_cache_v1';
const IDB_STORE_NAME = 'audio_blobs';
const IDB_SCHEMA_VERSION = 1;
const MANIFEST_URL = '/audio/audio-manifest.json';
const MAX_RAM_ENTRIES = 28;
const MAX_IDB_EVICTION_BATCH = 8;

interface CachedIdbRecord {
  cacheKey: string; // `${voiceVersion}::${entryId}::${contentHash}`
  assetId: string;
  voiceVersion: string;
  contentHash: string;
  mimeType: string;
  bytes: number;
  lastAccessedAt: number;
  blob: Blob;
}

/**
 * Validates that downloaded bytes are genuinely audio (WAV RIFF, MP3 ID3/frame sync, OGG, or M4A/MP4)
 * and NOT an HTML page returned by Firebase Hosting SPA rewrite (`** -> /index.html`).
 */
export function validateAudioBinaryBytes(
  bytes: Uint8Array,
  contentTypeHeader = ''
): { ok: true; detectedMime: string } | { ok: false; code: AudioStoreErrorCode; detail: string } {
  const ct = String(contentTypeHeader || '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml')) {
    return {
      ok: false,
      code: 'html_404_rejected',
      detail: `Rejected HTML response (${ct}) instead of audio binary (likely SPA 404 rewrite).`,
    };
  }
  if (ct.includes('application/json') || ct.includes('text/plain')) {
    return {
      ok: false,
      code: 'invalid_audio_bytes',
      detail: `Rejected non-audio Content-Type: ${ct}`,
    };
  }

  if (!bytes || bytes.byteLength < 44) {
    return {
      ok: false,
      code: 'invalid_audio_bytes',
      detail: `Audio payload too small (${bytes?.byteLength ?? 0} bytes).`,
    };
  }

  // Detect leading HTML doctype/tag even when content-type header is missing
  const headAscii = String.fromCharCode(
    bytes[0],
    bytes[1],
    bytes[2],
    bytes[3],
    bytes[4],
    bytes[5],
    bytes[6],
    bytes[7],
    bytes[8],
    bytes[9],
    bytes[10],
    bytes[11]
  );
  if (/^\s*<!doctype|^\s*<html/i.test(headAscii)) {
    return {
      ok: false,
      code: 'html_404_rejected',
      detail: 'Rejected HTML document body disguised as audio.',
    };
  }

  // RIFF....WAVE
  if (headAscii.slice(0, 4) === 'RIFF' && headAscii.slice(8, 12) === 'WAVE') {
    return { ok: true, detectedMime: 'audio/wav' };
  }
  // MP3 ID3 tag or MPEG sync word (0xFF 0xE0..0xFF)
  if (
    headAscii.slice(0, 3) === 'ID3' ||
    (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  ) {
    return { ok: true, detectedMime: 'audio/mpeg' };
  }
  // OGG
  if (headAscii.slice(0, 4) === 'OggS') {
    return { ok: true, detectedMime: 'audio/ogg' };
  }
  // M4A / MP4 (....ftyp)
  if (headAscii.slice(4, 8) === 'ftyp') {
    return { ok: true, detectedMime: 'audio/mp4' };
  }

  return {
    ok: false,
    code: 'invalid_audio_bytes',
    detail: `Unrecognized audio file header: ${Array.from(bytes.slice(0, 8))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join(' ')}`,
  };
}

export class AudioAssetError extends Error {
  public readonly code: AudioStoreErrorCode;
  public readonly userMessage: string;

  constructor(code: AudioStoreErrorCode, userMessage: string, technicalDetail?: string) {
    super(technicalDetail || userMessage);
    this.name = 'AudioAssetError';
    this.code = code;
    this.userMessage = userMessage;
  }
}

export class BuddyAudioAssetStore {
  private manifest: AudioManifestDocument | null = null;
  private manifestPromise: Promise<AudioManifestDocument | null> | null = null;
  private manifestEntriesById: Map<string, AudioManifestEntry> = new Map();
  private manifestEntriesByStoryId: Map<string, AudioManifestEntry> = new Map();
  private manifestEntriesByLookupKey: Map<string, AudioManifestEntry> = new Map();

  // Tier 1: RAM cache (keyed by `${voiceVersion}::${entry.id}::${entry.contentHash}`)
  private ramCache: Map<string, { blob: Blob; entry: AudioManifestEntry }> = new Map();

  // Deduplicated in-flight Hosting downloads
  private inFlightLoads: Map<string, Promise<LoadedAudioAsset>> = new Map();

  private dbPromise: Promise<IDBDatabase | null> | null = null;

  private stats = {
    ramHits: 0,
    idbHits: 0,
    hostingFetches: 0,
    lastQuotaEvictions: 0,
    lastErrorCode: null as AudioStoreErrorCode | null,
  };

  private buildCacheKey(
    entry: Pick<AudioManifestEntry, 'voiceId' | 'voiceVersion' | 'id' | 'contentHash' | 'context'>
  ): string {
    return `${entry.voiceId}::${entry.voiceVersion}::${entry.id}::${entry.contentHash}::${entry.context}`;
  }

  private indexManifest(doc: AudioManifestDocument): void {
    this.manifest = doc;
    this.manifestEntriesById.clear();
    this.manifestEntriesByStoryId.clear();
    this.manifestEntriesByLookupKey.clear();

    for (const entry of doc.entries || []) {
      if (entry.voiceId !== OFFICIAL_BUDDY_VOICE_ID) continue;
      if (entry.voiceVersion !== BUDDY_VOICE_VERSION) continue;

      this.manifestEntriesById.set(entry.id, entry);
      if (entry.storyId) {
        this.manifestEntriesByStoryId.set(entry.storyId, entry);
      }

      const primaryKey = normalizeLookupKey(entry.textNormalized);
      if (primaryKey && !this.manifestEntriesByLookupKey.has(primaryKey)) {
        this.manifestEntriesByLookupKey.set(primaryKey, entry);
      }

      if (Array.isArray(entry.lookupKeys)) {
        for (const k of entry.lookupKeys) {
          const nk = normalizeLookupKey(k);
          if (nk && !this.manifestEntriesByLookupKey.has(nk)) {
            this.manifestEntriesByLookupKey.set(nk, entry);
          }
        }
      }
    }
  }

  /**
   * Loads `/audio/audio-manifest.json` from static Hosting with `cache: 'no-cache'`
   * so updated content hashes are discovered without clearing unchanged IndexedDB audio.
   */
  public async ensureManifestLoaded(forceRefresh = false): Promise<AudioManifestDocument | null> {
    if (this.manifest && !forceRefresh) {
      return this.manifest;
    }
    if (this.manifestPromise && !forceRefresh) {
      return this.manifestPromise;
    }

    this.manifestPromise = (async () => {
      try {
        if (typeof fetch !== 'function') return null;
        const manifestUrl = forceRefresh
          ? `${MANIFEST_URL}?v=${Date.now()}`
          : MANIFEST_URL;
        const res = await fetch(manifestUrl, {
          cache: forceRefresh ? 'reload' : 'no-cache',
        });
        if (!res.ok) {
          this.stats.lastErrorCode = 'missing_manifest';
          return null;
        }
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html')) {
          this.stats.lastErrorCode = 'html_404_rejected';
          return null;
        }
        const doc = (await res.json()) as AudioManifestDocument;
        if (!doc || !Array.isArray(doc.entries)) {
          this.stats.lastErrorCode = 'missing_manifest';
          return null;
        }
        this.indexManifest(doc);
        return doc;
      } catch {
        this.stats.lastErrorCode =
          typeof navigator !== 'undefined' && navigator.onLine === false
            ? 'offline'
            : 'missing_manifest';
        return this.manifest;
      } finally {
        this.manifestPromise = null;
      }
    })();

    return this.manifestPromise;
  }

  /**
   * Injects a manifest directly (useful for unit tests and verification harnesses).
   */
  public setManifestForTesting(doc: AudioManifestDocument): void {
    this.indexManifest(doc);
  }

  public clearRamCache(): void {
    this.ramCache.clear();
  }

  public resetCounters(): void {
    this.stats.ramHits = 0;
    this.stats.idbHits = 0;
    this.stats.hostingFetches = 0;
    this.stats.lastQuotaEvictions = 0;
    this.stats.lastErrorCode = null;
  }

  public getDiagnostics(): AudioStoreDiagnostics {
    return {
      manifestLoaded: Boolean(this.manifest),
      manifestEntryCount: this.manifestEntriesById.size,
      voiceVersion: BUDDY_VOICE_VERSION,
      ramEntries: this.ramCache.size,
      ramHits: this.stats.ramHits,
      idbHits: this.stats.idbHits,
      hostingFetches: this.stats.hostingFetches,
      ttsApiCalls: 0,
      lastQuotaEvictions: this.stats.lastQuotaEvictions,
      lastErrorCode: this.stats.lastErrorCode,
    };
  }

  public getAllManifestEntries(): AudioManifestEntry[] {
    return Array.from(this.manifestEntriesById.values());
  }

  public findStoryEpisodeEntry(storyId: string): AudioManifestEntry | null {
    return this.manifestEntriesByStoryId.get(storyId) || null;
  }

  public findEntryById(id: string): AudioManifestEntry | null {
    return this.manifestEntriesById.get(id) || null;
  }

  /**
   * Resolves a spoken utterance against the verified static Leda manifest:
   * 1. Exact match by normalized text (or explicit assetId).
   * 2. Generic template match (per user decision: personalized child-name sentences play
   *    verified generic static Leda audio while displaying full child name on screen).
   * Never invents audio or calls external AI.
   */
  public resolveUtteranceEntry(
    rawText: string,
    context: VoiceContextType | 'podcast' | string = 'chat',
    explicitAssetId?: string
  ): { entry: AudioManifestEntry; matchedMode: 'exact' | 'generic_template' } | null {
    if (explicitAssetId) {
      const byId = this.manifestEntriesById.get(explicitAssetId);
      if (byId) return { entry: byId, matchedMode: 'exact' };
    }

    const exactKey = normalizeLookupKey(rawText);
    const exactMatch = this.manifestEntriesByLookupKey.get(exactKey);
    if (exactMatch) {
      return { entry: exactMatch, matchedMode: 'exact' };
    }

    // Try stripping specific common child name greetings into generic form
    const genericized = rawText
      .replace(/Chào\s+(?:buổi\s+sáng|buổi\s+chiều|buổi\s+tối)\s+[^!,.?]+([!,.?])/gi, (m, p1) => {
        if (/buổi\s+sáng/i.test(m)) return `Chào buổi sáng bạn nhỏ${p1}`;
        if (/buổi\s+chiều/i.test(m)) return `Chào buổi chiều bạn nhỏ${p1}`;
        return `Chào buổi tối bạn nhỏ${p1}`;
      })
      .replace(/Chào\s+[^!,.?]+!/i, 'Chào bạn nhỏ!')
      .replace(/\bMinh Anh\b/gi, 'bạn nhỏ');

    const genericKey = normalizeLookupKey(genericized);
    const genericExact = this.manifestEntriesByLookupKey.get(genericKey);
    if (genericExact) {
      return { entry: genericExact, matchedMode: 'generic_template' };
    }

    // Substring match for multi-sentence utterances containing a known step or greeting
    for (const [key, entry] of this.manifestEntriesByLookupKey.entries()) {
      if (key.length >= 24 && (exactKey.includes(key) || key.includes(exactKey))) {
        return { entry, matchedMode: 'exact' };
      }
    }

    // Context-based verified generic template fallback (strictly pre-built static Leda clips).
    // V2.4 Spec 5.4 strict rule: NEVER substitute a greeting or unrelated step/story clip
    // for specific activity guides, help explanations, virtue steps, or Podcast stories!
    const lower = exactKey;
    const ctx = String(context || 'chat').toLowerCase();

    if (
      ctx === 'guide' ||
      ctx === 'help' ||
      ctx === 'explain' ||
      ctx === 'explore' ||
      ctx === 'story' ||
      ctx === 'podcast'
    ) {
      return null;
    }

    const candidateTemplateIds: string[] = [];
    if (ctx === 'goodnight' || /chúc.*ngủ ngon|ngủ thật ngoan|giấc mơ đẹp/.test(lower)) {
      candidateTemplateIds.push('utt-goodnight-calm', 'audition-goodnight');
    } else if (ctx === 'greeting' || ctx === 'greeting_morning') {
      if (/buổi sáng|nắng ấm|ngày mới/.test(lower)) {
        candidateTemplateIds.push('utt-greeting-morning', 'audition-greeting');
      } else if (/buổi chiều|đi học về/.test(lower)) {
        candidateTemplateIds.push('utt-greeting-afternoon', 'utt-greeting-morning');
      } else if (/buổi tối|giờ đi ngủ/.test(lower)) {
        candidateTemplateIds.push('utt-greeting-evening', 'utt-greeting-morning');
      } else {
        candidateTemplateIds.push('utt-greeting-morning', 'audition-greeting');
      }
    } else if (ctx === 'celebration' || ctx === 'praise') {
      candidateTemplateIds.push('utt-praise-generic', 'audition-celebration');
    } else if (ctx === 'empathy') {
      candidateTemplateIds.push('utt-empathy-generic', 'utt-chat-generic');
    } else if (ctx === 'reminder') {
      candidateTemplateIds.push('utt-reminder-generic');
    } else {
      candidateTemplateIds.push('utt-chat-generic');
    }

    for (const tid of candidateTemplateIds) {
      const entry = this.manifestEntriesById.get(tid);
      if (entry) {
        return { entry, matchedMode: 'generic_template' };
      }
    }

    return null;
  }

  private async openDb(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') return null;
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(IDB_DB_NAME, IDB_SCHEMA_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
            const store = db.createObjectStore(IDB_STORE_NAME, { keyPath: 'cacheKey' });
            store.createIndex('by_assetId', 'assetId', { unique: false });
            store.createIndex('by_voiceVersion', 'voiceVersion', { unique: false });
            store.createIndex('by_lastAccessedAt', 'lastAccessedAt', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    return this.dbPromise;
  }

  private async readFromIdb(cacheKey: string): Promise<Blob | null> {
    const db = await this.openDb();
    if (!db) return null;

    return new Promise<Blob | null>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = tx.objectStore(IDB_STORE_NAME);
        const getReq = store.get(cacheKey);
        getReq.onsuccess = () => {
          const rec = getReq.result as CachedIdbRecord | undefined;
          if (!rec || rec.voiceVersion !== BUDDY_VOICE_VERSION || !rec.blob) {
            resolve(null);
            return;
          }
          // Touch LRU timestamp
          try {
            rec.lastAccessedAt = Date.now();
            store.put(rec);
          } catch {
            // Non-critical touch failure
          }
          resolve(rec.blob);
        };
        getReq.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  private async evictOldestIdbEntries(db: IDBDatabase, count: number): Promise<number> {
    return new Promise<number>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = tx.objectStore(IDB_STORE_NAME);
        const idx = store.index('by_lastAccessedAt');
        let deleted = 0;
        const cursorReq = idx.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor && deleted < count) {
            cursor.delete();
            deleted++;
            cursor.continue();
          } else {
            resolve(deleted);
          }
        };
        cursorReq.onerror = () => resolve(deleted);
      } catch {
        resolve(0);
      }
    });
  }

  /**
   * Prunes older contentHash versions of the same assetId while leaving all other cached audio intact.
   */
  private async pruneStaleAssetVersions(
    db: IDBDatabase,
    assetId: string,
    keepCacheKey: string
  ): Promise<void> {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = tx.objectStore(IDB_STORE_NAME);
        const idx = store.index('by_assetId');
        const req = idx.openCursor(IDBKeyRange.only(assetId));
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) {
            resolve();
            return;
          }
          const rec = cursor.value as CachedIdbRecord;
          if (rec.cacheKey !== keepCacheKey) {
            cursor.delete();
          }
          cursor.continue();
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  private async writeToIdb(entry: AudioManifestEntry, blob: Blob): Promise<void> {
    const db = await this.openDb();
    if (!db) return;

    const cacheKey = this.buildCacheKey(entry);
    const record: CachedIdbRecord = {
      cacheKey,
      assetId: entry.id,
      voiceVersion: entry.voiceVersion,
      contentHash: entry.contentHash,
      mimeType: blob.type || entry.mimeType || 'audio/wav',
      bytes: blob.size,
      lastAccessedAt: Date.now(),
      blob,
    };

    const attemptPut = () =>
      new Promise<void>((resolve, reject) => {
        try {
          const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
          const store = tx.objectStore(IDB_STORE_NAME);
          const req = store.put(record);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error || new Error('IDB_PUT_ERROR'));
          tx.onerror = () => reject(tx.error || new Error('IDB_TX_ERROR'));
        } catch (err) {
          reject(err);
        }
      });

    try {
      await attemptPut();
      await this.pruneStaleAssetVersions(db, entry.id, cacheKey);
    } catch (err) {
      const name = err instanceof Error ? err.name : String(err);
      if (/QuotaExceeded/i.test(name) || /QuotaExceeded/i.test(String(err))) {
        const evicted = await this.evictOldestIdbEntries(db, MAX_IDB_EVICTION_BATCH);
        this.stats.lastQuotaEvictions = evicted;
        this.stats.lastErrorCode = 'quota_exceeded';
        if (evicted > 0) {
          try {
            await attemptPut();
          } catch {
            // Gracefully fall back to RAM-only cache when storage quota remains full
          }
        }
      }
    }
  }

  private putInRam(cacheKey: string, entry: AudioManifestEntry, blob: Blob): void {
    if (this.ramCache.size >= MAX_RAM_ENTRIES && !this.ramCache.has(cacheKey)) {
      const oldestKey = this.ramCache.keys().next().value;
      if (oldestKey) this.ramCache.delete(oldestKey);
    }
    this.ramCache.set(cacheKey, { blob, entry });
  }

  /**
   * 3-Tier Lookup: RAM -> IndexedDB -> Firebase Hosting static file.
   * Deduplicates concurrent loads and rejects HTML/corrupt responses strictly.
   */
  public async loadEntryAudio(
    entry: AudioManifestEntry,
    options?: { signal?: AbortSignal; matchedMode?: 'exact' | 'generic_template' }
  ): Promise<LoadedAudioAsset> {
    const matchedMode = options?.matchedMode || 'exact';
    if (entry.voiceId !== OFFICIAL_BUDDY_VOICE_ID || entry.voiceVersion !== BUDDY_VOICE_VERSION) {
      throw new AudioAssetError(
        'missing_audio',
        'Giọng đọc của đoạn này chưa khớp giọng chuẩn Buddy (Leda).',
        `Voice version mismatch: expected ${BUDDY_VOICE_VERSION}, got ${entry.voiceVersion}`
      );
    }

    const cacheKey = this.buildCacheKey(entry);

    // Tier 1: RAM
    const ramHit = this.ramCache.get(cacheKey);
    if (ramHit) {
      this.stats.ramHits++;
      return {
        entry,
        blob: ramHit.blob,
        sourceTier: 'ram',
        matchedMode,
      };
    }

    // Deduplicate concurrent fetches for the exact same audio asset (critical for 20-session load).
    // Never bind a single caller's AbortSignal to the shared cache-populating download so an
    // aborted first call (e.g., rapid re-render or retry click) never poisons the second caller.
    let loadPromise = this.inFlightLoads.get(cacheKey);
    if (!loadPromise) {
      loadPromise = (async (): Promise<LoadedAudioAsset> => {
        // Tier 2: IndexedDB
        const idbBlob = await this.readFromIdb(cacheKey);
        if (idbBlob) {
          this.stats.idbHits++;
          this.putInRam(cacheKey, entry, idbBlob);
          return {
            entry,
            blob: idbBlob,
            sourceTier: 'indexeddb',
            matchedMode,
          };
        }

        // Tier 3: Static Firebase Hosting file
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          this.stats.lastErrorCode = 'offline';
          throw new AudioAssetError(
            'offline',
            'Thiết bị đang ngoại tuyến và đoạn âm thanh này chưa được lưu sẵn trên máy. Khi có mạng lại, Buddy sẽ tải và lưu sẵn nhé!'
          );
        }

        const fetchAndValidate = async (
          cacheMode: RequestCache
        ): Promise<{ bytes: Uint8Array; detectedMime: string }> => {
          this.stats.hostingFetches++;
          let res: Response;
          try {
            res = await fetch(entry.url, { cache: cacheMode });
          } catch (err) {
            const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
            this.stats.lastErrorCode = isOffline ? 'offline' : 'network_error';
            throw new AudioAssetError(
              isOffline ? 'offline' : 'network_error',
              isOffline
                ? 'Thiết bị đang ngoại tuyến nên chưa tải được tệp âm thanh này.'
                : 'Chưa tải được tệp âm thanh từ máy chủ tĩnh. Bạn thử bấm nghe lại nhé!',
              err instanceof Error ? err.message : String(err)
            );
          }

          if (!res.ok) {
            this.stats.lastErrorCode = 'missing_audio';
            throw new AudioAssetError(
              'missing_audio',
              'Tệp âm thanh Leda cho nội dung này chưa có sẵn trên máy chủ tĩnh.',
              `HTTP ${res.status} for ${entry.url}`
            );
          }

          const contentType = res.headers.get('content-type') || '';
          const arrayBuf = await res.arrayBuffer();
          const bytes = new Uint8Array(arrayBuf);
          const validation = validateAudioBinaryBytes(bytes, contentType);
          if (!validation.ok) {
            this.stats.lastErrorCode = validation.code;
            throw new AudioAssetError(
              validation.code,
              validation.code === 'html_404_rejected'
                ? 'Tệp âm thanh Leda cho nội dung này chưa được xuất bản (máy chủ trả về trang HTML thay vì âm thanh).'
                : 'Tệp âm thanh tải về không hợp lệ nên Buddy không phát.',
              validation.detail
            );
          }

          return { bytes, detectedMime: validation.detectedMime };
        };

        let fetched: { bytes: Uint8Array; detectedMime: string };
        try {
          fetched = await fetchAndValidate('default');
        } catch (firstErr) {
          // If browser HTTP cache served a stale 404/HTML rewrite from before deployment, retry once bypassing cache
          if (
            firstErr instanceof AudioAssetError &&
            (firstErr.code === 'html_404_rejected' || firstErr.code === 'missing_audio')
          ) {
            fetched = await fetchAndValidate('reload');
          } else {
            throw firstErr;
          }
        }

        const blob = new Blob([fetched.bytes.buffer as ArrayBuffer], {
          type: entry.mimeType || fetched.detectedMime,
        });

        this.putInRam(cacheKey, entry, blob);
        await this.writeToIdb(entry, blob);

        return {
          entry,
          blob,
          sourceTier: 'hosting',
          matchedMode,
        };
      })();

      this.inFlightLoads.set(cacheKey, loadPromise);
      void loadPromise
        .finally(() => {
          if (this.inFlightLoads.get(cacheKey) === loadPromise) {
            this.inFlightLoads.delete(cacheKey);
          }
        })
        .catch(() => undefined);
    }

    const signal = options?.signal;
    if (!signal) {
      return loadPromise;
    }
    if (signal.aborted) {
      throw new AudioAssetError('aborted', 'Đã hủy tải âm thanh.', 'AbortError');
    }

    return new Promise<LoadedAudioAsset>((resolve, reject) => {
      const onAbort = () => {
        reject(new AudioAssetError('aborted', 'Đã hủy tải âm thanh.', 'AbortError'));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      loadPromise!.then(
        (asset) => {
          signal.removeEventListener('abort', onAbort);
          if (signal.aborted) {
            reject(new AudioAssetError('aborted', 'Đã hủy tải âm thanh.', 'AbortError'));
            return;
          }
          resolve(asset);
        },
        (err) => {
          signal.removeEventListener('abort', onAbort);
          reject(err);
        }
      );
    });
  }

  public async loadStoryEpisodeAudio(
    storyId: string,
    signal?: AbortSignal
  ): Promise<LoadedAudioAsset> {
    if (signal?.aborted) {
      throw new AudioAssetError('aborted', 'Đã hủy tải âm thanh.', 'AbortError');
    }

    // Check dedicated Family Content IndexedDB store first (zero network / zero AI calls)
    try {
      const { familyContentStore } = await import('./familyContentStore');
      const familyAsset = await familyContentStore.loadFamilyStoryAudioForRuntime(storyId);
      if (familyAsset) {
        this.stats.idbHits++;
        return familyAsset;
      }
    } catch {
      // Fall through to built-in static manifest
    }

    await this.ensureManifestLoaded();
    let entry = this.findStoryEpisodeEntry(storyId);
    if (!entry) {
      // Revalidate manifest once in case a newly deployed manifest added this story
      await this.ensureManifestLoaded(true);
      entry = this.findStoryEpisodeEntry(storyId);
    }
    if (!entry) {
      this.stats.lastErrorCode = 'missing_audio';
      throw new AudioAssetError(
        'missing_audio',
        'Tập truyện này chưa có tệp âm thanh Leda đã sẵn sàng. Ba mẹ có thể nhập tệp âm thanh Leda thực tế trong Buddy Studio.'
      );
    }
    return this.loadEntryAudio(entry, { signal, matchedMode: 'exact' });
  }

  public async loadUtteranceAudio(
    rawText: string,
    context: VoiceContextType | 'podcast' | string = 'chat',
    options?: { signal?: AbortSignal; explicitAssetId?: string }
  ): Promise<LoadedAudioAsset> {
    if (options?.signal?.aborted) {
      throw new AudioAssetError('aborted', 'Đã hủy tải âm thanh.', 'AbortError');
    }

    // Check dedicated Family Content IndexedDB store first when explicitAssetId is provided
    if (options?.explicitAssetId) {
      try {
        const { familyContentStore } = await import('./familyContentStore');
        const familyUtterance = await familyContentStore.loadFamilyUtteranceAudioForRuntime(
          options.explicitAssetId
        );
        if (familyUtterance) {
          this.stats.idbHits++;
          return familyUtterance;
        }
      } catch {
        // Fall through to built-in static manifest
      }
    }

    await this.ensureManifestLoaded();
    let resolved = this.resolveUtteranceEntry(rawText, context, options?.explicitAssetId);
    if (!resolved) {
      // Revalidate manifest once with cache reload so freshly deployed clips (e.g., after GitHub/Hosting publish)
      // are picked up immediately without requiring a manual browser cache clear.
      await this.ensureManifestLoaded(true);
      resolved = this.resolveUtteranceEntry(rawText, context, options?.explicitAssetId);
    }
    if (!resolved) {
      this.stats.lastErrorCode = 'missing_audio';
      throw new AudioAssetError(
        'missing_audio',
        'Lời thoại này chưa có tệp âm thanh Leda sẵn sàng. Bạn đọc chữ trên màn hình cùng Buddy nhé!'
      );
    }
    return this.loadEntryAudio(resolved.entry, {
      signal: options?.signal,
      matchedMode: resolved.matchedMode,
    });
  }

  /**
   * Lists cached keys currently stored in IndexedDB (for automated cache & isolation verification).
   */
  public async listIdbCacheKeys(): Promise<string[]> {
    const db = await this.openDb();
    if (!db) return [];
    return new Promise<string[]>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readonly');
        const store = tx.objectStore(IDB_STORE_NAME);
        const req = store.getAllKeys();
        req.onsuccess = () => resolve((req.result || []).map(String));
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  public async clearAllIdbCacheForTesting(): Promise<void> {
    const db = await this.openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = tx.objectStore(IDB_STORE_NAME);
        const req = store.clear();
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  public async seedRawIdbRecordForTesting(record: CachedIdbRecord): Promise<void> {
    const db = await this.openDb();
    if (!db) return;
    await new Promise<void>((resolve, reject) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = tx.objectStore(IDB_STORE_NAME);
        const req = store.put(record);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      } catch (err) {
        reject(err);
      }
    });
  }
}

export const audioAssetStore = new BuddyAudioAssetStore();
