import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  BUDDY_APP_VERSION,
  SEED_CONTENT_VERSION,
  createInitialSeedData,
} from '../src/data/seedData';
import { podcastStories } from '../src/data/podcast';
import {
  BuddyAudioAssetStore,
  type AudioManifestDocument,
} from '../src/services/audioAssetStore';
import { runControlledDataMigration } from '../src/services/repository';
import { isRiffWavBytes } from '../src/services/firebaseAiTtsService';
import {
  STORY_STORYBOOK_COVER_REGISTRY,
  VIRTUE_STORYBOOK_SCENE_REGISTRY,
} from '../src/components/BuddyIllustrations';
import {
  buildActivityStepGuideScript,
  buildActivityStepHelpScript,
  buildJourneyChoiceFeedbackScript,
  buildJourneyStepScript,
  getActivityStepGuideAssetId,
  getActivityStepHelpAssetId,
  getJourneyChoiceFeedbackAssetId,
  getJourneyStepAssetId,
} from '../src/services/speechScriptBuilder';
import { AUTO_ADVANCE_DELAY_MS, AUTO_ADVANCE_SECONDS } from '../src/hooks/useAutoGuidanceFlow';
import { buildBuddyAudioCatalog } from '../scripts/audio-catalog';
import { evaluateAudioCoverage } from '../scripts/audio-coverage';
import { classifyAudioPipelineError } from '../scripts/audio-lib';

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, 'public');
const SRC_DIR = path.join(ROOT, 'src');

