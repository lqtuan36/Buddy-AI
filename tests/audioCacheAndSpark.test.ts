import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createInitialSeedData } from '../src/data/seedData';
import {
  BuddyAudioAssetStore,
  AudioAssetError,
  validateAudioBinaryBytes,
  type AudioManifestDocument,
} from '../src/services/audioAssetStore';
import { BUDDY_VOICE_VERSION, OFFICIAL_BUDDY_VOICE_ID } from '../src/services/brandVoiceIdentity';
import { buildWavBytesFromPcm, isRiffWavBytes } from '../src/services/firebaseAiTtsService';
import { MISSING_PODCAST_STORY_ARTWORK } from '../src/components/BuddyIllustrations';

function makeValidToneWavBytes(durationSec = 0.5): Uint8Array {
  const sampleRate = 24000;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const pcm = new Uint8Array(totalSamples * 2);
  const view = new DataView(pcm.buffer);
  for (let i = 0; i < totalSamples; i++) {
    const val = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 12000);
    view.setInt16(i * 2, val, true);
  }
  return buildWavBytesFromPcm(pcm, sampleRate, 1, 16);
}

function makeTestManifest(hashA = 'aaaa111122223333', hashB = 'bbbb444455556666'): AudioManifestDocument {
  return {
    schemaVersion: 1,
    contentVersion: '2026-04-v1',
    voiceId: 'Leda',
    voiceVersion: BUDDY_VOICE_VERSION,
    generatedAt: new Date().toISOString(),
    entries: [
      {
        id: 'utt-greeting-morning',
        kind: 'utterance',
        voiceId: 'Leda',
        voiceVersion: BUDDY_VOICE_VERSION,
        context: 'greeting_morning',
        contentHash: hashA,
        textNormalized: 'Chào buổi sáng bạn nhỏ! Mình là Bắt-đi đây.',
        url: `/audio/clips/utt-greeting-morning.${hashA.slice(0, 12)}.wav`,
        mimeType: 'audio/wav',
        bytes: 24044,
        durationSec: 0.5,
        sampleRate: 24000,
        reviewStatus: 'pending_human_accent_review',
        source: 'offline_gemini_leda_trial',
        verifiedAt: new Date().toISOString(),
      },
      {
        id: 'podcast-tich-chu',
        kind: 'podcast_episode',
        voiceId: 'Leda',
        voiceVersion: BUDDY_VOICE_VERSION,
        context: 'story',
        contentHash: hashB,
        textNormalized: 'Cậu bé Tích Chu',
        storyId: 'podcast-tich-chu',
        url: `/audio/podcasts/podcast-tich-chu.${hashB.slice(0, 12)}.wav`,
        mimeType: 'audio/wav',
        bytes: 24044,
        durationSec: 0.5,
        sampleRate: 24000,
        sceneTimeline: [
          {
            sceneIndex: 0,
            paragraphIndex: 0,
            startTimeSec: 0,
            endTimeSec: 0.5,
            imageUrl: '',
            caption: 'Cảnh 1',
            mood: 'warm',
          },
        ],
        reviewStatus: 'pending_human_accent_review',
        source: 'offline_gemini_leda_trial',
        verifiedAt: new Date().toISOString(),
      },
    ],
  };
}

