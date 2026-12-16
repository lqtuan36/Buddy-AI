import type {
  GrowthExperienceItem,
  GrowthQualityTopic,
  Story,
  TaskStep,
} from '../types/domain';
import { canonicalizeVietnameseTextForLookup } from './brandVoiceIdentity';
import { toBuddyCompanionUiText } from './buddyCompanionLanguage';

/**
 * BUDDY V2.5 — SINGLE SHARED SPEECH SCRIPT BUILDER
 *
 * Used identically by:
 * 1. Offline CLI Audio Catalog (`scripts/audio-catalog.ts`)
 * 2. Runtime Activities Step Runner (`BuddyGuideAndRoutineView.tsx`)
 * 3. Runtime Growth Journey Modal (`BuddyGrowthJourneyView.tsx`)
 * 4. Runtime Podcast Player (`BuddyStoryView.tsx`)
 *
 * Guarantee: Every runtime `voiceService.speak(script, pref, context, explicitAssetId)`
 * produces the EXACT same asset ID and normalized text key as the pre-built static
 * Leda audio manifest, eliminating runtime lookup mismatches.
 */

export const PACK_BAG_PRIMARY_TASK_ID = 'task-backpack';

export function getActivityStepGuideAssetId(
  taskId: string,
  stepNumber: number
): string {
  // Preserve verified Tier-1 asset ID for "Chuẩn bị cặp sách" Step 1
  if (taskId === PACK_BAG_PRIMARY_TASK_ID && stepNumber === 1) {
    return 'task-pack-bag-step-1';
  }
  return `${taskId}-step-${stepNumber}`;
}

export function getActivityStepHelpAssetId(
  taskId: string,
  stepNumber: number
): string {
  return `${taskId}-step-${stepNumber}-help`;
}

export function buildActivityStepGuideScript(step: TaskStep): string {
  const raw = (step.buddySpeech || step.instruction || step.actionTitle || '').trim();
  return toBuddyCompanionUiText(raw);
}

export function buildActivityStepHelpScript(step: TaskStep): string {
  const raw = (step.simpleExplanation || step.instruction || '').trim();
  return toBuddyCompanionUiText(raw);
}

export function getJourneyStepAssetId(expId: string): string {
  return `virtue-${expId}`;
}

export function getJourneyChoiceFeedbackAssetId(
  expId: string,
  choiceIndex: number
): string {
  return `virtue-${expId}-choice-${choiceIndex + 1}`;
}

const ORDINAL_CHOICE_LABELS = [
  'Cách thứ nhất',
  'Cách thứ hai',
  'Cách thứ ba',
  'Cách thứ tư',
];

export function buildJourneyExploreScript(
  topic: Pick<GrowthQualityTopic, 'title'>,
  exp: GrowthExperienceItem
): string {
  const body = toBuddyCompanionUiText(exp.buddySpeech || exp.promptOrStory || '');
  if (exp.buddySpeech?.trim()) {
    return body;
  }
  const cleanTitle = toBuddyCompanionUiText(exp.title || '');
  return `${topic.title}. Câu chuyện nhỏ: ${cleanTitle}. ${body}`.trim();
}

export function buildJourneyUnderstandScript(exp: GrowthExperienceItem): string {
  const baseBody = toBuddyCompanionUiText(exp.buddySpeech || exp.promptOrStory || '');
  const choices = Array.isArray(exp.choices) ? exp.choices : [];
  if (choices.length === 0) {
    return baseBody;
  }

  const formattedChoices = choices
    .map((choice, idx) => {
      const label = ORDINAL_CHOICE_LABELS[idx] || `Cách thứ ${idx + 1}`;
      const cleanChoice = toBuddyCompanionUiText(choice).replace(/[.!?…]+$/, '');
      return `${label}: ${cleanChoice}.`;
    })
    .join(' ');

  const needsQuestionBridge = !/bạn sẽ chọn|chọn cách nào|làm gì/i.test(baseBody);
  const bridge = needsQuestionBridge ? ' Bạn sẽ chọn cách nào?' : '';
  return `${baseBody}${bridge} ${formattedChoices}`.replace(/\s{2,}/g, ' ').trim();
}

