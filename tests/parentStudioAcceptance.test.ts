import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import {
  familyContentStore,
  FAMILY_STORE_NAMES,
  extractFamilyAssetId,
  readBlobBytes,
} from '../src/services/familyContentStore';
import {
  analyzeAndStructureFamilyStory,
  analyzeAndStructureFamilyVirtue,
  buildPublishedGrowthTopicFromFamilyRecord,
  buildPublishedStoryFromFamilyRecord,
  getRequiredVirtueAudioSlotIds,
  requestAuthorizedImageGeneration,
  requestAuthorizedLedaAudioGeneration,
  safeApiFetchJson,
  syncFamilyStoryAudioAndTimeline,
  validateFamilyStoryForPublish,
  validateFamilyVirtueForPublish,
} from '../src/services/contentGenerationProvider';
import {
  audioAssetStore,
  validateAudioBinaryBytes,
} from '../src/services/audioAssetStore';
import { buildWavBytesFromPcm } from '../src/services/firebaseAiTtsService';
import { createInitialSeedData } from '../src/data/seedData';
import { runControlledDataMigration } from '../src/services/repository';
import { AUTO_ADVANCE_DELAY_MS } from '../src/hooks/useAutoGuidanceFlow';
import {
  getJourneyChoiceFeedbackAssetId,
  getJourneyStepAssetId,
} from '../src/services/speechScriptBuilder';

/**
 * Valid minimal 1x1 PNG binary (8-byte PNG signature + IHDR + IDAT + IEND)
 * Used purely in automated tests to verify real image validation & IndexedDB Blob storage.
 */
const REAL_1X1_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

function makeRealPngBlob(seedByte = 1): Blob {
  // Append harmless trailing comment chunk variation? Keep valid PNG + vary metadata via standard bytes
  const copy = new Uint8Array(REAL_1X1_PNG_BYTES.byteLength + 1);
  copy.set(REAL_1X1_PNG_BYTES, 0);
  copy[REAL_1X1_PNG_BYTES.byteLength] = seedByte & 0xff;
  return new Blob([copy.buffer], { type: 'image/png' });
}

function makeRealWavBlob(durationSec = 1.2, freqHz = 440): Blob {
  const sampleRate = 24000;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const pcm = new Uint8Array(totalSamples * 2);
  const view = new DataView(pcm.buffer);
  for (let i = 0; i < totalSamples; i++) {
    const val = Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 10000);
    view.setInt16(i * 2, val, true);
  }
  const wav = buildWavBytesFromPcm(pcm, sampleRate, 1, 16);
  return new Blob([wav.slice().buffer], { type: 'audio/wav' });
}