describe('Buddy V2.0 Restored Data Integrity & Static Assets', () => {
  it('preserves exact seed counts: 5 tasks / 17 steps, 5 routines, 8 growth topics / 32 experiences, 7 stories / 14 questions', () => {
    const seed = createInitialSeedData();
    expect(seed.tasks).toHaveLength(5);
    expect(seed.tasks.reduce((sum, t) => sum + t.steps.length, 0)).toBe(17);
    expect(seed.routines).toHaveLength(5);
    expect(seed.growthTopics).toHaveLength(8);
    expect(seed.growthTopics.reduce((sum, t) => sum + t.experiences.length, 0)).toBe(32);
    expect(seed.stories).toHaveLength(7);

    let questionCount = 0;
    for (const st of seed.stories) {
      if (st.reflectionQuestion?.trim()) questionCount++;
      if (st.familyQuestion?.trim()) questionCount++;
    }
    expect(questionCount).toBe(14);
    expect(MISSING_PODCAST_STORY_ARTWORK).toHaveLength(6);
  });

  it('has original mascot PNG, 39 storybook images, zero .txt files in public/, and verified real Leda audio manifest', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    const mascotPath = path.join(publicDir, 'assets', 'aistudio', 'image_5e8ff415.png');
    expect(fs.existsSync(mascotPath)).toBe(true);
    const mascotHead = fs.readFileSync(mascotPath).subarray(0, 4);
    expect(Array.from(mascotHead)).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const imagesDir = path.join(publicDir, 'src', 'assets', 'images');
    const imageFiles = fs.readdirSync(imagesDir).filter((f) => /\.(png|jpg|jpeg|webp)$/i.test(f));
    expect(imageFiles.length).toBeGreaterThanOrEqual(39);

    // Ensure zero .txt files exist anywhere under public/
    const walkTxt = (dir: string): string[] => {
      const out: string[] = [];
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...walkTxt(full));
        else if (e.name.toLowerCase().endsWith('.txt')) out.push(full);
      }
      return out;
    };
    expect(walkTxt(publicDir)).toEqual([]);

    // Verify real packaged Leda audio manifest and Priority Flow #1 files on disk
    const manifestPath = path.join(publicDir, 'audio', 'audio-manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as AudioManifestDocument;
    expect(manifest.voiceId).toBe(OFFICIAL_BUDDY_VOICE_ID);
    expect(manifest.voiceVersion).toBe(BUDDY_VOICE_VERSION);

    const priorityIds = [
      'utt-greeting-morning',
      'task-pack-bag-step-1',
      'utt-goodnight-calm',
      'podcast-tich-chu',
    ];
    for (const id of priorityIds) {
      const entry = manifest.entries.find((e) => e.id === id);
      expect(entry, `Priority Flow #1 missing ${id}`).toBeDefined();
      const diskPath = path.join(publicDir, entry!.url.replace(/^\/+/, ''));
      expect(fs.existsSync(diskPath)).toBe(true);
      const raw = new Uint8Array(fs.readFileSync(diskPath));
      expect(isRiffWavBytes(raw)).toBe(true);
      expect(raw.byteLength).toBe(entry!.bytes);
      expect(entry!.durationSec).toBeGreaterThan(1);
    }
  });
});

