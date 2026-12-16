import crypto from 'node:crypto';
import { createInitialSeedData } from '../src/data/seedData';
import { VIETNAMESE_VOICE_TEST_SUITE } from '../src/services/voiceService';
import {
  BUDDY_CONTENT_VERSION,
  BUDDY_VOICE_VERSION,
  OFFICIAL_BUDDY_VOICE_ID,
  canonicalizeVietnameseTextForLookup,
  getBrandVoiceSituation,
} from '../src/services/brandVoiceIdentity';
import {
  PACK_BAG_PRIMARY_TASK_ID,
  buildActivityStepGuideScript,
  buildActivityStepHelpScript,
  buildJourneyChoiceFeedbackScript,
  buildJourneyStepScript,
  buildPodcastStorySegments,
  getActivityStepGuideAssetId,
  getActivityStepHelpAssetId,
  getJourneyChoiceFeedbackAssetId,
  getJourneyStepAssetId,
} from '../src/services/speechScriptBuilder';

export interface CatalogSegment {
  text: string;
  paragraphIndex?: number;
  caption?: string;
  mood?: string;
}

export interface AudioCatalogItem {
  id: string;
  tier: 1 | 2 | 3;
  kind: 'utterance' | 'podcast_episode' | 'audition';
  context: string;
  voiceId: 'Leda';
  voiceVersion: string;
  modelPreference: 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts';
  textNormalized: string;
  lookupKeys: string[];
  styleInstruction: string;
  storyId?: string;
  segments: CatalogSegment[];
  contentHash: string;
  applyGoodnightFade?: boolean;
}

