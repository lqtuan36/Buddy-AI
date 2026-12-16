import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  Volume2,
  CheckCircle2,
  RotateCcw,
  BookOpen,
  Lightbulb,
  HandHeart,
  MessageCircleHeart,
  MapPin,
  X,
  Compass,
  ArrowRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  HelpCircle,
} from 'lucide-react';
import { useBuddy } from '../context/BuddyContext';
import {
  GrowthExperienceItem,
  GrowthExperienceStatus,
  GrowthExperienceType,
  GrowthQualityTopic,
} from '../types/domain';
import { BuddyAvatar } from './BuddyAvatar';
import {
  GrowthTopicIllustration,
  VIRTUE_ADVENTURE_PARCHMENT_MAP,
} from './BuddyIllustrations';
import { voiceService } from '../services/voiceService';
import { toBuddyCompanionUiText } from '../services/buddyCompanionLanguage';
import {
  AUTO_ADVANCE_DELAY_MS,
  useAutoGuidanceFlow,
} from '../hooks/useAutoGuidanceFlow';
import {
  buildJourneyChoiceFeedbackScript,
  buildJourneyStepScript,
  getJourneyChoiceFeedbackAssetId,
  getJourneyStepAssetId,
} from '../services/speechScriptBuilder';

const EXPERIENCE_TYPE_META: Record<
  GrowthExperienceType,
  {
    stepNumber: number;
    label: string;
    shortLabel: string;
    badgeBg: string;
    badgeText: string;
    cardBg: string;
    icon: React.ReactNode;
    starReward: number;
  }
> = {
  explore: {
    stepNumber: 1,
    label: '1. Khám phá',
    shortLabel: 'Khám phá',
    badgeBg: 'bg-[#EAF3FF]',
    badgeText: 'text-[#3978F6]',
    cardBg: 'bg-[#F7F9FD]',
    icon: <BookOpen className="w-3.5 h-3.5 text-[#3978F6]" />,
    starReward: 0,
  },
  understand: {
    stepNumber: 2,
    label: '2. Hiểu',
    shortLabel: 'Hiểu',
    badgeBg: 'bg-[#EDE7FF]',
    badgeText: 'text-[#6B3FA0]',
    cardBg: 'bg-[#FAF8FF]',
    icon: <Lightbulb className="w-3.5 h-3.5 text-[#6B3FA0]" />,
    starReward: 0,
  },
  practice: {
    stepNumber: 3,
    label: '3. Thực hành',
    shortLabel: 'Thực hành',
    badgeBg: 'bg-[#DDF5E8]',
    badgeText: 'text-[#188050]',
    cardBg: 'bg-[#F4FBF7]',
    icon: <HandHeart className="w-3.5 h-3.5 text-[#188050]" />,
    starReward: 2,
  },
  share: {
    stepNumber: 4,
    label: '4. Chia sẻ',
    shortLabel: 'Chia sẻ',
    badgeBg: 'bg-[#FFE4D8]',
    badgeText: 'text-[#C84B20]',
    cardBg: 'bg-[#FFF9F6]',
    icon: <MessageCircleHeart className="w-3.5 h-3.5 text-[#C84B20]" />,
    starReward: 1,
  },
};

const STATUS_META: Record<
  GrowthExperienceStatus,
  {
    label: string;
    bg: string;
    text: string;
    dot: string;
    ringColor: string;
    pinBg: string;
  }
> = {
  not_explored: {
    label: 'Chưa khám phá',
    bg: 'bg-slate-100',
    text: 'text-[#5C6F8C]',
    dot: 'bg-slate-400',
    ringColor: 'border-amber-900/25',
    pinBg: 'bg-white/95',
  },
  in_progress: {
    label: 'Đang khám phá',
    bg: 'bg-[#EAF3FF]',
    text: 'text-[#3978F6]',
    dot: 'bg-[#3978F6]',
    ringColor: 'border-[#3978F6]',
    pinBg: 'bg-[#EAF3FF]',
  },
  experienced: {
    label: 'Đã hoàn thành',
    bg: 'bg-[#DDF5E8]',
    text: 'text-[#188050]',
    dot: 'bg-[#2EC27E]',
    ringColor: 'border-[#2EC27E]',
    pinBg: 'bg-[#DDF5E8]',
  },
  want_to_retry: {
    label: 'Mình muốn thử lại',
    bg: 'bg-[#FFF0C9]',
    text: 'text-[#9A6700]',
    dot: 'bg-[#F6B73C]',
    ringColor: 'border-[#F6B73C]',
    pinBg: 'bg-[#FFF0C9]',
  },
};

const EMOTION_TAGS = [
  { id: 'vui-ve', emoji: '😊', text: 'Vui vẻ', label: 'Vui vẻ 😊' },
  { id: 'am-ap', emoji: '💖', text: 'Ấm áp', label: 'Ấm áp 💖' },
  { id: 'tu-hao', emoji: '🌟', text: 'Tự hào', label: 'Tự hào 🌟' },
  { id: 'hao-hung', emoji: '🎉', text: 'Hào hứng', label: 'Hào hứng 🎉' },
  { id: 'binh-tinh', emoji: '🌿', text: 'Bình tĩnh', label: 'Bình tĩnh 🌿' },
  { id: 'tu-tin', emoji: '💪', text: 'Tự tin', label: 'Tự tin 💪' },
];

const CHOICE_LETTERS = ['A', 'B', 'C', 'D'];

/**
 * Default percentage coordinates along the winding trail on the vintage parchment adventure map
 * (From bottom forest entry at y=88% up across the wooden bridge, waterfall, hill, to the top peak at y=19%)
 */
const DEFAULT_TRAIL_COORDS: Array<{ x: number; y: number }> = [
  { x: 46, y: 88 }, // 1. Forest Trailhead
  { x: 34, y: 76 }, // 2. Meadow Bend
  { x: 54, y: 65 }, // 3. Wooden Bridge over Stream
  { x: 64, y: 54 }, // 4. Sparkling Waterfall Bank
  { x: 38, y: 44 }, // 5. Cozy Cottage Crossroads
  { x: 62, y: 35 }, // 6. Pine Ridge Slope
  { x: 38, y: 26 }, // 7. Sunlit Mountain Bend
  { x: 52, y: 17 }, // 8. Golden Summit Gate
];

interface CelebrationScreenState {
  stepType: GrowthExperienceType;
  stepTitle: string;
  praiseHeadline: string;
  feedbackDetail: string;
  starsAwarded: number;
  nextExpId: string | null;
  nextStepLabel: string | null;
}