function walkFiles(dir: string, exts?: RegExp): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (!exts || exts.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe('Independent QA Audit — Buddy V2.6 (Leda Audio Pipeline & Minimal Flashcard UX)', () => {
  it('QA #1: Has all 7 official Podcast stories with full text, lessons, and 14 questions', () => {
    expect(podcastStories).toHaveLength(7);
    const expectedIds = [
      'podcast-tich-chu',
      'podcast-chiec-riu',
      'podcast-su-tu',
      'podcast-kim',
      'podcast-de-con',
      'podcast-bo-dua',
      'podcast-rua-tho',
    ];
    expect(podcastStories.map((s) => s.id)).toEqual(expectedIds);
    for (const story of podcastStories) {
      expect(story.title.trim().length).toBeGreaterThan(3);
      expect(story.paragraphs.length).toBeGreaterThanOrEqual(4);
      expect(story.moralLesson.trim().length).toBeGreaterThan(10);
      expect(story.reflectionQuestion.trim().length).toBeGreaterThan(10);
      expect(story.familyQuestion?.trim().length).toBeGreaterThan(10);
    }
  });

  it('QA #2 & #12: All 7 Podcast stories have real JPG paintings on disk and ZERO emoji placeholders', () => {
    const keys = [
      'tich-chu',
      'chiec-riu',
      'su-tu',
      'kim',
      'de-con',
      'bo-dua',
      'rua-tho',
    ] as const;

    const uniqueFiles = new Set<string>();
    for (const key of keys) {
      const entry = STORY_STORYBOOK_COVER_REGISTRY[key];
      expect(entry, `Missing cover registry entry for ${key}`).toBeDefined();
      const diskPath = path.join(PUBLIC_DIR, entry.coverUrl.replace(/^\/+/, ''));
      expect(fs.existsSync(diskPath), `Missing image file on disk: ${diskPath}`).toBe(true);
      expect(fs.statSync(diskPath).size).toBeGreaterThan(10_000);
      uniqueFiles.add(entry.coverUrl);
    }
    expect(uniqueFiles.size).toBe(7);

    // Ensure zero emoji placeholders remain in StoryEditorialIllustration
    const illSource = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'BuddyIllustrations.tsx'),
      'utf8'
    );
    expect(illSource).not.toMatch(/🌲🪓|🦁🐭|🧵🪡|🐺🐐|🐢🐇/);
  });

  it('QA #3 & #11: Every entry in public/audio/audio-manifest.json exists on disk as real decodable RIFF/WAVE and stale /audio-manifest.json is gone', () => {
    expect(fs.existsSync(path.join(PUBLIC_DIR, 'audio-manifest.json'))).toBe(false);

    const manifestPath = path.join(PUBLIC_DIR, 'audio', 'audio-manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as AudioManifestDocument;
    expect(manifest.entries.length).toBeGreaterThanOrEqual(15);

    for (const entry of manifest.entries) {
      expect(entry.voiceId).toBe('Leda');
      expect(entry.voiceVersion).toBe('leda-v1.0');
      expect(entry.status).toBe('ready');
      expect(entry.contentVersion).toBe('2026-12-v2.6');
      const diskPath = path.join(PUBLIC_DIR, entry.url.replace(/^\/+/, ''));
      expect(fs.existsSync(diskPath), `Phantom manifest entry: ${entry.id} -> ${entry.url}`).toBe(
        true
      );
      const raw = new Uint8Array(fs.readFileSync(diskPath));
      expect(raw.byteLength).toBe(entry.bytes);
      expect(isRiffWavBytes(raw)).toBe(true);
      expect(entry.durationSec).toBeGreaterThan(0.5);
    }

    const podcastEntries = manifest.entries.filter((e) => e.kind === 'podcast_episode');
    expect(podcastEntries.some((e) => e.storyId === 'podcast-tich-chu')).toBe(true);
  });

  it('QA #4 & #5: Has 8 virtues, 32 steps, exact story titles, 3 non-judgmental choices/feedbacks, varied recommended indices, clean initial state, and 8 matching paintings on disk', () => {
    const seed = createInitialSeedData();
    expect(seed.appVersion).toBe('2.6.0');
    expect(BUDDY_APP_VERSION).toBe('2.6.0');
    expect(seed.growthTopics).toHaveLength(8);
    expect(seed.growthLogs).toHaveLength(0);

    const expectedStories = [
      { id: 'journey-gratitude', slug: 'gratitude', storyTitle: 'Bữa cơm còn nóng' },
      { id: 'journey-honesty', slug: 'honesty', storyTitle: 'Vệt nước trên bàn' },
      { id: 'journey-courage', slug: 'courage', storyTitle: 'Viên đá đầu tiên' },
      { id: 'journey-sharing', slug: 'sharing', storyTitle: 'Một hộp màu, hai bức tranh' },
      { id: 'journey-responsibility', slug: 'responsibility', storyTitle: 'Lời hẹn với hướng dương' },
      { id: 'journey-perseverance', slug: 'perseverance', storyTitle: 'Tòa tháp nghiêng' },
      { id: 'journey-kindness', slug: 'kindness', storyTitle: 'Đi chung dưới một chiếc ô' },
      { id: 'journey-independence', slug: 'independence', storyTitle: 'Đôi giày buổi sáng' },
    ] as const;

    let totalExperiences = 0;
    const recommendedPatterns = new Set<string>();
    const forbiddenTone = /bạn sai rồi|bạn không ngoan|bạn phải làm thế này/i;

    for (const expMeta of expectedStories) {
      const topic = seed.growthTopics.find((t) => t.id === expMeta.id);
      expect(topic).toBeDefined();
      expect(topic!.experiences).toHaveLength(4);
      totalExperiences += topic!.experiences.length;

      expect(topic!.experiences[0].type).toBe('explore');
      expect(topic!.experiences[0].title).toBe(expMeta.storyTitle);

      const understand = topic!.experiences[1];
      expect(understand.type).toBe('understand');
      expect(understand.choices).toHaveLength(3);
      expect(understand.choiceFeedbacks).toHaveLength(3);
      expect(understand.recommendedChoiceIndices?.length).toBeGreaterThanOrEqual(1);
      recommendedPatterns.add((understand.recommendedChoiceIndices || []).join(','));
      for (const fb of understand.choiceFeedbacks || []) {
        expect(fb).not.toMatch(forbiddenTone);
      }

      for (const exp of topic!.experiences) {
        expect(exp.status).toBe('not_explored');
        expect(exp.childResponse).toBeUndefined();
      }

      const art = VIRTUE_STORYBOOK_SCENE_REGISTRY[expMeta.slug];
      expect(art).toBeDefined();
      const artDisk = path.join(PUBLIC_DIR, art!.imageUrl.replace(/^\/+/, ''));
      expect(fs.existsSync(artDisk), `Missing virtue artwork: ${artDisk}`).toBe(true);
    }

    expect(totalExperiences).toBe(32);
    expect(recommendedPatterns.size).toBeGreaterThanOrEqual(3);
  });

  it('QA #6: Has 5 habit tasks and 17 steps with distinct IDs, instructions, simple explanations, and real artwork on disk', () => {
    const seed = createInitialSeedData();
    expect(seed.tasks).toHaveLength(5);
    const allSteps = seed.tasks.flatMap((t) => t.steps);
    expect(allSteps).toHaveLength(17);

    const stepIds = new Set(allSteps.map((s) => s.id));
    expect(stepIds.size).toBe(17);

    for (const st of allSteps) {
      expect(st.actionTitle.trim().length).toBeGreaterThan(4);
      expect(st.instruction.trim().length).toBeGreaterThan(10);
      expect(st.simpleExplanation.trim().length).toBeGreaterThan(10);
      expect(st.simpleExplanation.trim()).not.toBe(st.instruction.trim());
    }

    const illSource = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'BuddyIllustrations.tsx'),
      'utf8'
    );
    const imgPaths = Array.from(
      illSource.matchAll(/\/src\/assets\/images\/[a-zA-Z0-9_.-]+\.(?:jpg|png|webp)/g)
    ).map((m) => m[0]);
    expect(imgPaths.length).toBeGreaterThanOrEqual(25);
    for (const rel of new Set(imgPaths)) {
      const diskPath = path.join(PUBLIC_DIR, rel.replace(/^\/+/, ''));
      expect(fs.existsSync(diskPath), `Broken image path in BuddyIllustrations.tsx: ${rel}`).toBe(
        true
      );
    }
  });

  it('V2.5 #7: Activity step runner uses useAutoGuidanceFlow with 10s countdown after audio ends, pause/resume, help-mode stop, and wash-hands timer pause', () => {
    expect(AUTO_ADVANCE_DELAY_MS).toBe(10_000);
    expect(AUTO_ADVANCE_SECONDS).toBe(10);

    const routineSource = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'BuddyGuideAndRoutineView.tsx'),
      'utf8'
    );
    expect(routineSource).toContain('useAutoGuidanceFlow');
    expect(routineSource).toContain('buildActivityStepGuideScript');
    expect(routineSource).toContain('buildActivityStepHelpScript');
    expect(routineSource).toContain('getActivityStepGuideAssetId');
    expect(routineSource).toContain("countdownMode: isFinal ? 'wait_for_input' : 'auto_advance'");
    expect(routineSource).toContain("countdownMode: 'help'");
    expect(routineSource).toContain('externalPause: washHandsTimerActive');
    expect(routineSource).toContain('buddy_in_progress_task_runs_v1');

    const dsSource = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'DesignSystem.tsx'),
      'utf8'
    );
    expect(dsSource).toContain('activity-countdown-banner');
    expect(dsSource).toContain('activity-pause-countdown-btn');
    expect(dsSource).toContain('activity-resume-countdown-btn');
    expect(dsSource).toContain('onWashHandsTimerActiveChange');
    expect(dsSource).toContain('Xong bước này – Tiếp theo');
    expect(dsSource).toContain('enableWashHandsHelperTimer');
  });

  it('V2.5 #8: Growth Journey has Auto Voice Guidance + 10s countdown, NEVER auto-picks Choice A, and NEVER auto-confirms Practice or Share', () => {
    const growthSource = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'BuddyGrowthJourneyView.tsx'),
      'utf8'
    );
    expect(growthSource).toContain('useAutoGuidanceFlow');
    expect(growthSource).toContain('buildJourneyStepScript');
    expect(growthSource).toContain('buildJourneyChoiceFeedbackScript');
    expect(growthSource).toContain('journey-countdown-banner');
    expect(growthSource).toContain('journey-pause-countdown-btn');
    expect(growthSource).toContain('journey-resume-countdown-btn');
    expect(growthSource).toMatch(/useState<string \| null>\(null\)/);
    expect(growthSource).not.toContain('selectedSingleChoice || exp.choices?.[0]');
    expect(growthSource).toContain('disabled={selectedSingleChoice === null}');
    expect(growthSource).toContain("countdownMode: 'wait_for_input'");
    expect(growthSource).toContain("countdownMode: 'auto_advance'");
  });

  it('V2.5 #9: Shared speechScriptBuilder has 100% asset ID & script parity with audio-catalog across all 5 habits (17 steps), 8 virtues (32 steps + 24 feedbacks), and 7 podcasts', () => {
    const seed = createInitialSeedData();
    const catalog = buildBuddyAudioCatalog();
    const catalogMap = new Map(catalog.map((item) => [item.id, item]));

    // 7 Podcast episodes
    for (const story of seed.stories) {
      const entry = catalogMap.get(story.id);
      expect(entry, `Missing podcast catalog entry ${story.id}`).toBeDefined();
      expect(entry!.kind).toBe('podcast_episode');
    }

    // 5 Habits / 17 steps (guide + help = 34 items)
    for (const task of seed.tasks) {
      for (const step of task.steps) {
        const guideId = getActivityStepGuideAssetId(task.id, step.stepNumber);
        const helpId = getActivityStepHelpAssetId(task.id, step.stepNumber);
        expect(catalogMap.get(guideId), `Missing activity guide ${guideId}`).toBeDefined();
        expect(catalogMap.get(helpId), `Missing activity help ${helpId}`).toBeDefined();
        expect(buildActivityStepGuideScript(step).length).toBeGreaterThan(8);
        expect(buildActivityStepHelpScript(step).length).toBeGreaterThan(8);
      }
    }

    // 8 Virtues / 32 steps + 24 choice feedbacks = 56 items
    let choiceFeedbackCount = 0;
    for (const topic of seed.growthTopics) {
      for (const exp of topic.experiences) {
        const stepAssetId = getJourneyStepAssetId(exp.id);
        expect(catalogMap.get(stepAssetId), `Missing journey step ${stepAssetId}`).toBeDefined();
        const spoken = buildJourneyStepScript(topic, exp);
        expect(spoken.length).toBeGreaterThan(10);
        if (exp.type === 'understand') {
          expect(spoken).toContain('Cách thứ nhất');
          expect(spoken).toContain('Cách thứ hai');
          expect(spoken).toContain('Cách thứ ba');
          (exp.choiceFeedbacks || []).forEach((_fb, idx) => {
            const fbId = getJourneyChoiceFeedbackAssetId(exp.id, idx);
            expect(catalogMap.get(fbId), `Missing choice feedback ${fbId}`).toBeDefined();
            expect(buildJourneyChoiceFeedbackScript(exp, idx).length).toBeGreaterThan(10);
            choiceFeedbackCount++;
          });
        }
      }
    }
    expect(choiceFeedbackCount).toBe(24);
  });

  it('QA #9: Legacy V2.5 user migrates cleanly to V2.6 while preserving child profile, stars, progress, and parent customizations', () => {
    const legacy = createInitialSeedData();
    legacy.appVersion = '2.5.0';
    legacy.contentVersion = 2026121602;
    legacy.seedContentVersion = 2026121602;
    legacy.profile.displayName = 'Gia Bảo';
    legacy.profile.nickname = 'Gia Bảo';
    legacy.profile.characterVariant = 'boy';

    legacy.growthTopics[0].experiences[0].title = 'Tách trà ấm mời bà và mẹ';
    legacy.growthTopics[0].experiences[0].promptOrStory = 'Nội dung cũ trước bản V2.6';
    legacy.growthTopics[0].experiences[0].status = 'experienced';
    legacy.growthTopics[0].experiences[0].childResponse = 'Con đã mời bà ăn cơm!';
    legacy.growthTopics[0].experiences[0].customizedByParent = false;

    legacy.tasks[0].subtitle = 'Ghi chú riêng của mẹ Gia Bảo';
    legacy.tasks[0].customizedByParent = true;
    legacy.tasks[0].customizedFields = ['subtitle'];

    legacy.tasks[2].title = 'Dọn đồ chơi';
    legacy.tasks[2].customizedByParent = false;

    const { migrated } = runControlledDataMigration(legacy, createInitialSeedData());

    expect(migrated.contentVersion).toBe(SEED_CONTENT_VERSION);
    expect(migrated.appVersion).toBe('2.6.0');
    expect(migrated.profile.displayName).toBe('Gia Bảo');
    expect(migrated.profile.characterVariant).toBe('boy');
    expect(migrated.growthTopics[0].experiences[0].status).toBe('experienced');
    expect(migrated.growthTopics[0].experiences[0].childResponse).toBe('Con đã mời bà ăn cơm!');
    expect(migrated.growthTopics[0].experiences[0].title).toBe('Bữa cơm còn nóng');
    expect(migrated.tasks[2].title).toBe('Cất đồ chơi gọn gàng');
    expect(migrated.tasks[0].subtitle).toBe('Ghi chú riêng của mẹ Gia Bảo');
  });

  it('V2.5 #10: Podcast removes Comic Reading Mode completely, stays pure audio overlay, and handles missing audio gracefully without wrong-clip substitution', async () => {
    const store = new BuddyAudioAssetStore();
    const manifest = JSON.parse(
      fs.readFileSync(path.join(PUBLIC_DIR, 'audio', 'audio-manifest.json'), 'utf8')
    ) as AudioManifestDocument;
    store.setManifestForTesting(manifest);

    // Must NEVER return wrong audio clip for unrecorded synthetic prompts
    expect(store.resolveUtteranceEntry('Hướng dẫn bước kiểm thử giả chưa ghi âm 999', 'guide')).toBeNull();
    expect(store.resolveUtteranceEntry('Giải thích chi tiết bước kiểm thử giả 999', 'help')).toBeNull();
    expect(store.resolveUtteranceEntry('Câu chuyện phẩm chất kiểm thử giả 999', 'explore')).toBeNull();
    expect(store.resolveUtteranceEntry('Truyện kiểm thử giả không có audio 999', 'story')).toBeNull();

    // Missing synthetic story ID throws AudioAssetError cleanly (never substitutes another story)
    await expect(
      store.loadStoryEpisodeAudio('podcast-nonexistent-test-episode')
    ).rejects.toMatchObject({
      code: 'missing_audio',
    });

    // BuddyStoryView must have ZERO Comic Reading Mode artifacts and MUST have friendly retry overlay
    const storyViewSource = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'BuddyStoryView.tsx'),
      'utf8'
    );
    expect(storyViewSource).not.toContain('podcast-comic-reading-mode');
    expect(storyViewSource).not.toContain('manualReadingMode');
    expect(storyViewSource).not.toContain('isComicReadingMode');
    expect(storyViewSource).not.toContain('Đọc chữ');
    expect(storyViewSource).not.toContain('Đoạn đang kể');
    expect(storyViewSource).not.toContain('Đã đọc');
    expect(storyViewSource).not.toContain('Đang đọc');
    expect(storyViewSource).toContain('podcast-audio-error-overlay');
    expect(storyViewSource).toContain('Thử tải lại âm thanh');
    expect(storyViewSource).toContain('Nghe tập khác');
    expect(storyViewSource).toContain("completionMode: 'listened'");
  });

  it('QA #13 & #14: Zero API keys in src/, zero Firebase Blaze SDKs in src/, and zero stray .txt/paste files in public/', () => {
    const srcFiles = walkFiles(SRC_DIR, /\.(ts|tsx|js|jsx)$/);
    for (const file of srcFiles) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text, `Hardcoded Google API key found in ${file}`).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);
      expect(text, `VITE_GEMINI key reference found in ${file}`).not.toContain('VITE_GEMINI');
      expect(text, `Firebase Blaze SDK import found in ${file}`).not.toMatch(
        /from\s+['"]firebase\/(functions|storage|firestore|ai)['"]/
      );
    }

    const publicFiles = walkFiles(PUBLIC_DIR);
    for (const file of publicFiles) {
      expect(file.toLowerCase().endsWith('.txt'), `Stray .txt in public/: ${file}`).toBe(false);
      expect(path.basename(file), `Stray paste attachment in public/: ${file}`).not.toMatch(
        /^Paste_/
      );
    }
  });

  it('V2.6 #15: Story Library removes Podcast Hero & Tonight Highlight frames while preserving story catalog and Home tonight schedule', () => {
    const storyViewSource = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'BuddyStoryView.tsx'),
      'utf8'
    );
    expect(storyViewSource).not.toContain('Calm Bedtime Podcast Hero');
    expect(storyViewSource).not.toContain('Đài phát thanh cổ tích');
    expect(storyViewSource).not.toContain('Buddy Story Podcast');
    expect(storyViewSource).not.toContain('Tập Podcast tối nay dành cho bạn');
    expect(storyViewSource).toContain('Horizontal Scrollable Category Filter');
    expect(storyViewSource).toContain('filteredStories.map');

    const homeViewSource = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'KidsHomeView.tsx'),
      'utf8'
    );
    expect(homeViewSource).toContain('tonightScheduledStory');
  });

  it('V2.6 #16: Home Header removes "Người bạn nhỏ mỗi ngày · Giọng Buddy (Leda)" and technical voice name', () => {
    const homeViewSource = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'KidsHomeView.tsx'),
      'utf8'
    );
    expect(homeViewSource).not.toContain('Người bạn nhỏ mỗi ngày · Giọng Buddy (Leda)');
    expect(homeViewSource).not.toContain('Giọng Buddy (Leda)');
    expect(homeViewSource).not.toContain('Leda');
  });

  it('V2.6 #17: Growth Journey adopts Flashcard Experience while keeping 4 steps, Auto Voice Guidance, and safety guards', () => {
    const growthSource = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'BuddyGrowthJourneyView.tsx'),
      'utf8'
    );
    expect(growthSource).toContain('data-testid="journey-flashcard-dialog"');
    expect(growthSource).toContain('showCaption={false}');
    expect(growthSource).toContain('Mình đã làm được');
    expect(growthSource).toContain('Mình sẽ thử sau');
    expect(growthSource).toContain('Lưu chia sẻ');
    expect(growthSource).toContain('Nghe lại');
    expect(growthSource).toContain('Xem thêm');
    expect(growthSource).toContain('journey-guidance-status-box');
    expect(growthSource).not.toContain('Điều đẹp đẽ ẩn sau câu chuyện');
  });

  it('V2.7 Unit #18: Audio coverage evaluator tracks dynamic catalog count accurately across 6 categories', () => {
    const catalog = buildBuddyAudioCatalog();
    const coverage = evaluateAudioCoverage();
    expect(coverage.totalRequired).toBe(catalog.length);
    expect(coverage.totalRequired).toBeGreaterThanOrEqual(111);
    expect(coverage.byCategory.podcast.required).toBe(7);
    expect(coverage.byCategory.activity_guide.required).toBe(17);
    expect(coverage.byCategory.activity_help.required).toBe(17);
    expect(coverage.byCategory.journey_step.required).toBe(32);
    expect(coverage.byCategory.journey_feedback.required).toBe(24);
    expect(coverage.byCategory.brand_voice.required).toBe(14);
    expect(coverage.totalReady + coverage.totalMissing).toBe(coverage.totalRequired);
  });

  it('V2.7 Unit #19: Audio pipeline error classifier distinguishes all 14 error codes without guessing quota', () => {
    expect(classifyAudioPipelineError(new Error('MISSING_EXECUTION_PERMISSION')).code).toBe(
      'MISSING_EXECUTION_PERMISSION'
    );
    expect(classifyAudioPipelineError(new Error('MISSING_API_KEY')).code).toBe('MISSING_API_KEY');
    expect(classifyAudioPipelineError(new Error('401 API_KEY_INVALID')).code).toBe(
      'INVALID_API_KEY'
    );
    expect(classifyAudioPipelineError(new Error('404 models/foo is not found')).code).toBe(
      'MODEL_NOT_FOUND'
    );
    expect(
      classifyAudioPipelineError(new Error("Cannot read properties of undefined (reading 'interactions')")).code
    ).toBe('UNSUPPORTED_SDK');
    expect(classifyAudioPipelineError(new Error('403 PERMISSION_DENIED')).code).toBe(
      'PERMISSION_DENIED'
    );
    expect(classifyAudioPipelineError(new Error('429 Too many requests per minute')).code).toBe(
      'RATE_LIMIT'
    );
    expect(
      classifyAudioPipelineError(
        new Error('429 Rate limit exceeded (limit: 10 requests per day on Free Tier)')
      ).code
    ).toBe('DAILY_QUOTA_EXHAUSTED');
    expect(
      classifyAudioPipelineError(new Error('This model requires a paid tier. Enable billing.')).code
    ).toBe('BILLING_REQUIRED');
    expect(classifyAudioPipelineError(new Error('fetch failed ECONNRESET')).code).toBe(
      'NETWORK_ERROR'
    );
    expect(classifyAudioPipelineError(new Error('INVALID_WAV:NOT_RIFF_WAV')).code).toBe(
      'INVALID_AUDIO_FORMAT'
    );
    expect(classifyAudioPipelineError(new Error('EACCES permission denied writing file')).code).toBe(
      'FILE_WRITE_ERROR'
    );
    expect(classifyAudioPipelineError(new Error('MANIFEST_ERROR: corrupt json')).code).toBe(
      'MANIFEST_ERROR'
    );
    expect(
      classifyAudioPipelineError(new Error('Request blocked by PROHIBITED_CONTENT safety policy'))
        .code
    ).toBe('PROVIDER_POLICY_RESTRICTION');
  });
});