describe('Buddy V2.7 Parent Content Studio — Acceptance Suite (TEST A, TEST B & Hardening)', () => {
  beforeEach(async () => {
    await familyContentStore.clearAllForTesting();
    audioAssetStore.clearRamCache();
    audioAssetStore.resetCounters();
  });

  afterAll(async () => {
    // Guarantee zero test data remains in IndexedDB after suite completes
    await familyContentStore.clearAllForTesting();
  });

  // ==========================================================================
  // TEST A — THÊM CÂU CHUYỆN MỚI: "CHIẾC Ô MÀU VÀNG"
  // ==========================================================================
  it('TEST A: Full 7-step Family Story pipeline ("Chiếc ô màu vàng") + child IndexedDB playback + reload persistence + backup/checksum restore', async () => {
    const rawStoryText = [
      'Chiều thứ Sáu trời đổ cơn mưa rào bất chợt trước cổng trường. Bé An cầm chiếc ô màu vàng sáng rực đứng chờ mẹ bên hàng cây xanh mát.',
      'Nhìn sang góc hiên, An thấy bạn Bi quên mang áo mưa đang đứng co ro lạnh run. Đôi vai bạn đã ướt lấm tấm những hạt mưa nhỏ.',
      'An mỉm cười chạy tới nghiêng chiếc ô màu vàng che rộng sang phía Bi. Hai bạn cùng đứng dưới tán ô ấm áp và kể chuyện vui trong lúc chờ ba mẹ.',
      'Khi mẹ An và bố Bi đến đón, cả hai bạn đều khô ráo và vui vẻ. Mẹ ôm An khen chiếc ô màu vàng hôm nay chở theo thật nhiều yêu thương.',
    ].join('\n\n');

    // Step 1-3: Analyze & split into natural scenes + character consistency sheet
    const analyzed = await analyzeAndStructureFamilyStory({
      familyProfileId: 'test-family-profile',
      titleInput: 'Chiếc ô màu vàng',
      sourceText: rawStoryText,
    });

    expect(analyzed.title).toBe('Chiếc ô màu vàng');
    expect(analyzed.generationStatus).toBe('ANALYZED');
    expect(analyzed.analysis?.analysisOrigin).toBe('local_structural_editor');
    expect(analyzed.sceneList.length).toBeGreaterThanOrEqual(3);
    expect(analyzed.sceneList.length).toBeLessThanOrEqual(6);
    expect(analyzed.characters.length).toBeGreaterThanOrEqual(1);
    expect(analyzed.sceneList.every((s) => s.imagePrompt.includes('16:9'))).toBe(true);

    // Step 7 gate MUST BLOCK publish before real illustrations, audio & timeline exist
    const earlyValidation = await validateFamilyStoryForPublish(analyzed);
    expect(earlyValidation.canPublish).toBe(false);
    expect(earlyValidation.missingItems.length).toBeGreaterThan(0);

    // Reject HTML/corrupt image & audio bytes strictly
    await expect(
      familyContentStore.saveIllustrationAsset({
        assetId: 'bad-img',
        contentId: analyzed.contentId,
        blob: new Blob(['<!doctype html><html><body>404</body></html>'], { type: 'text/html' }),
        source: 'parent_imported_image',
      })
    ).rejects.toThrow();

    await expect(
      familyContentStore.saveAudioAsset({
        assetId: 'bad-audio',
        contentId: analyzed.contentId,
        role: 'story_scene_segment',
        blob: new Blob(['<!doctype html><html><body>SPA</body></html>'], { type: 'text/html' }),
        source: 'parent_imported_audio',
      })
    ).rejects.toThrow();

    // Step 4 & 5: Import real PNG illustration Blobs & real PCM WAV Leda audio Blobs per scene
    const illustrationAssets: Record<string, string> = {};
    const audioAssets: Record<string, string> = {};

    for (let i = 0; i < analyzed.sceneList.length; i++) {
      const sc = analyzed.sceneList[i];
      const imgId = `family-img-${analyzed.contentId}-${sc.sceneId}`;
      const savedImg = await familyContentStore.saveIllustrationAsset({
        assetId: imgId,
        contentId: analyzed.contentId,
        sceneId: sc.sceneId,
        blob: makeRealPngBlob(i + 1),
        mimeType: 'image/png',
        aspectRatio: '16:9',
        promptUsed: sc.imagePrompt,
        source: 'parent_imported_image',
        fileName: `chiec-o-canh-${i + 1}.png`,
      });
      expect(savedImg.bytes).toBeGreaterThan(40);
      expect(savedImg.sha256.length).toBeGreaterThan(12);
      illustrationAssets[sc.sceneId] = savedImg.assetId;

      const audId = `family-audio-${analyzed.contentId}-${sc.sceneId}`;
      const savedAud = await familyContentStore.saveAudioAsset({
        assetId: audId,
        contentId: analyzed.contentId,
        sceneId: sc.sceneId,
        role: 'story_scene_segment',
        blob: makeRealWavBlob(1.0 + i * 0.25, 380 + i * 40),
        mimeType: 'audio/wav',
        source: 'parent_imported_audio',
        reviewStatus: 'human_approved',
        fileName: `chiec-o-canh-${i + 1}.wav`,
      });
      expect(savedAud.durationSec).toBeGreaterThan(0.9);
      audioAssets[sc.sceneId] = savedAud.assetId;
    }

    const withAssets = {
      ...analyzed,
      illustrationAssets,
      audioAssets,
    };
    await familyContentStore.saveFamilyStory(withAssets);

    // Stitch WAV segments & sync timeline from REAL decoded durations
    const synced = await syncFamilyStoryAudioAndTimeline(withAssets);
    expect(synced.fullAudioAssetId).toBeTruthy();
    expect(synced.sceneTimeline.length).toBe(synced.sceneList.length);
    expect(synced.generationStatus).toBe('PENDING_PARENT_REVIEW');
    for (let i = 0; i < synced.sceneTimeline.length; i++) {
      const cue = synced.sceneTimeline[i];
      expect(cue.endTimeSec).toBeGreaterThan(cue.startTimeSec);
      expect(extractFamilyAssetId(cue.imageUrl)).toBe(illustrationAssets[synced.sceneList[i].sceneId]);
      if (i > 0) {
        expect(cue.startTimeSec).toBeGreaterThanOrEqual(synced.sceneTimeline[i - 1].endTimeSec - 0.05);
      }
    }

    // Step 7 Approval Gate MUST PASS now
    const readyValidation = await validateFamilyStoryForPublish(synced);
    expect(readyValidation.canPublish).toBe(true);
    expect(readyValidation.missingItems).toEqual([]);

    // Build Published Story for Child Library — NEVER Tích Chu fallback!
    const publishedStory = buildPublishedStoryFromFamilyRecord(synced);
    expect(publishedStory.illustrationType).toBe('family-custom');
    expect(publishedStory.illustrationType).not.toBe('tich-chu');
    expect(publishedStory.contentOrigin).toBe('family');
    expect(publishedStory.approvedByParent).toBe(true);
    expect(publishedStory.familyCoverAssetId).toBe(illustrationAssets[synced.sceneList[0].sceneId]);
    expect(publishedStory.familySceneAssetIds?.length).toBe(synced.sceneList.length);

    // Child runtime audio playback via audioAssetStore (IndexedDB, ZERO Gemini/TTS API calls!)
    const loadedRuntimeAudio = await audioAssetStore.loadStoryEpisodeAudio(publishedStory.id);
    expect(loadedRuntimeAudio.sourceTier).toBe('indexeddb');
    expect(loadedRuntimeAudio.entry.voiceId).toBe('Leda');
    expect(loadedRuntimeAudio.entry.durationSec).toBeGreaterThan(3.5);
    expect(loadedRuntimeAudio.entry.sceneTimeline?.length).toBe(synced.sceneList.length);
    const audioBytes = await readBlobBytes(loadedRuntimeAudio.blob);
    const binCheck = validateAudioBinaryBytes(audioBytes, 'audio/wav');
    expect(binCheck.ok).toBe(true);
    expect(audioAssetStore.getDiagnostics().ttsApiCalls).toBe(0);

    // Simulate full page reload by closing and reopening IndexedDB connection
    familyContentStore.resetConnectionForReloadTesting();
    const reloadedStory = await familyContentStore.getFamilyStory(synced.contentId);
    expect(reloadedStory?.title).toBe('Chiếc ô màu vàng');
    expect(reloadedStory?.sceneTimeline.length).toBe(synced.sceneList.length);
    const reloadedAudio = await audioAssetStore.loadStoryEpisodeAudio(publishedStory.id);
    expect(reloadedAudio.sourceTier).toBe('indexeddb');

    // Integrity checksum audit + Export + Wipe + Import Restore round-trip
    const checksumBefore = await familyContentStore.verifyAllChecksums();
    expect(checksumBefore.ok).toBe(true);
    expect(checksumBefore.checkedIllustrations).toBe(synced.sceneList.length);
    expect(checksumBefore.checkedAudioAssets).toBe(synced.sceneList.length + 1); // N scenes + 1 stitched episode

    const exportedBundle = await familyContentStore.exportFamilyBundle('test-family-profile');
    expect(exportedBundle.bundleFormat).toBe('buddy-family-content-v1');
    expect(exportedBundle.stories.length).toBe(1);
    expect(exportedBundle.binaryAssets.length).toBe(synced.sceneList.length * 2 + 1);

    await familyContentStore.clearAllForTesting();
    expect((await familyContentStore.listFamilyStories()).length).toBe(0);

    const importRes = await familyContentStore.importFamilyBundle(exportedBundle);
    expect(importRes.ok).toBe(true);
    expect(importRes.checksumErrors).toEqual([]);
    expect(importRes.importedStories).toBe(1);
    expect(importRes.importedIllustrations).toBe(synced.sceneList.length);
    expect(importRes.importedAudioAssets).toBe(synced.sceneList.length + 1);

    const checksumAfter = await familyContentStore.verifyAllChecksums();
    expect(checksumAfter.ok).toBe(true);
  });

  // ==========================================================================
  // TEST B — THÊM PHẨM CHẤT MỚI: "TÔN TRỌNG"
  // ==========================================================================
  it('TEST B: Full 4-step Family Virtue pipeline ("Tôn trọng") with 7 Leda audios, no gratitude/schedule-check fallback, 10s countdown & migration immunity', async () => {
    const virtue = await analyzeAndStructureFamilyVirtue({
      familyProfileId: 'test-family-profile',
      virtueName: 'Tôn trọng',
      situationDescription:
        'Khi bạn đang kể câu chuyện trong giờ sinh hoạt, bé Minh dừng lại lắng nghe trọn câu và không ngắt lời bạn.',
    });

    expect(virtue.title).toBe('Tôn trọng');
    expect(virtue.familySlug).toBe('family-ton-trong');
    expect(virtue.familySlug).not.toBe('gratitude');
    expect(virtue.experiences.map((e) => e.type)).toEqual([
      'explore',
      'understand',
      'practice',
      'share',
    ]);

    const understandStep = virtue.experiences.find((e) => e.type === 'understand')!;
    expect(understandStep.choices?.length).toBe(3);
    expect(understandStep.choiceFeedbacks?.length).toBe(3);
    // Recommended choice is NOT forced to index 0 (Choice A)
    expect(understandStep.recommendedChoiceIndices).toEqual([1]);

    // Required audio slots MUST be 7 (4 main steps + 3 choice feedbacks)
    const slots = getRequiredVirtueAudioSlotIds(virtue);
    expect(slots.length).toBe(7);

    // Publish gate blocks initially
    expect((await validateFamilyVirtueForPublish(virtue)).canPublish).toBe(false);

    // Import real PNG cover artwork
    const coverImg = await familyContentStore.saveIllustrationAsset({
      assetId: `family-img-${virtue.contentId}-cover`,
      contentId: virtue.contentId,
      stepType: 'cover',
      blob: makeRealPngBlob(9),
      mimeType: 'image/png',
      source: 'parent_imported_image',
      fileName: 'ton-trong-cover.png',
    });

    // Import only 6 of 7 required audios -> gate MUST STILL BLOCK!
    const audioAssets: Record<string, string> = {};
    for (let i = 0; i < 6; i++) {
      const slot = slots[i];
      const saved = await familyContentStore.saveAudioAsset({
        assetId: slot.assetId,
        contentId: virtue.contentId,
        role: slot.role,
        choiceIndex: slot.choiceIndex,
        blob: makeRealWavBlob(0.8, 420 + i * 30),
        mimeType: 'audio/wav',
        source: 'parent_imported_audio',
        reviewStatus: 'human_approved',
      });
      audioAssets[slot.assetId] = saved.assetId;
    }

    const partialVirtue = {
      ...virtue,
      illustrationAssets: { cover: coverImg.assetId },
      audioAssets,
    };
    const partialVal = await validateFamilyVirtueForPublish(partialVirtue);
    expect(partialVal.canPublish).toBe(false);
    expect(partialVal.missingItems.some((m) => m.includes(slots[6].assetId))).toBe(true);

    // Import 7th audio -> gate PASSES!
    const lastSlot = slots[6];
    const saved7 = await familyContentStore.saveAudioAsset({
      assetId: lastSlot.assetId,
      contentId: virtue.contentId,
      role: lastSlot.role,
      choiceIndex: lastSlot.choiceIndex,
      blob: makeRealWavBlob(0.9, 600),
      mimeType: 'audio/wav',
      source: 'parent_imported_audio',
      reviewStatus: 'human_approved',
    });
    const completeVirtue = {
      ...partialVirtue,
      audioAssets: { ...audioAssets, [lastSlot.assetId]: saved7.assetId },
    };
    await familyContentStore.saveFamilyGrowthTopic(completeVirtue);

    const finalVal = await validateFamilyVirtueForPublish(completeVirtue);
    expect(finalVal.canPublish).toBe(true);

    // Build published GrowthQualityTopic — NEVER 'gratitude' or 'schedule-check'
    const publishedTopic = buildPublishedGrowthTopicFromFamilyRecord(completeVirtue, 9);
    expect(publishedTopic.slug).toBe('family-ton-trong');
    expect(publishedTopic.slug).not.toBe('gratitude');
    expect(publishedTopic.illustrationKey).toBe('family-custom');
    expect(publishedTopic.illustrationKey).not.toBe('schedule-check');
    expect(publishedTopic.contentOrigin).toBe('family');
    expect(publishedTopic.isParentUploaded).toBe(true);
    expect(publishedTopic.familyIllustrationAssetId).toBe(coverImg.assetId);

    // Verify ALL 7 Leda audio assets load directly from IndexedDB via audioAssetStore with 0 TTS API calls
    for (const exp of publishedTopic.experiences) {
      const stepAssetId = getJourneyStepAssetId(exp.id);
      const loadedStep = await audioAssetStore.loadUtteranceAudio(exp.promptOrStory, 'explore', {
        explicitAssetId: stepAssetId,
      });
      expect(loadedStep.sourceTier).toBe('indexeddb');
      expect(loadedStep.entry.durationSec).toBeGreaterThan(0);

      if (exp.type === 'understand') {
        for (let cIdx = 0; cIdx < 3; cIdx++) {
          const fbAssetId = getJourneyChoiceFeedbackAssetId(exp.id, cIdx);
          const loadedFb = await audioAssetStore.loadUtteranceAudio(
            exp.choiceFeedbacks?.[cIdx] || '',
            'celebration',
            { explicitAssetId: fbAssetId }
          );
          expect(loadedFb.sourceTier).toBe('indexeddb');
          expect(loadedFb.entry.durationSec).toBeGreaterThan(0);
        }
      }
    }
    expect(audioAssetStore.getDiagnostics().ttsApiCalls).toBe(0);

    // Verify 10-second countdown constant is preserved untouched
    expect(AUTO_ADVANCE_DELAY_MS).toBe(10_000);

    // Verify controlled seed migration preserves family virtue untouched
    const oldSeed = createInitialSeedData();
    const storedWithFamily = {
      ...oldSeed,
      growthTopics: [...oldSeed.growthTopics, publishedTopic],
    };
    const migrationRes = runControlledDataMigration(storedWithFamily);
    const preserved = migrationRes.migrated.growthTopics.find((t) => t.id === publishedTopic.id);
    expect(preserved).toBeTruthy();
    expect(preserved?.title).toBe('Tôn trọng');
    expect(preserved?.slug).toBe('family-ton-trong');
    expect(preserved?.illustrationKey).toBe('family-custom');
    expect(preserved?.familyIllustrationAssetId).toBe(coverImg.assetId);
  });

  // ==========================================================================
  // TEST C — SAFE API FETCHING & HONEST BACKEND UNAVAILABILITY
  // ==========================================================================
  it('TEST C: safeApiFetchJson rejects HTML SPA rewrite & 404 cleanly, and AI helpers never fake generated assets', async () => {
    expect(Object.keys(FAMILY_STORE_NAMES).length).toBe(7);

    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // Simulate Firebase Hosting SPA rewrite (HTTP 200 text/html index.html)
    fetchSpy.mockResolvedValueOnce(
      new Response('<!doctype html><html><body><div id="root"></div></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })
    );
    const htmlRes = await safeApiFetchJson('/api/stories/analyze-episodes', { method: 'POST' });
    expect(htmlRes.ok).toBe(false);
    expect(htmlRes.isHtmlFallback).toBe(true);
    expect(htmlRes.errorCode).toBe('API_NOT_AVAILABLE_STATIC_HOSTING');

    // Simulate Vite dev server without mounted Express API (HTTP 404)
    fetchSpy.mockResolvedValueOnce(new Response('', { status: 404 }));
    const notFoundRes = await safeApiFetchJson('/api/tts', { method: 'POST' });
    expect(notFoundRes.ok).toBe(false);
    expect(notFoundRes.errorCode).toBe('API_ENDPOINT_NOT_MOUNTED');

    // AI image & audio requestors must return ok:false honestly when endpoint returns HTML
    fetchSpy.mockResolvedValueOnce(
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    );
    const imgGen = await requestAuthorizedImageGeneration({
      prompt: 'test',
      contentId: 'c1',
      sceneId: 's1',
    });
    expect(imgGen.ok).toBe(false);

    fetchSpy.mockResolvedValueOnce(
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    );
    const audGen = await requestAuthorizedLedaAudioGeneration({
      text: 'Xin chào',
      styleInstruction: 'Leda',
      contentId: 'c1',
      assetId: 'a1',
      role: 'story_full_episode',
    });
    expect(audGen.ok).toBe(false);

    fetchSpy.mockRestore();
  });
});