export const BuddyGrowthJourneyView: React.FC = () => {
  const {
    data,
    voiceState,
    selectedJourneyTopicId,
    setSelectedJourneyTopicId,
    updateGrowthExperienceStatus,
    openBuddyChat,
    sendChatMessage,
  } = useBuddy();

  // Only show parent-approved & selected topics to child
  const approvedTopics = (data.growthTopics || [])
    .filter((t) => t.approvalStatus === 'approved' && t.selectedByParent)
    .sort((a, b) => a.stageOrder - b.stageOrder);

  // Popup modal state: null when closed, topicId when open (preserves roadmap scroll position!)
  const [popupTopicId, setPopupTopicId] = useState<string | null>(null);
  const [showTreasureModal, setShowTreasureModal] = useState(false);
  const [mapImgError, setMapImgError] = useState(false);

  const popupTopic: GrowthQualityTopic | undefined = approvedTopics.find(
    (t) => t.id === popupTopicId
  );

  const [selectedExpId, setSelectedExpId] = useState<string | null>(null);
  const [selectedSingleChoice, setSelectedSingleChoice] = useState<string | null>(null);
  const [selectedMultiChoices, setSelectedMultiChoices] = useState<string[]>([]);
  const [selectedEmotionTag, setSelectedEmotionTag] = useState<string>('');
  const [reflectionInput, setReflectionInput] = useState<string>('');
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  const [showPracticeHelp, setShowPracticeHelp] = useState<boolean>(false);
  const [understandFeedbackMode, setUnderstandFeedbackMode] = useState<boolean>(false);
  const [isPromptExpanded, setIsPromptExpanded] = useState<boolean>(false);
  const [celebrationState, setCelebrationState] =
    useState<CelebrationScreenState | null>(null);

  const activeExperience: GrowthExperienceItem | undefined =
    popupTopic?.experiences.find((e) => e.id === selectedExpId) ||
    popupTopic?.experiences.find((e) => e.status !== 'experienced') ||
    popupTopic?.experiences[0];

  const {
    state: guidanceState,
    startGuidance,
    togglePauseCountdown,
    cancelAll,
  } = useAutoGuidanceFlow({
    voicePreference: data.voicePreference,
  });

  const isSpeaking =
    voiceState.status === 'playing' ||
    voiceState.status === 'speaking' ||
    guidanceState.phase === 'SPEAKING' ||
    guidanceState.phase === 'LOADING_AUDIO';

  const getNextExperience = (
    topic: GrowthQualityTopic,
    currentExp: GrowthExperienceItem
  ): GrowthExperienceItem | null => {
    const idx = topic.experiences.findIndex((e) => e.id === currentExp.id);
    if (idx >= 0 && idx < topic.experiences.length - 1) {
      return topic.experiences[idx + 1];
    }
    return null;
  };

  // Step 1 ("Khám phá") primary action: mark explore as experienced and go directly to Step 2 ("Hiểu")
  const handleCompleteExploreStep = async (
    topic: GrowthQualityTopic,
    exp: GrowthExperienceItem
  ) => {
    cancelAll();
    await updateGrowthExperienceStatus(
      topic.id,
      exp.id,
      'experienced',
      exp.childResponse || 'Mình đã lắng nghe và khám phá tình huống cùng Buddy',
      { realLifeConfirmed: false }
    );
    const nextExp = getNextExperience(topic, exp);
    if (nextExp) {
      setSelectedExpId(nextExp.id);
    }
  };

  // Step 2 ("Hiểu") primary action: strictly requires an explicit child choice (NEVER auto-saves choices[0])
  const handleCompleteUnderstandStep = async (
    topic: GrowthQualityTopic,
    exp: GrowthExperienceItem,
    explicitChoiceOverride?: string
  ) => {
    const chosen = (explicitChoiceOverride ?? selectedSingleChoice ?? '').trim();
    if (!chosen) {
      setFeedbackNotice(
        'Bạn hãy chạm chọn một phương án bên trên trước khi chuyển sang bước tiếp theo nhé!'
      );
      return;
    }
    cancelAll();
    await updateGrowthExperienceStatus(
      topic.id,
      exp.id,
      'experienced',
      chosen,
      { realLifeConfirmed: false }
    );
    const nextExp = getNextExperience(topic, exp);
    if (nextExp) {
      setSelectedExpId(nextExp.id);
    }
  };

  // Auto-speak helper for any of the 4 steps in a virtue modal
  const runJourneyStepAutoGuidance = (
    topic: GrowthQualityTopic,
    exp: GrowthExperienceItem
  ) => {
    const script = buildJourneyStepScript(topic, exp);
    const assetId = getJourneyStepAssetId(exp.id);
    const voiceContext = exp.type === 'explore' ? 'story' : 'explore';

    setUnderstandFeedbackMode(false);
    setShowPracticeHelp(false);

    if (exp.type === 'explore') {
      // Step 1 (Khám phá): auto-speak story -> 10s countdown -> auto-advance to Step 2
      startGuidance({
        text: script,
        context: voiceContext,
        explicitAssetId: assetId,
        countdownMode: 'auto_advance',
        countdownMs: AUTO_ADVANCE_DELAY_MS,
        onAutoAdvance: () => {
          void handleCompleteExploreStep(topic, exp);
        },
      });
      return;
    }

    // Step 2 (Hiểu), Step 3 (Thực hành), Step 4 (Chia sẻ):
    // Auto-speak -> 10s gentle thinking/practice countdown -> stays in WAITING_FOR_INPUT
    // NEVER auto-picks Choice A, NEVER auto-confirms Practice, NEVER auto-submits Share!
    startGuidance({
      text: script,
      context: voiceContext,
      explicitAssetId: assetId,
      countdownMode: 'wait_for_input',
      countdownMs: AUTO_ADVANCE_DELAY_MS,
    });
  };

  // Synchronize step state & auto-start voice guidance when opening popup or switching step
  useEffect(() => {
    if (!popupTopic || !activeExperience || celebrationState) return;
    setReflectionInput(activeExperience.childResponse || '');
    setSelectedSingleChoice(
      activeExperience.type === 'understand' &&
        activeExperience.status === 'experienced' &&
        activeExperience.childResponse
        ? activeExperience.childResponse
        : null
    );
    setSelectedMultiChoices(activeExperience.selectedChoices || []);
    setSelectedEmotionTag(activeExperience.emotionTag || '');
    setFeedbackNotice(null);
    setShowPracticeHelp(false);
    setUnderstandFeedbackMode(false);
    setIsPromptExpanded(true);

    runJourneyStepAutoGuidance(popupTopic, activeExperience);

    return () => {
      cancelAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeExperience?.id, popupTopicId, Boolean(celebrationState)]);

  const handleOpenNodePopup = (topic: GrowthQualityTopic) => {
    cancelAll();
    voiceService.unlockAudioFromUserGesture();
    setSelectedJourneyTopicId(topic.id);
    setPopupTopicId(topic.id);
    const firstUnfinished =
      topic.experiences.find((e) => e.status !== 'experienced') ||
      topic.experiences[0];
    setSelectedExpId(firstUnfinished?.id || null);
    setCelebrationState(null);
  };

  const handleCloseNodePopup = () => {
    cancelAll();
    setPopupTopicId(null);
    setFeedbackNotice(null);
    setShowPracticeHelp(false);
    setUnderstandFeedbackMode(false);
    setCelebrationState(null);
  };

  const handleSelectStepTab = (expId: string) => {
    cancelAll();
    voiceService.unlockAudioFromUserGesture();
    setSelectedExpId(expId);
    setFeedbackNotice(null);
    setShowPracticeHelp(false);
    setUnderstandFeedbackMode(false);
    setCelebrationState(null);
  };

  const handleSpeakExperience = (
    topic: GrowthQualityTopic,
    exp: GrowthExperienceItem
  ) => {
    voiceService.unlockAudioFromUserGesture();
    runJourneyStepAutoGuidance(topic, exp);
  };

  const handlePracticeNeedHelp = (exp: GrowthExperienceItem) => {
    voiceService.unlockAudioFromUserGesture();
    setShowPracticeHelp(true);
    const helpText = toBuddyCompanionUiText(
      `Không sao đâu! Bạn chỉ cần làm một việc thật nhỏ thôi: ${
        exp.actionSuggestion || exp.title
      }. Khi nào bạn sẵn sàng thực hiện cùng người thân rồi quay lại bấm xác nhận nhé!`
    );
    startGuidance({
      text: helpText,
      context: 'help',
      countdownMode: 'help',
    });
  };

  const handleToggleMultiChoice = (choice: string) => {
    setSelectedMultiChoices((prev) =>
      prev.includes(choice) ? prev.filter((c) => c !== choice) : [...prev, choice]
    );
  };

  // Step 2 ("Hiểu") choice click: stop thinking countdown, auto-speak choice feedback -> 10s countdown -> auto-advance to Step 3
  const handlePickUnderstandChoice = (
    topic: GrowthQualityTopic,
    exp: GrowthExperienceItem,
    choice: string,
    choiceIdx?: number
  ) => {
    voiceService.unlockAudioFromUserGesture();
    setSelectedSingleChoice(choice);
    setReflectionInput(choice);
    setFeedbackNotice(null);
    setUnderstandFeedbackMode(true);

    const resolvedIdx =
      typeof choiceIdx === 'number'
        ? choiceIdx
        : (exp.choices || []).findIndex(
            (c) => c === choice || toBuddyCompanionUiText(c) === choice
          );
    const feedbackText = buildJourneyChoiceFeedbackScript(exp, resolvedIdx);
    const feedbackAssetId =
      resolvedIdx >= 0 ? getJourneyChoiceFeedbackAssetId(exp.id, resolvedIdx) : undefined;
    const isGentleRedirect =
      resolvedIdx >= 0 &&
      Array.isArray(exp.recommendedChoiceIndices) &&
      exp.recommendedChoiceIndices.length > 0 &&
      !exp.recommendedChoiceIndices.includes(resolvedIdx);

    startGuidance({
      text: feedbackText,
      context: isGentleRedirect ? 'guide' : 'celebration',
      explicitAssetId: feedbackAssetId,
      countdownMode: 'auto_advance',
      countdownMs: AUTO_ADVANCE_DELAY_MS,
      onAutoAdvance: () => {
        void handleCompleteUnderstandStep(topic, exp, choice);
      },
    });
  };

  // Step 3 ("Thực hành") primary action: "Mình làm xong rồi nè!" -> confirms real-life action & opens Celebration Screen
  const handleCompletePracticeStep = async (
    topic: GrowthQualityTopic,
    exp: GrowthExperienceItem
  ) => {
    cancelAll();
    const note =
      exp.actionSuggestion ||
      reflectionInput.trim() ||
      `Mình đã thực hành: ${exp.title}`;
    const res = await updateGrowthExperienceStatus(
      topic.id,
      exp.id,
      'experienced',
      note,
      {
        realLifeConfirmed: true,
      }
    );

    const nextExp = getNextExperience(topic, exp);
    const praiseHeadline =
      'Yay! Bạn làm được rồi! Mình vui lắm vì bạn đã thử một việc thật ý nghĩa!';
    const feedbackDetail = toBuddyCompanionUiText(
      exp.buddyWarmFeedback || res.message
    );

    setCelebrationState({
      stepType: 'practice',
      stepTitle: exp.title,
      praiseHeadline,
      feedbackDetail,
      starsAwarded: res.starsAdded,
      nextExpId: nextExp?.id || null,
      nextStepLabel: nextExp
        ? `Tiếp tục: ${EXPERIENCE_TYPE_META[nextExp.type].label}`
        : null,
    });

    voiceService.speak(
      `${praiseHeadline} ${feedbackDetail}`,
      data.voicePreference,
      'celebration'
    );
  };

  // Step 3 ("Thực hành") or Step 4 ("Chia sẻ") secondary action: "Mình thử sau nha" / "Mình muốn thử lại"
  // CRITICAL: Never marks 'experienced' and never awards stars when child chooses retry/later!
  const handleTryLaterStep = async (
    topic: GrowthQualityTopic,
    exp: GrowthExperienceItem
  ) => {
    cancelAll();
    await updateGrowthExperienceStatus(
      topic.id,
      exp.id,
      'want_to_retry',
      exp.childResponse || 'Mình sẽ thử thực hành sau nha',
      {
        selectedChoices: selectedMultiChoices,
        emotionTag: selectedEmotionTag,
        realLifeConfirmed: false,
      }
    );
    const gentleMsg =
      'Không sao đâu! Khi nào sẵn sàng thực hành ngoài đời thực, bạn quay lại kể cho mình nghe nhé!';
    setFeedbackNotice(gentleMsg);
    voiceService.speak(gentleMsg, data.voicePreference, 'guide');
  };

  // Step 4 ("Chia sẻ") primary action: "Lưu chia sẻ của mình!" -> saves emotion & reflection and opens Celebration Screen
  const handleCompleteShareStep = async (
    topic: GrowthQualityTopic,
    exp: GrowthExperienceItem
  ) => {
    cancelAll();
    const parts: string[] = [];
    if (selectedEmotionTag) {
      parts.push(`Cảm xúc: ${selectedEmotionTag}`);
    }
    if (selectedMultiChoices.length > 0) {
      parts.push(selectedMultiChoices.join('; '));
    }
    if (reflectionInput.trim()) {
      parts.push(reflectionInput.trim());
    }
    const combinedNote =
      parts.join(' · ') ||
      exp.childResponse ||
      'Mình thấy rất vui khi chia sẻ cùng Buddy';

    const res = await updateGrowthExperienceStatus(
      topic.id,
      exp.id,
      'experienced',
      combinedNote,
      {
        selectedChoices: selectedMultiChoices,
        emotionTag: selectedEmotionTag || 'Vui vẻ 😊',
        realLifeConfirmed: true,
      }
    );

    const praiseHeadline =
      'Yay! Cảm ơn bạn đã chia sẻ cảm xúc thật đẹp cùng mình!';
    const feedbackDetail = toBuddyCompanionUiText(
      exp.buddyWarmFeedback || res.message
    );

    setCelebrationState({
      stepType: 'share',
      stepTitle: exp.title,
      praiseHeadline,
      feedbackDetail,
      starsAwarded: res.starsAdded,
      nextExpId: null,
      nextStepLabel: null,
    });

    voiceService.speak(
      `${praiseHeadline} ${feedbackDetail}`,
      data.voicePreference,
      'celebration'
    );
  };

  const getTopicStatusMeta = (topic: GrowthQualityTopic) => {
    const expCount = topic.experiences.filter(
      (e) => e.status === 'experienced'
    ).length;
    const retryCount = topic.experiences.filter(
      (e) => e.status === 'want_to_retry'
    ).length;
    const inProgCount = topic.experiences.filter(
      (e) => e.status === 'in_progress'
    ).length;
    if (expCount === topic.experiences.length && topic.experiences.length > 0) {
      return STATUS_META.experienced;
    }
    if (retryCount > 0 && expCount === 0 && inProgCount === 0) {
      return STATUS_META.want_to_retry;
    }
    if (expCount > 0 || inProgCount > 0 || retryCount > 0) {
      return STATUS_META.in_progress;
    }
    return STATUS_META.not_explored;
  };

  const totalExperiencedStages = approvedTopics.filter(
    (t) => t.experiences.filter((e) => e.status === 'experienced').length >= 2
  ).length;

  const totalExperiencedSteps = approvedTopics.reduce(
    (acc, t) =>
      acc + t.experiences.filter((e) => e.status === 'experienced').length,
    0
  );

  // Compute node coordinates on the parchment adventure map with safe horizontal margins so full titles never clip
  const positionedNodes = approvedTopics.map((topic, idx) => {
    const fallback = DEFAULT_TRAIL_COORDS[idx % DEFAULT_TRAIL_COORDS.length];
    const ySpread =
      approvedTopics.length > 8
        ? Math.round(
            88 - (idx / Math.max(1, approvedTopics.length - 1)) * 70
          )
        : topic.yPercent ?? fallback.y;
    const rawX = topic.xPercent ?? fallback.x;
    const safeX = Math.max(32, Math.min(68, rawX));
    return {
      topic,
      x: safeX,
      y: ySpread,
    };
  });

  const currentFocusTopic =
    approvedTopics.find((t) => t.id === selectedJourneyTopicId) ||
    approvedTopics.find((t) => t.isCurrentFocus) ||
    approvedTopics[0];

  const renderConciseStoryText = (rawText: string) => {
    const cleanText = toBuddyCompanionUiText(rawText);
    const MAX_PREVIEW_CHARS = 165;
    if (cleanText.length <= MAX_PREVIEW_CHARS) {
      return (
        <p className="text-[15px] sm:text-[17px] font-semibold text-[#23324D]/90 leading-[1.6]">
          {cleanText}
        </p>
      );
    }

    const previewSlice = cleanText
      .slice(0, MAX_PREVIEW_CHARS)
      .replace(/\s+\S*$/, '');
    return (
      <div className="space-y-1.5">
        <p className="text-[15px] sm:text-[17px] font-semibold text-[#23324D]/90 leading-[1.6]">
          {isPromptExpanded ? cleanText : `${previewSlice}...`}
        </p>
        <button
          type="button"
          onClick={() => setIsPromptExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1 min-h-[32px] text-xs font-kids font-extrabold text-[#3978F6] hover:underline cursor-pointer"
        >
          {isPromptExpanded ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Thu gọn</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Xem thêm</span>
            </>
          )}
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-4 pb-6">
      {/* 1. Compact Journey Header & Buddy Guide Bar */}
      <div className="rounded-[26px] bg-white border border-[#23324D]/8 p-4 shadow-[0_8px_24px_rgba(35,50,77,0.06)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FFF0C9] text-[#7A4F00] text-[11px] font-kids font-extrabold">
              <Compass className="w-3.5 h-3.5 text-amber-600" />
              <span>
                Bản đồ phiêu lưu · {data.profile.displayName}
              </span>
            </span>
            <h1 className="font-kids font-extrabold text-xl sm:text-2xl text-[#23324D] mt-1">
              Hành trình của mình
            </h1>
          </div>

          <div className="text-right shrink-0">
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-2xl bg-[#DDF5E8] text-[#188050] font-kids font-extrabold text-xs">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{totalExperiencedSteps} dấu ấn</span>
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2.5 bg-[#F7F9FD] rounded-[18px] p-2.5 border border-[#23324D]/6">
          <div className="flex items-center gap-2.5 min-w-0">
            <BuddyAvatar size="xs" isSpeaking={isSpeaking} mood="happy" />
            <p className="font-kids text-xs sm:text-sm font-bold text-[#23324D] leading-snug">
              Bạn chạm vào từng trạm trên bản đồ để cùng mình khám phá câu chuyện và thử việc tốt hôm nay nhé!
            </p>
          </div>
          {currentFocusTopic && (
            <button
              type="button"
              onClick={() => handleOpenNodePopup(currentFocusTopic)}
              className="shrink-0 px-3.5 py-2 rounded-[18px] bg-[#3978F6] hover:bg-[#2964DF] text-white font-kids font-extrabold text-xs transition-colors cursor-pointer"
            >
              Mở chặng {currentFocusTopic.stageOrder}
            </button>
          )}
        </div>
      </div>

      {/* 2. Illustrated Vintage Parchment Adventure Roadmap */}
      <section
        aria-label="Bản đồ phiêu lưu phẩm chất"
        className="rounded-[30px] bg-[#F5E6C8] border-2 border-[#C8A97E] shadow-[0_14px_36px_rgba(92,64,28,0.16)] overflow-hidden relative"
      >
        {/* Top Parchment Legend Bar */}
        <div className="bg-[#FDF6E7]/95 backdrop-blur-xs border-b border-[#C8A97E]/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 z-20 relative">
          <span className="font-kids font-extrabold text-xs sm:text-sm text-[#4A3520] flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-[#D97706]" />
            <span>Đường mòn Khám Phá ({approvedTopics.length} chặng)</span>
          </span>
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-kids font-extrabold">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#DDF5E8] text-[#188050]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#2EC27E]" />
              Đã hoàn thành
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EAF3FF] text-[#3978F6]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#3978F6]" />
              Đang khám phá
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white text-[#5C6F8C]">
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
              Chưa khám phá
            </span>
          </div>
        </div>

        {/* Scrollable / Responsive Adventure Map Canvas */}
        <div className="relative w-full h-[840px] sm:h-[900px] md:h-[940px] select-none overflow-hidden bg-gradient-to-b from-[#FAF0D7] via-[#E8F3D8] to-[#DCECC9]">
          {/* Background Illustrated Parchment Map */}
          {!mapImgError ? (
            <img
              src={VIRTUE_ADVENTURE_PARCHMENT_MAP}
              alt="Bản đồ phiêu lưu Hành trình của mình"
              loading="eager"
              decoding="async"
              onError={() => setMapImgError(true)}
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-b from-[#FDF3DC] via-[#DDF5E8] to-[#C7E9B4]" />
          )}

          {/* Subtle warm vignette for high contrast of Vietnamese node cards */}
          <div className="absolute inset-0 bg-gradient-to-b from-[#23324D]/10 via-transparent to-[#23324D]/20 pointer-events-none" />

          {/* SVG Winding Trail Connecting All Checkpoints & Treasure Chest */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none z-10"
          >
            {positionedNodes.map((node, i) => {
              const next =
                i < positionedNodes.length - 1
                  ? positionedNodes[i + 1]
                  : { x: 50, y: 7 };
              const isCompleted =
                node.topic.experiences.filter((e) => e.status === 'experienced')
                  .length === node.topic.experiences.length;
              return (
                <line
                  key={`line-${node.topic.id}`}
                  x1={node.x}
                  y1={node.y}
                  x2={next.x}
                  y2={next.y}
                  stroke={isCompleted ? '#2EC27E' : '#FFFFFF'}
                  strokeWidth="0.9"
                  strokeDasharray={isCompleted ? 'none' : '1.8 1.4'}
                  strokeLinecap="round"
                  opacity="0.92"
                />
              );
            })}
          </svg>

          {/* Destination: Glowing Treasure Chest at the Summit (y = 7%) */}
          <div
            style={{ left: '50%', top: '6.5%' }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center"
          >
            <button
              type="button"
              onClick={() => setShowTreasureModal(true)}
              className="group px-3.5 py-2 rounded-[18px] bg-gradient-to-r from-[#FFF0C9] via-[#FFE082] to-[#FFF0C9] border-2 border-amber-500 shadow-[0_8px_22px_rgba(217,119,6,0.38)] hover:scale-105 transition-all cursor-pointer flex items-center gap-2"
            >
              <span className="text-lg">🏆</span>
              <div className="text-left">
                <span className="block font-kids font-extrabold text-xs sm:text-sm text-[#6B3E00] leading-none">
                  Rương Kho Báu Phẩm Chất
                </span>
                <span className="block text-[10px] font-bold text-[#8A5A00] mt-0.5">
                  Đã mở {totalExperiencedStages}/{approvedTopics.length} chặng · Chạm để xem
                </span>
              </div>
            </button>
          </div>

          {/* Interactive JourneyNode Checkpoints along the Trail — FULL TITLES NEVER TRUNCATED */}
          {positionedNodes.map(({ topic, x, y }) => {
            const statusMeta = getTopicStatusMeta(topic);
            const experiencedCount = topic.experiences.filter(
              (e) => e.status === 'experienced'
            ).length;
            const isFocus = Boolean(topic.isCurrentFocus);

            return (
              <div
                key={topic.id}
                style={{ left: `${x}%`, top: `${y}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 z-20"
              >
                <button
                  type="button"
                  onClick={() => handleOpenNodePopup(topic)}
                  className={`group relative flex items-center gap-2.5 p-2 pr-3.5 rounded-[22px] border-2 ${statusMeta.ringColor} bg-white/96 hover:bg-white shadow-[0_8px_22px_rgba(35,50,77,0.22)] hover:scale-105 active:scale-95 transition-all cursor-pointer min-w-[186px] max-w-[235px] sm:max-w-[275px]`}
                  aria-label={`Mở chặng ${topic.stageOrder}: ${topic.title}`}
                >
                  {/* Focus Pulse Badge */}
                  {isFocus && (
                    <span className="absolute -top-2.5 left-3 px-2 py-0.5 rounded-full bg-[#3978F6] text-white font-kids font-extrabold text-[9px] shadow-2xs whitespace-nowrap">
                      Chặng mình đang khám phá
                    </span>
                  )}

                  {/* Circular Checkpoint Pin with Stage Number & Warm Storybook Illustration */}
                  <div className="relative w-12 h-12 sm:w-13 sm:h-13 rounded-full bg-[#F7F9FD] border-2 border-white shadow-xs flex items-center justify-center shrink-0 overflow-hidden">
                    <GrowthTopicIllustration
                      slug={topic.slug}
                      familyAssetId={topic.familyIllustrationAssetId}
                      title={topic.title}
                      className="w-full h-full rounded-full"
                    />
                    <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#23324D] text-white font-kids font-extrabold text-[10px] flex items-center justify-center border border-white">
                      {topic.stageOrder}
                    </span>
                  </div>

                  {/* Full Vietnamese Title (No Truncate!) & 4-Step Progress Badge */}
                  <div className="text-left min-w-0 flex-1">
                    <p className="font-kids font-extrabold text-xs sm:text-sm text-[#23324D] leading-snug whitespace-normal break-words">
                      {topic.title}
                    </p>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-kids font-extrabold ${statusMeta.bg} ${statusMeta.text}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} />
                        {statusMeta.label}
                      </span>
                      <span className="text-[10px] font-kids font-extrabold text-[#5C6F8C] tabular-nums">
                        {experiencedCount}/{topic.experiences.length}
                      </span>
                    </div>
                  </div>
                </button>
              </div>
            );
          })}

          {/* Bottom Start Banner on Map */}
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full bg-[#23324D]/90 text-white font-kids font-extrabold text-[11px] shadow-md whitespace-nowrap">
            🚩 Điểm xuất phát: Rừng Thông Ánh Sáng · Chạm trạm số 1 để bắt đầu
          </div>
        </div>
      </section>

      {/* 3. Warm Storybook Stage Cards Grid (Full Virtue Names + Warm Storybook Scene Illustrations) */}
      <section className="bg-white rounded-[26px] p-4 shadow-[0_8px_24px_rgba(35,50,77,0.06)] border border-[#23324D]/8 space-y-3.5">
        <div className="flex items-center justify-between">
          <div>
            <span className="text-[11px] font-kids font-extrabold text-[#3978F6]">
              Minh họa Warm Storybook từng phẩm chất
            </span>
            <h2 className="font-kids font-extrabold text-base sm:text-lg text-[#23324D]">
              Các chặng trên Hành trình của mình ({approvedTopics.length})
            </h2>
          </div>
          <span className="text-xs font-bold text-[#5C6F8C]">
            Chạm để khám phá
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {approvedTopics.map((topic) => {
            const statusMeta = getTopicStatusMeta(topic);
            const doneCount = topic.experiences.filter(
              (e) => e.status === 'experienced'
            ).length;
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => handleOpenNodePopup(topic)}
                className="group text-left rounded-[22px] p-2.5 bg-[#F7F9FD] hover:bg-[#EAF3FF]/65 border border-[#23324D]/8 hover:border-[#3978F6] transition-all cursor-pointer flex flex-col justify-between gap-2.5 shadow-2xs"
              >
                <div className="space-y-2">
                  <div className="relative">
                    <GrowthTopicIllustration
                      slug={topic.slug}
                      familyAssetId={topic.familyIllustrationAssetId}
                      title={topic.title}
                      variant="scene"
                      className="w-full h-28 sm:h-32 rounded-[16px]"
                    />
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-white/95 text-[#3978F6] font-kids font-extrabold text-[10px] shadow-2xs">
                      Chặng {topic.stageOrder}
                    </span>
                  </div>
                  <div className="px-0.5">
                    <h3 className="font-kids font-extrabold text-xs sm:text-sm text-[#23324D] leading-snug whitespace-normal break-words">
                      {topic.title}
                    </h3>
                    <p className="text-[11px] font-semibold text-[#5C6F8C] line-clamp-1 mt-0.5">
                      {topic.landmarkName}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1.5 px-0.5 border-t border-[#23324D]/6">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9px] font-kids font-extrabold ${statusMeta.bg} ${statusMeta.text}`}
                  >
                    {statusMeta.label}
                  </span>
                  <span className="text-[10px] font-kids font-bold text-[#5C6F8C] tabular-nums">
                    {doneCount}/{topic.experiences.length}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* =======================================================================
          FLASHCARD VIRTUE EXPERIENCE MODAL (BUDDY V2.6 PART 3)
          Modeled after the Activities Step Flashcard:
          One screen, one learning objective, one main illustration, one primary CTA.
          ======================================================================= */}
      {popupTopic && activeExperience && (
        <div
          className="fixed inset-0 z-50 bg-[#23324D]/55 backdrop-blur-[2px] flex items-end md:items-center justify-center p-0 md:p-4 animate-fadeIn"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCloseNodePopup();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={popupTopic.title}
            data-testid="journey-flashcard-dialog"
            className="w-full md:max-w-[540px] max-h-[92dvh] bg-white rounded-t-[24px] md:rounded-[24px] shadow-[0_14px_40px_rgba(35,50,77,0.22)] flex flex-col overflow-hidden"
          >
            {/* A. HEADER + B. COMPACT 4-STEP PROGRESS */}
            <div className="px-4 pt-3 pb-2.5 border-b border-[#23324D]/8 shrink-0 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleCloseNodePopup}
                  className="min-h-[44px] px-3 rounded-[16px] bg-[#F7F9FD] hover:bg-[#EAF3FF] text-[#23324D] font-kids font-extrabold text-xs inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                  aria-label="Quay lại bản đồ"
                >
                  <ChevronLeft className="w-4 h-4 text-[#3978F6]" />
                  <span>Quay lại</span>
                </button>

                <h2 className="font-kids font-extrabold text-[18px] sm:text-[20px] text-[#23324D] leading-tight truncate text-center flex-1 px-1">
                  {popupTopic.title}
                </h2>

                <button
                  type="button"
                  onClick={handleCloseNodePopup}
                  className="min-w-[44px] min-h-[44px] rounded-[16px] bg-[#F7F9FD] hover:bg-[#EAF3FF] text-[#5C6F8C] hover:text-[#23324D] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                  aria-label="Đóng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Compact 4-Step Progress Bar: Khám phá · Hiểu · Thực hành · Chia sẻ */}
              <div className="grid grid-cols-4 gap-1.5" role="tablist" aria-label="Tiến trình 4 bước">
                {popupTopic.experiences.map((exp) => {
                  const meta = EXPERIENCE_TYPE_META[exp.type];
                  const isCurrent = !celebrationState && exp.id === activeExperience.id;
                  const isDone = exp.status === 'experienced';
                  return (
                    <button
                      key={exp.id}
                      type="button"
                      role="tab"
                      aria-selected={isCurrent}
                      onClick={() => handleSelectStepTab(exp.id)}
                      className="text-left space-y-1 py-1 cursor-pointer group"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`font-kids text-[11px] font-extrabold truncate ${
                            isCurrent
                              ? 'text-[#3978F6]'
                              : isDone
                              ? 'text-[#188050]'
                              : 'text-[#5C6F8C]'
                          }`}
                        >
                          {meta.shortLabel}
                        </span>
                        {isDone && (
                          <CheckCircle2 className="w-3 h-3 text-[#2EC27E] shrink-0" />
                        )}
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[#EAF3FF] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            isDone
                              ? 'w-full bg-[#2EC27E]'
                              : isCurrent
                              ? 'w-full bg-[#3978F6]'
                              : 'w-0'
                          }`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* FLASHCARD MAIN CONTENT + STICKY ACTION FOOTER */}
            {celebrationState ? (
              <>
                <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 flex flex-col items-center text-center justify-center space-y-3.5">
                  <GrowthTopicIllustration
                    slug={popupTopic.slug}
                    familyAssetId={popupTopic.familyIllustrationAssetId}
                    title={popupTopic.title}
                    variant="scene"
                    className="w-full max-w-[320px] h-40 sm:h-44 rounded-[20px]"
                  />

                  <span className="px-3.5 py-1 rounded-full bg-[#FFF0C9] text-[#7A4F00] font-kids font-extrabold text-xs">
                    {celebrationState.starsAwarded > 0
                      ? `+${celebrationState.starsAwarded} ★ Ngôi sao của mình`
                      : 'Hoàn thành xuất sắc'}
                  </span>

                  <div className="space-y-1.5 max-w-md">
                    <h3 className="font-kids font-extrabold text-[20px] sm:text-[22px] text-[#23324D] leading-snug">
                      {celebrationState.praiseHeadline}
                    </h3>
                    <p className="text-[15px] sm:text-[16px] font-semibold text-[#5C6F8C] leading-[1.6]">
                      {celebrationState.feedbackDetail}
                    </p>
                  </div>
                </div>

                <div className="px-4 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] bg-white border-t border-[#23324D]/8 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                  {celebrationState.nextExpId && celebrationState.nextStepLabel ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          voiceService.cancel();
                          setSelectedExpId(celebrationState.nextExpId);
                          setCelebrationState(null);
                        }}
                        className="flex-1 min-h-[48px] px-5 py-3 rounded-[20px] bg-[#3978F6] hover:bg-[#2964DF] text-white font-kids font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <span>{celebrationState.nextStepLabel}</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={handleCloseNodePopup}
                        className="min-h-[44px] px-4 py-2.5 rounded-[18px] bg-[#F7F9FD] hover:bg-[#EAF3FF] text-[#23324D] font-kids font-extrabold text-xs sm:text-sm inline-flex items-center justify-center cursor-pointer"
                      >
                        Quay về bản đồ
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={handleCloseNodePopup}
                      className="w-full min-h-[48px] px-5 py-3 rounded-[20px] bg-[#2EC27E] hover:bg-[#25a86b] text-white font-kids font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Quay về bản đồ</span>
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
                  {/* C. MAIN ILLUSTRATION — Clean, no overlaid text or duplicate caption */}
                  <GrowthTopicIllustration
                    slug={popupTopic.slug}
                    familyAssetId={
                      activeExperience.familyIllustrationAssetId ||
                      popupTopic.familyIllustrationAssetId
                    }
                    title={activeExperience.title || popupTopic.title}
                    variant="scene"
                    showCaption={false}
                    className={`w-full rounded-[20px] ${
                      activeExperience.type === 'explore'
                        ? 'h-48 sm:h-56'
                        : 'h-32 sm:h-40'
                    }`}
                  />

                  {/* D. TITLE AND SINGLE REPLAY AUDIO BUTTON */}
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-kids font-extrabold text-[18px] sm:text-[21px] text-[#23324D] leading-snug min-w-0">
                      {activeExperience.type === 'understand'
                        ? 'Bạn sẽ chọn cách nào?'
                        : activeExperience.type === 'share'
                        ? 'Hôm nay bạn cảm thấy thế nào?'
                        : toBuddyCompanionUiText(activeExperience.title)}
                    </h3>

                    <button
                      type="button"
                      onClick={() => handleSpeakExperience(popupTopic, activeExperience)}
                      className={`shrink-0 inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-[18px] font-kids font-extrabold text-xs sm:text-sm transition-colors cursor-pointer ${
                        isSpeaking
                          ? 'bg-[#3978F6] text-white'
                          : 'bg-[#EAF3FF] hover:bg-[#3978F6] text-[#3978F6] hover:text-white'
                      }`}
                    >
                      <Volume2
                        className={`w-4 h-4 ${isSpeaking ? 'motion-safe:animate-pulse' : ''}`}
                      />
                      <span>
                        {guidanceState.audioErrorKind === 'autoplay_blocked'
                          ? 'Chạm để nghe'
                          : 'Nghe lại'}
                      </span>
                    </button>
                  </div>

                  {/* E. CONTENT — Single focused block per step, no nested cards or repeated text */}
                  {activeExperience.type === 'explore' && (
                    <div>{renderConciseStoryText(activeExperience.promptOrStory)}</div>
                  )}

                  {activeExperience.type === 'understand' && (
                    <div className="space-y-2.5">
                      <p className="text-[15px] sm:text-[16px] font-semibold text-[#23324D]/90 leading-[1.55]">
                        {toBuddyCompanionUiText(activeExperience.promptOrStory)}
                      </p>

                      <div className="space-y-2">
                        {(activeExperience.choices && activeExperience.choices.length > 0
                          ? activeExperience.choices
                          : [
                              'Nói lời chân thành và cư xử ấm áp với mọi người',
                              'Chủ động giúp đỡ một việc nhỏ vừa sức của mình',
                              'Chia sẻ niềm vui cùng ba mẹ và bạn bè',
                            ]
                        ).map((rawChoice, idx) => {
                          const cleanChoice = toBuddyCompanionUiText(rawChoice);
                          const isPicked =
                            selectedSingleChoice === rawChoice ||
                            selectedSingleChoice === cleanChoice;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() =>
                                handlePickUnderstandChoice(
                                  popupTopic,
                                  activeExperience,
                                  cleanChoice,
                                  idx
                                )
                              }
                              className={`w-full min-h-[52px] text-left px-3.5 py-3 rounded-[18px] border transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                                isPicked
                                  ? 'border-[#2EC27E] bg-[#DDF5E8]/65 text-[#188050]'
                                  : 'border-[#23324D]/12 bg-[#F7F9FD] text-[#23324D] hover:border-[#3978F6]/60 hover:bg-[#EAF3FF]/40'
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <span
                                  className={`w-7 h-7 rounded-full font-kids font-extrabold text-xs flex items-center justify-center shrink-0 ${
                                    isPicked
                                      ? 'bg-[#2EC27E] text-white'
                                      : 'bg-white text-[#3978F6] border border-[#23324D]/10'
                                  }`}
                                >
                                  {CHOICE_LETTERS[idx % CHOICE_LETTERS.length]}
                                </span>
                                <span className="font-kids font-bold text-[15px] leading-[1.45]">
                                  {cleanChoice}
                                </span>
                              </div>
                              {isPicked && (
                                <CheckCircle2 className="w-5 h-5 text-[#188050] shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {selectedSingleChoice &&
                        (() => {
                          const pickedIdx = (activeExperience.choices || []).findIndex(
                            (c) =>
                              c === selectedSingleChoice ||
                              toBuddyCompanionUiText(c) === selectedSingleChoice
                          );
                          const specificFeedback =
                            pickedIdx >= 0 && activeExperience.choiceFeedbacks?.[pickedIdx]
                              ? activeExperience.choiceFeedbacks[pickedIdx]
                              : activeExperience.buddyWarmFeedback ||
                                'Tuyệt vời! Lựa chọn của bạn thật ấm áp và ý nghĩa!';
                          const isGentleRedirect =
                            pickedIdx >= 0 &&
                            Array.isArray(activeExperience.recommendedChoiceIndices) &&
                            activeExperience.recommendedChoiceIndices.length > 0 &&
                            !activeExperience.recommendedChoiceIndices.includes(pickedIdx);
                          return (
                            <p
                              className={`rounded-[18px] px-3.5 py-2.5 text-[15px] font-kids font-bold leading-[1.55] animate-fadeIn ${
                                isGentleRedirect
                                  ? 'bg-[#FFF5D6] text-[#7A4F00]'
                                  : 'bg-[#DDF5E8]/70 text-[#188050]'
                              }`}
                            >
                              {toBuddyCompanionUiText(specificFeedback)}
                            </p>
                          );
                        })()}
                    </div>
                  )}

                  {activeExperience.type === 'practice' && (
                    <div className="space-y-3">
                      <p className="text-[15px] sm:text-[17px] font-semibold text-[#23324D]/90 leading-[1.6]">
                        {toBuddyCompanionUiText(
                          activeExperience.actionSuggestion || activeExperience.promptOrStory
                        )}
                      </p>

                      <div>
                        <button
                          type="button"
                          onClick={() => handlePracticeNeedHelp(activeExperience)}
                          className="min-h-[44px] px-3.5 py-2 rounded-[16px] bg-[#FFF0C9] hover:bg-[#ffe5a3] text-[#7A4F00] font-kids font-extrabold text-xs sm:text-sm inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <HelpCircle className="w-4 h-4" />
                          <span>Mình chưa hiểu</span>
                        </button>
                      </div>

                      {showPracticeHelp && (
                        <p className="rounded-[18px] bg-[#FFF9EB] px-3.5 py-2.5 text-[14px] sm:text-[15px] font-kids font-bold text-[#7A4F00] leading-[1.55]">
                          {toBuddyCompanionUiText(
                            activeExperience.promptOrStory &&
                              activeExperience.promptOrStory !== activeExperience.actionSuggestion
                              ? activeExperience.promptOrStory
                              : `Bạn chỉ cần bắt đầu nhẹ nhàng bằng việc “${
                                  activeExperience.actionSuggestion || activeExperience.title
                                }”. Nếu hôm nay chưa kịp làm, bạn có thể bấm “Mình sẽ thử sau” nhé!`
                          )}
                        </p>
                      )}
                    </div>
                  )}

                  {activeExperience.type === 'share' && (
                    <div className="space-y-3">
                      <p className="text-[15px] sm:text-[16px] font-semibold text-[#23324D]/90 leading-[1.55]">
                        {toBuddyCompanionUiText(activeExperience.promptOrStory)}
                      </p>

                      <div className="grid grid-cols-3 gap-2">
                        {EMOTION_TAGS.map((emo) => {
                          const active = selectedEmotionTag === emo.label;
                          return (
                            <button
                              key={emo.id}
                              type="button"
                              onClick={() => setSelectedEmotionTag(active ? '' : emo.label)}
                              className={`min-h-[48px] px-2 py-2 rounded-[16px] font-kids font-extrabold text-xs sm:text-sm transition-colors cursor-pointer border flex items-center justify-center gap-1.5 ${
                                active
                                  ? 'bg-[#FFF0C9] border-amber-400 text-[#7A4F00]'
                                  : 'bg-[#F7F9FD] border-[#23324D]/10 text-[#23324D] hover:border-[#3978F6]/50'
                              }`}
                            >
                              <span className="text-base">{emo.emoji}</span>
                              <span>{emo.text}</span>
                            </button>
                          );
                        })}
                      </div>

                      {activeExperience.choices && activeExperience.choices.length > 0 && (
                        <div className="space-y-1.5">
                          {activeExperience.choices.map((rawChoice, idx) => {
                            const cleanChoice = toBuddyCompanionUiText(rawChoice);
                            const isChecked =
                              selectedMultiChoices.includes(cleanChoice) ||
                              selectedMultiChoices.includes(rawChoice);
                            return (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => handleToggleMultiChoice(cleanChoice)}
                                className={`w-full min-h-[44px] text-left px-3.5 py-2.5 rounded-[16px] border font-kids font-bold text-xs sm:text-sm transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                                  isChecked
                                    ? 'border-[#3978F6] bg-[#EAF3FF]/70 text-[#23324D]'
                                    : 'border-[#23324D]/10 bg-[#F7F9FD] text-[#23324D] hover:border-[#3978F6]/40'
                                }`}
                              >
                                <span>{cleanChoice}</span>
                                {isChecked && (
                                  <CheckCircle2 className="w-4 h-4 text-[#3978F6] shrink-0" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <input
                        type="text"
                        value={reflectionInput}
                        onChange={(e) => setReflectionInput(e.target.value)}
                        placeholder="Kể thêm cho mình nghe nhé (không bắt buộc)..."
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-[16px] bg-[#F7F9FD] border border-[#23324D]/12 text-sm font-semibold text-[#23324D] focus:outline-none focus:border-[#3978F6]"
                      />
                    </div>
                  )}

                  {/* F. LIGHTWEIGHT COUNTDOWN / VOICE STATUS STRIP (No heavy boxed banner) */}
                  {(guidanceState.phase === 'LOADING_AUDIO' ||
                    guidanceState.phase === 'SPEAKING' ||
                    guidanceState.phase === 'WAITING_COUNTDOWN' ||
                    guidanceState.phase === 'PAUSED' ||
                    guidanceState.phase === 'AUDIO_ERROR') && (
                    <div
                      data-testid="journey-guidance-status-box"
                      className="pt-1 space-y-1.5"
                    >
                      {(guidanceState.phase === 'LOADING_AUDIO' ||
                        guidanceState.phase === 'SPEAKING') && (
                        <p className="text-xs font-kids font-bold text-[#3978F6] flex items-center gap-1.5">
                          <Volume2 className="w-3.5 h-3.5 shrink-0 motion-safe:animate-pulse" />
                          <span>
                            {guidanceState.phase === 'LOADING_AUDIO'
                              ? 'Đang mở giọng đọc của Buddy...'
                              : 'Buddy đang đọc hướng dẫn...'}
                          </span>
                        </p>
                      )}

                      {guidanceState.phase === 'WAITING_COUNTDOWN' && (
                        <div data-testid="journey-countdown-banner" className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-kids font-bold text-[#5C6F8C] tabular-nums">
                              {activeExperience.type === 'explore' ||
                              (activeExperience.type === 'understand' && understandFeedbackMode)
                                ? `Tự chuyển bước sau ${guidanceState.remainingSeconds} giây`
                                : `Buddy đang chờ bạn (${guidanceState.remainingSeconds} giây)`}
                            </span>
                            <button
                              type="button"
                              onClick={togglePauseCountdown}
                              data-testid="journey-pause-countdown-btn"
                              className="min-h-[36px] px-3 rounded-[14px] bg-[#EAF3FF] hover:bg-[#d8e8ff] text-[#3978F6] font-kids font-extrabold text-xs inline-flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <Pause className="w-3.5 h-3.5" />
                              <span>Tạm dừng</span>
                            </button>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-[#EAF3FF] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#3978F6] to-[#2EC27E] transition-all duration-200 motion-reduce:transition-none"
                              style={{ width: `${guidanceState.progressPercent}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {guidanceState.phase === 'PAUSED' && (
                        <div data-testid="journey-countdown-paused" className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-kids font-bold text-[#5C6F8C] tabular-nums">
                              Đang tạm dừng (còn {guidanceState.remainingSeconds} giây)
                            </span>
                            <button
                              type="button"
                              onClick={togglePauseCountdown}
                              data-testid="journey-resume-countdown-btn"
                              className="min-h-[36px] px-3 rounded-[14px] bg-[#DDF5E8] hover:bg-[#c5ecd8] text-[#188050] font-kids font-extrabold text-xs inline-flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <Play className="w-3.5 h-3.5" />
                              <span>Tiếp tục</span>
                            </button>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-[#EAF3FF] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#94A3B8] transition-all duration-200 motion-reduce:transition-none"
                              style={{ width: `${guidanceState.progressPercent}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {guidanceState.phase === 'AUDIO_ERROR' && (
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-xs font-kids font-bold text-[#5C6F8C]">
                            {guidanceState.audioErrorKind === 'autoplay_blocked'
                              ? 'Chạm nút bên cạnh để Buddy đọc cho bạn nghe nhé.'
                              : 'Chưa tải được giọng đọc bước này.'}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleSpeakExperience(popupTopic, activeExperience)}
                            className="min-h-[36px] px-3 rounded-[14px] bg-[#EAF3FF] hover:bg-[#3978F6] text-[#3978F6] hover:text-white font-kids font-extrabold text-xs inline-flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            <span>
                              {guidanceState.audioErrorKind === 'autoplay_blocked'
                                ? 'Chạm để nghe'
                                : 'Thử lại âm thanh'}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {feedbackNotice && (
                    <p className="rounded-[16px] bg-[#FFF0C9] px-3.5 py-2 text-xs font-kids font-extrabold text-[#7A4F00]">
                      {feedbackNotice}
                    </p>
                  )}
                </div>

                {/* G. ACTION BUTTON — Sticky single clear primary action */}
                <div className="px-4 py-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] bg-white border-t border-[#23324D]/8 shrink-0">
                  {activeExperience.type === 'explore' && (
                    <button
                      type="button"
                      onClick={() => handleCompleteExploreStep(popupTopic, activeExperience)}
                      className="w-full min-h-[48px] px-5 py-3 rounded-[20px] bg-[#3978F6] hover:bg-[#2964DF] text-white font-kids font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span>Tiếp tục</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}

                  {activeExperience.type === 'understand' && (
                    <button
                      type="button"
                      disabled={selectedSingleChoice === null}
                      onClick={() => handleCompleteUnderstandStep(popupTopic, activeExperience)}
                      className="w-full min-h-[48px] px-5 py-3 rounded-[20px] bg-[#3978F6] hover:bg-[#2964DF] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-kids font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                    >
                      <span>
                        {selectedSingleChoice === null
                          ? 'Chọn 1 phương án để tiếp tục'
                          : 'Tiếp tục'}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}

                  {activeExperience.type === 'practice' && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCompletePracticeStep(popupTopic, activeExperience)}
                        className="flex-1 min-h-[48px] px-5 py-3 rounded-[20px] bg-[#2EC27E] hover:bg-[#24a86b] text-white font-kids font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Mình đã làm được</span>
                        <span className="px-2 py-0.5 rounded-full bg-[#FFF0C9] text-[#8A5A00] text-xs font-extrabold">
                          +2 ★
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleTryLaterStep(popupTopic, activeExperience)}
                        className="min-h-[44px] px-4 py-2 rounded-[18px] bg-[#F7F9FD] hover:bg-[#FFF0C9]/70 text-[#5C6F8C] hover:text-[#8A5A00] font-kids font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Mình sẽ thử sau</span>
                      </button>
                    </div>
                  )}

                  {activeExperience.type === 'share' && (
                    <button
                      type="button"
                      onClick={() => handleCompleteShareStep(popupTopic, activeExperience)}
                      className="w-full min-h-[48px] px-5 py-3 rounded-[20px] bg-[#3978F6] hover:bg-[#2964DF] text-white font-kids font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Lưu chia sẻ</span>
                      <span className="px-2 py-0.5 rounded-full bg-[#FFF0C9] text-[#8A5A00] text-xs font-extrabold">
                        +1 ★
                      </span>
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Treasure Chest Summary Modal */}
      {showTreasureModal && (
        <div
          className="fixed inset-0 z-50 bg-[#23324D]/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowTreasureModal(false);
          }}
        >
          <div className="w-full max-w-md bg-gradient-to-b from-[#FFF9EB] to-white rounded-[30px] p-5 border-2 border-amber-300 shadow-2xl space-y-4 text-center">
            <div className="w-16 h-16 rounded-full bg-[#FFF0C9] mx-auto flex items-center justify-center text-3xl shadow-xs">
              🏆
            </div>
            <div>
              <span className="px-3 py-1 rounded-full bg-[#FFF0C9] text-[#8A5A00] font-kids font-extrabold text-xs">
                Đỉnh Núi Kho Báu Phẩm Chất
              </span>
              <h2 className="font-kids font-extrabold text-xl text-[#23324D] mt-2">
                Hành trang tốt đẹp của mình ({data.profile.displayName})
              </h2>
              <p className="text-xs sm:text-sm text-[#5C6F8C] mt-1">
                Bạn đã lưu lại{' '}
                <strong>{totalExperiencedSteps} dấu ấn trải nghiệm</strong> trên
                bản đồ Hành trình của mình!
              </p>
            </div>

            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowTreasureModal(false);
                  openBuddyChat();
                  sendChatMessage(
                    'Buddy ơi, mình vừa mở Rương Kho Báu Phẩm Chất trên bản đồ Hành trình!',
                    'open_journey'
                  );
                }}
                className="min-h-[44px] px-4 py-2 rounded-[18px] bg-[#3978F6] text-white font-kids font-extrabold text-xs cursor-pointer"
              >
                Khoe với Buddy
              </button>
              <button
                type="button"
                onClick={() => setShowTreasureModal(false)}
                className="min-h-[44px] px-4 py-2 rounded-[18px] bg-slate-100 text-[#23324D] font-kids font-extrabold text-xs cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