describe('Firebase Spark 3-Tier Audio Store (RAM -> IndexedDB -> Hosting)', () => {
  let store: BuddyAudioAssetStore;

  beforeEach(async () => {
    store = new BuddyAudioAssetStore();
    await store.clearAllIdbCacheForTesting();
    store.clearRamCache();
    store.resetCounters();
    vi.restoreAllMocks();
  });

  it('fetches from Hosting on cold start, hits RAM on second call, and hits IndexedDB after simulated reload (F5)', async () => {
    const wavBytes = makeValidToneWavBytes(0.5);
    const fetchMock = vi.fn(async () => {
      return new Response(wavBytes.buffer as ArrayBuffer, {
        status: 200,
        headers: { 'content-type': 'audio/wav' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    store.setManifestForTesting(makeTestManifest());

    // 1. Cold load -> Hosting
    const first = await store.loadStoryEpisodeAudio('podcast-tich-chu');
    expect(first.sourceTier).toBe('hosting');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 2. Second load in same session -> RAM (0 network fetches)
    const second = await store.loadStoryEpisodeAudio('podcast-tich-chu');
    expect(second.sourceTier).toBe('ram');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 3. Simulated F5 reload -> clear RAM only -> hits IndexedDB (0 network fetches!)
    store.clearRamCache();
    const afterReload = await store.loadStoryEpisodeAudio('podcast-tich-chu');
    expect(afterReload.sourceTier).toBe('indexeddb');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(store.getDiagnostics().ttsApiCalls).toBe(0);
  });

  it('isolates cache by voiceVersion so legacy Puck/Zephyr cache is never served, and invalidates only changed segment hash', async () => {
    const wavBytes = makeValidToneWavBytes(0.5);
    const fetchMock = vi.fn(async () => {
      return new Response(wavBytes.buffer as ArrayBuffer, {
        status: 200,
        headers: { 'content-type': 'audio/wav' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    // Seed a legacy Zephyr record in IndexedDB
    await store.seedRawIdbRecordForTesting({
      cacheKey: 'zephyr-v0::utt-greeting-morning::aaaa111122223333',
      assetId: 'utt-greeting-morning',
      voiceVersion: 'zephyr-v0',
      contentHash: 'aaaa111122223333',
      mimeType: 'audio/wav',
      bytes: wavBytes.byteLength,
      lastAccessedAt: Date.now(),
      blob: new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' }),
    });

    store.setManifestForTesting(makeTestManifest('aaaa111122223333', 'bbbb444455556666'));

    // Must NOT reuse legacy zephyr-v0 cache -> fetches Leda from Hosting
    const greeting = await store.loadUtteranceAudio('Chào buổi sáng bạn nhỏ! Mình là Buddy đây.', 'greeting');
    expect(greeting.sourceTier).toBe('hosting');
    await store.loadStoryEpisodeAudio('podcast-tich-chu');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Change ONLY greeting's hash (podcast-tich-chu stays same) & simulate reload
    store.clearRamCache();
    store.setManifestForTesting(makeTestManifest('cccc999988887777', 'bbbb444455556666'));

    // Unchanged podcast still hits IndexedDB (0 network fetch)
    const podcastAfterChange = await store.loadStoryEpisodeAudio('podcast-tich-chu');
    expect(podcastAfterChange.sourceTier).toBe('indexeddb');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Changed greeting fetches fresh version from Hosting and prunes stale hash
    const greetingAfterChange = await store.loadUtteranceAudio('Chào buổi sáng bạn nhỏ! Mình là Buddy đây.', 'greeting');
    expect(greetingAfterChange.sourceTier).toBe('hosting');
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const keys = await store.listIdbCacheKeys();
    expect(keys.some((k) => k.includes('cccc999988887777'))).toBe(true);
    expect(keys.some((k) => k.includes('Leda::leda-v1.0::utt-greeting-morning::aaaa111122223333'))).toBe(false);
  });

  it('rejects HTML returned by Firebase Hosting SPA 404 rewrite and never caches it', async () => {
    const html = '<!doctype html><html><body><div id="root"></div></body></html>';
    const check = validateAudioBinaryBytes(new TextEncoder().encode(html), 'text/html; charset=utf-8');
    expect(check.ok).toBe(false);
    if (!check.ok) {
      expect(check.code).toBe('html_404_rejected');
    }

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(html, { status: 200, headers: { 'content-type': 'text/html' } }))
    );

    store.setManifestForTesting(makeTestManifest());
    await expect(store.loadStoryEpisodeAudio('podcast-tich-chu')).rejects.toMatchObject({
      code: 'html_404_rejected',
    });

    const keys = await store.listIdbCacheKeys();
    expect(keys).toHaveLength(0);
  });

  it('handles 20 concurrent listening sessions with ZERO TTS API calls and deduplicated static fetch', async () => {
    const wavBytes = makeValidToneWavBytes(0.5);
    const fetchMock = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 15));
      return new Response(wavBytes.buffer as ArrayBuffer, {
        status: 200,
        headers: { 'content-type': 'audio/wav' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    store.setManifestForTesting(makeTestManifest());

    const results = await Promise.all(
      Array.from({ length: 20 }, () => store.loadStoryEpisodeAudio('podcast-tich-chu'))
    );

    expect(results).toHaveLength(20);
    for (const r of results) {
      expect(r.entry.voiceId).toBe('Leda');
      expect(r.blob.size).toBe(wavBytes.byteLength);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(store.getDiagnostics().ttsApiCalls).toBe(0);
  });

  it('resolves personalized child-name greeting to generic static Leda clip without sending child name', () => {
    store.setManifestForTesting(makeTestManifest());
    const resolved = store.resolveUtteranceEntry(
      'Chào buổi sáng Minh Anh! Hôm nay trời nắng ấm lắm!',
      'greeting'
    );
    expect(resolved).not.toBeNull();
    expect(resolved!.entry.id).toBe('utt-greeting-morning');
    expect(resolved!.matchedMode).toBe('generic_template');
  });

  it('returns truthful missing_audio error for an unpublished/nonexistent podcast episode ID', async () => {
    store.setManifestForTesting(makeTestManifest());
    const syntheticMissingId = 'podcast-nonexistent-test-episode';
    await expect(store.loadStoryEpisodeAudio(syntheticMissingId)).rejects.toBeInstanceOf(
      AudioAssetError
    );
    await expect(store.loadStoryEpisodeAudio(syntheticMissingId)).rejects.toMatchObject({
      code: 'missing_audio',
    });
  });
});