export function buildJourneyChoiceFeedbackScript(
  exp: GrowthExperienceItem,
  choiceIndex: number
): string {
  const raw =
    choiceIndex >= 0 && exp.choiceFeedbacks?.[choiceIndex]
      ? exp.choiceFeedbacks[choiceIndex]
      : exp.buddyWarmFeedback ||
        'Tuyệt quá! Cách bạn chọn thật ấm áp và đáng khen!';
  return toBuddyCompanionUiText(raw);
}

export function buildJourneyPracticeScript(exp: GrowthExperienceItem): string {
  if (exp.buddySpeech?.trim()) {
    return toBuddyCompanionUiText(exp.buddySpeech);
  }
  const body = toBuddyCompanionUiText(exp.promptOrStory || '');
  const actionText = exp.actionSuggestion?.trim()
    ? ` Việc mình cùng thử làm hôm nay là: ${toBuddyCompanionUiText(exp.actionSuggestion)}.`
    : '';
  return `${body}${actionText}`.trim();
}

export function buildJourneyShareScript(exp: GrowthExperienceItem): string {
  const base = toBuddyCompanionUiText(exp.buddySpeech || exp.promptOrStory || '');
  const suggestions = Array.isArray(exp.choices) ? exp.choices : [];
  if (suggestions.length === 0) {
    return base;
  }
  const cleanSuggestions = suggestions
    .map((s) => toBuddyCompanionUiText(s).replace(/[.!?…]+$/, ''))
    .join('; ');
  return `${base} Bạn có thể chọn cảm xúc của mình hoặc gợi ý như: ${cleanSuggestions}.`
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function buildJourneyStepScript(
  topic: Pick<GrowthQualityTopic, 'title'>,
  exp: GrowthExperienceItem
): string {
  switch (exp.type) {
    case 'explore':
      return buildJourneyExploreScript(topic, exp);
    case 'understand':
      return buildJourneyUnderstandScript(exp);
    case 'practice':
      return buildJourneyPracticeScript(exp);
    case 'share':
      return buildJourneyShareScript(exp);
  }
}

export interface PodcastSegmentSpec {
  text: string;
  paragraphIndex: number;
  caption: string;
  mood: string;
}

function detectPodcastMood(para: string, idx: number, total: number): string {
  const lower = para.toLowerCase();
  if (/vui|cười|hạnh phúc|tuyệt vời|reo lên|hào hứng/.test(lower)) return 'joyful';
  if (/bỗng nhiên|kỳ diệu|ngạc nhiên|hồi hộp|lấp lánh/.test(lower)) return 'curious';
  if (/vượt qua|cố gắng|kiên trì|dũng cảm|tự hào/.test(lower)) return 'hopeful';
  if (idx === total - 1 || /ngủ ngon|êm dịu|bình yên|ấm áp/.test(lower)) return 'bedtime-calm';
  return 'warm';
}

export function buildPodcastStorySegments(story: Story): PodcastSegmentSpec[] {
  return story.paragraphs.map((para, idx) => {
    let spoken = para;
    if (idx === 0) {
      spoken = `${story.title}. ${para}`;
    }
    if (idx === story.paragraphs.length - 1 && story.moralLesson) {
      spoken = `${para} Bài học ấm áp của câu chuyện là: ${story.moralLesson}`;
    }
    return {
      text: canonicalizeVietnameseTextForLookup(spoken),
      paragraphIndex: idx,
      caption: `Cảnh ${idx + 1}: ${para.slice(0, 88)}${para.length > 88 ? '...' : ''}`,
      mood: detectPodcastMood(para, idx, story.paragraphs.length),
    };
  });
}