function sha256Hex(payload: string): string {
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

function computeCatalogHash(params: {
  id: string;
  voiceId: string;
  voiceVersion: string;
  context: string;
  textNormalized: string;
  styleInstruction: string;
  segments: CatalogSegment[];
}): string {
  return sha256Hex(
    JSON.stringify({
      id: params.id,
      voiceId: params.voiceId,
      voiceVersion: params.voiceVersion,
      context: params.context,
      textNormalized: params.textNormalized,
      styleInstruction: params.styleInstruction,
      segments: params.segments.map((s) => s.text),
    })
  );
}

function makeUtteranceItem(params: {
  id: string;
  tier: 1 | 2 | 3;
  kind: 'utterance' | 'audition';
  context: string;
  text: string;
  lookupKeys?: string[];
  modelPreference?: 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts';
  applyGoodnightFade?: boolean;
}): AudioCatalogItem {
  const spec = getBrandVoiceSituation(params.context);
  const textNormalized = canonicalizeVietnameseTextForLookup(params.text);
  const segments: CatalogSegment[] = [{ text: textNormalized }];
  const modelPreference = params.modelPreference || 'gemini-3.8-flash-lite-tts';

  return {
    id: params.id,
    tier: params.tier,
    kind: params.kind,
    context: params.context,
    voiceId: OFFICIAL_BUDDY_VOICE_ID,
    voiceVersion: BUDDY_VOICE_VERSION,
    modelPreference,
    textNormalized,
    lookupKeys: Array.from(new Set([textNormalized, ...(params.lookupKeys || [])])),
    styleInstruction: spec.styleInstruction,
    segments,
    applyGoodnightFade: params.applyGoodnightFade,
    contentHash: computeCatalogHash({
      id: params.id,
      voiceId: OFFICIAL_BUDDY_VOICE_ID,
      voiceVersion: BUDDY_VOICE_VERSION,
      context: params.context,
      textNormalized,
      styleInstruction: spec.styleInstruction,
      segments,
    }),
  };
}

export function buildBuddyAudioCatalog(): AudioCatalogItem[] {
  const seed = createInitialSeedData();
  const items: AudioCatalogItem[] = [];

  // ============================================================================
  // TIER 1: PRIORITY FLOW #1
  // App greeting + Task 1 Step 1 + Calm goodnight + Full Story "Cậu bé Tích Chu"
  // ============================================================================
  items.push(
    makeUtteranceItem({
      id: 'utt-greeting-morning',
      tier: 1,
      kind: 'utterance',
      context: 'greeting_morning',
      text: 'Chào buổi sáng bạn nhỏ! Mình là Buddy đây. Hôm nay trời nắng ấm lắm, chúng mình cùng làm những việc thật vui nhé!',
      lookupKeys: [
        'Chào buổi sáng bạn nhỏ! Mình là Buddy đây. Hôm nay bạn muốn tụi mình bắt đầu với việc gì nào?',
        'Chào bạn nhỏ! Mình là Buddy đây. Hôm nay bạn có khỏe không?',
      ],
      modelPreference: 'gemini-3.8-flash-tts',
    })
  );

  const packBagTask =
    seed.tasks.find((t) => t.id === PACK_BAG_PRIMARY_TASK_ID) || seed.tasks[0];
  const step1 = packBagTask?.steps?.[0];
  if (packBagTask && step1) {
    const step1Text = buildActivityStepGuideScript(step1);
    items.push(
      makeUtteranceItem({
        id: getActivityStepGuideAssetId(packBagTask.id, step1.stepNumber),
        tier: 1,
        kind: 'utterance',
        context: 'guide',
        text: step1Text,
        lookupKeys: [
          step1.instruction,
          'Mình mở thời khóa biểu ra xem ngày mai có những môn học nào nhé! Tìm thấy rồi thì tụi mình lấy sách vở bỏ vào cặp thôi!',
        ],
        modelPreference: 'gemini-3.8-flash-tts',
      })
    );
  }

  items.push(
    makeUtteranceItem({
      id: 'utt-goodnight-calm',
      tier: 1,
      kind: 'utterance',
      context: 'goodnight',
      text: 'Câu chuyện tối nay khép lại thật êm rồi. Bạn nhỏ nhắm mắt lại, hít thở thật nhẹ và ngủ một giấc thật ngon nhé.',
      lookupKeys: [
        'Mình rất thích những chia sẻ ấm áp của bạn nhỏ. Giờ thì nhắm mắt lại, mình chúc bạn ngủ thật ngon nhé!',
        'Không sao đâu bạn nhỏ ơi! Giờ mình cùng nhắm mắt nghỉ ngơi nhé. Mình chúc bạn ngủ thật ngon và mơ đẹp!',
      ],
      modelPreference: 'gemini-3.8-flash-tts',
      applyGoodnightFade: true,
    })
  );

  // ============================================================================
  // TIER 2: SHARED BRAND VOICE V1.0 SITUATIONS & AUDITION CLIPS
  // ============================================================================
  for (const tc of VIETNAMESE_VOICE_TEST_SUITE) {
    if (tc.assetId === 'task-pack-bag-step-1' || tc.assetId === 'utt-goodnight-calm') {
      continue;
    }
    items.push(
      makeUtteranceItem({
        id: tc.assetId,
        tier: tc.assetId === 'audition-greeting' ? 1 : 2,
        kind: 'audition',
        context: tc.context,
        text: tc.sampleText,
        modelPreference:
          tc.context === 'story' || tc.context === 'goodnight'
            ? 'gemini-3.8-flash-tts'
            : 'gemini-3.8-flash-lite-tts',
      })
    );
  }

  items.push(
    makeUtteranceItem({
      id: 'utt-greeting-afternoon',
      tier: 2,
      kind: 'utterance',
      context: 'greeting',
      text: 'Chào buổi chiều bạn nhỏ! Đi học về chắc bạn có nhiều chuyện vui lắm. Nghỉ một chút rồi chúng mình cùng làm việc nhỏ nhé!',
      lookupKeys: [
        'Chào buổi chiều bạn nhỏ! Đi học về có vui không? Mình cùng chuẩn bị gọn gàng rồi nghỉ ngơi nhé!',
      ],
    }),
    makeUtteranceItem({
      id: 'utt-greeting-evening',
      tier: 2,
      kind: 'utterance',
      context: 'greeting',
      text: 'Chào buổi tối bạn nhỏ! Cả ngày hôm nay bạn đã cố gắng thật nhiều. Tối nay tụi mình soạn cặp gọn gàng rồi nghe truyện ngủ ngon nhé!',
      lookupKeys: [
        'Chào buổi tối bạn nhỏ! Tối nay mình cùng nghe một câu chuyện thật hay trước giờ đi ngủ nhé!',
      ],
    }),
    makeUtteranceItem({
      id: 'utt-chat-generic',
      tier: 2,
      kind: 'utterance',
      context: 'chat',
      text: 'Mình đang lắng nghe bạn đây! Bạn kể thêm cho Buddy nghe nhé, chúng mình sẽ cùng nhau làm từng chút một thật vui!',
    }),
    makeUtteranceItem({
      id: 'utt-reminder-generic',
      tier: 2,
      kind: 'utterance',
      context: 'reminder',
      text: 'Đến giờ chuẩn bị đồ dùng cho ngày mai rồi nè! Chúng mình cùng kiểm tra nhẹ nhàng từng món để sáng mai thật thảnh thơi nhé!',
    }),
    makeUtteranceItem({
      id: 'utt-guide-generic',
      tier: 2,
      kind: 'utterance',
      context: 'guide',
      text: 'Tụi mình cứ làm từng bước nhỏ thật thong thả nhé! Xong bước này rồi bạn bấm Hoàn thành để mình cổ vũ bạn nha!',
    }),
    makeUtteranceItem({
      id: 'utt-help-generic',
      tier: 2,
      kind: 'utterance',
      context: 'help',
      text: 'Không sao đâu, để mình giải thích chậm rãi và dễ hiểu hơn nhé! Bạn nhìn vào bức tranh gợi ý rồi làm từng bước nhỏ cùng mình nào.',
    }),
    makeUtteranceItem({
      id: 'utt-explore-generic',
      tier: 2,
      kind: 'utterance',
      context: 'explore',
      text: 'Hôm nay trên Hành trình của con có một điều thú vị lắm! Bạn cùng Buddy khám phá và chia sẻ cảm nhận thật tự nhiên nhé!',
    }),
    makeUtteranceItem({
      id: 'utt-praise-generic',
      tier: 2,
      kind: 'utterance',
      context: 'celebration',
      text: 'Hoan hô! Bạn nhỏ làm giỏi lắm! Mình rất tự hào về sự cố gắng của bạn, tặng bạn một ngôi sao vàng lấp lánh nhé!',
    }),
    makeUtteranceItem({
      id: 'utt-empathy-generic',
      tier: 2,
      kind: 'utterance',
      context: 'empathy',
      text: 'Mình hiểu cảm giác của bạn lúc này. Không cần vội đâu, hít thở thật sâu một nhịp rồi Buddy ngồi cạnh cùng bạn nhé.',
    })
  );

  // ============================================================================
  // ALL 5 HABITS / 17 ACTIVITY STEPS (Guide + Detailed Help via Shared Script Builder)
  // ============================================================================
  for (const task of seed.tasks) {
    for (const st of task.steps) {
      const guideId = getActivityStepGuideAssetId(task.id, st.stepNumber);
      if (guideId !== 'task-pack-bag-step-1') {
        const guideScript = buildActivityStepGuideScript(st);
        items.push(
          makeUtteranceItem({
            id: guideId,
            tier: 2,
            kind: 'utterance',
            context: 'guide',
            text: guideScript,
            lookupKeys: [st.instruction],
          })
        );
      }

      const helpScript = buildActivityStepHelpScript(st);
      if (helpScript.trim()) {
        items.push(
          makeUtteranceItem({
            id: getActivityStepHelpAssetId(task.id, st.stepNumber),
            tier: 3,
            kind: 'utterance',
            context: 'help',
            text: helpScript,
          })
        );
      }
    }
  }

  // ============================================================================
  // ALL 8 VIRTUES / 32 GROWTH JOURNEY STEPS + 24 CHOICE FEEDBACKS (Shared Builder)
  // ============================================================================
  for (const topic of seed.growthTopics) {
    for (const exp of topic.experiences) {
      const spoken = buildJourneyStepScript(topic, exp);
      if (spoken.trim()) {
        items.push(
          makeUtteranceItem({
            id: getJourneyStepAssetId(exp.id),
            tier: 2,
            kind: 'utterance',
            context: exp.type === 'explore' ? 'story' : 'explore',
            text: spoken,
            lookupKeys: [exp.promptOrStory],
            modelPreference:
              exp.type === 'explore'
                ? 'gemini-3.8-flash-tts'
                : 'gemini-3.8-flash-lite-tts',
          })
        );
      }

      if (exp.type === 'understand' && Array.isArray(exp.choiceFeedbacks)) {
        exp.choiceFeedbacks.forEach((_fb, choiceIdx) => {
          const fbText = buildJourneyChoiceFeedbackScript(exp, choiceIdx);
          if (!fbText.trim()) return;
          const isGentleRedirect =
            Array.isArray(exp.recommendedChoiceIndices) &&
            exp.recommendedChoiceIndices.length > 0 &&
            !exp.recommendedChoiceIndices.includes(choiceIdx);
          items.push(
            makeUtteranceItem({
              id: getJourneyChoiceFeedbackAssetId(exp.id, choiceIdx),
              tier: 3,
              kind: 'utterance',
              context: isGentleRedirect ? 'guide' : 'celebration',
              text: fbText,
            })
          );
        });
      }
    }
  }

  // ============================================================================
  // PODCAST STORIES (7 STORIES)
  // Priority Tier 1: Cậu bé Tích Chu (preserved); Tier 1/2: 6 remaining stories
  // ============================================================================
  const storySpec = getBrandVoiceSituation('story');
  for (const story of seed.stories) {
    const isTichChu = story.id === 'podcast-tich-chu';
    const segments: CatalogSegment[] = buildPodcastStorySegments(story);
    const textNormalized = segments.map((s) => s.text).join(' ');

    items.push({
      id: story.id,
      tier: isTichChu ? 1 : 2,
      kind: 'podcast_episode',
      context: 'story',
      voiceId: OFFICIAL_BUDDY_VOICE_ID,
      voiceVersion: BUDDY_VOICE_VERSION,
      modelPreference: 'gemini-3.8-flash-tts',
      textNormalized,
      lookupKeys: [canonicalizeVietnameseTextForLookup(story.title)],
      styleInstruction: storySpec.styleInstruction,
      storyId: story.id,
      segments,
      contentHash: computeCatalogHash({
        id: story.id,
        voiceId: OFFICIAL_BUDDY_VOICE_ID,
        voiceVersion: BUDDY_VOICE_VERSION,
        context: 'story',
        textNormalized,
        styleInstruction: storySpec.styleInstruction,
        segments,
      }),
    });
  }

  return items;
}

export const CATALOG_METADATA = {
  contentVersion: BUDDY_CONTENT_VERSION,
  voiceId: OFFICIAL_BUDDY_VOICE_ID,
  voiceVersion: BUDDY_VOICE_VERSION,
};
