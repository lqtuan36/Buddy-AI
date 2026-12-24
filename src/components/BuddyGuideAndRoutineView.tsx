import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Play,
  Star,
  Calendar,
  Backpack,
  Volume2,
} from 'lucide-react';
import { useBuddy } from '../context/BuddyContext';
import {
  TaskStepCard,
  ResultCard,
  StepRunnerFlowPhase,
} from './DesignSystem';
import { BuddyAvatar } from './BuddyAvatar';
import {
  TaskStepIllustration,
  RoutinePeriodIllustration,
} from './BuddyIllustrations';
import { getTodayDateKey } from '../services/pointsPolicy';
import { voiceService } from '../services/voiceService';
import { RoutinePeriod } from '../types/domain';
import {
  AUTO_ADVANCE_DELAY_MS,
  useAutoGuidanceFlow,
} from '../hooks/useAutoGuidanceFlow';
import {
  buildActivityStepGuideScript,
  buildActivityStepHelpScript,
  getActivityStepGuideAssetId,
  getActivityStepHelpAssetId,
} from '../services/speechScriptBuilder';

const IN_PROGRESS_TASK_STORAGE_KEY = 'buddy_in_progress_task_runs_v1';

interface SavedTaskProgressDraft {
  taskId: string;
  dateKey: string;
  currentStepIndex: number;
  completedStepIds: string[];
  helpRequestedStepIds: string[];
  updatedAt: string;
}

function loadSavedTaskDraft(taskId: string, dateKey: string): SavedTaskProgressDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(IN_PROGRESS_TASK_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, SavedTaskProgressDraft>;
    const draft = map?.[taskId];
    if (!draft || draft.dateKey !== dateKey) return null;
    return draft;
  } catch {
    return null;
  }
}

function saveTaskDraft(draft: SavedTaskProgressDraft): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(IN_PROGRESS_TASK_STORAGE_KEY);
    const map: Record<string, SavedTaskProgressDraft> = raw ? JSON.parse(raw) : {};
    map[draft.taskId] = draft;
    window.localStorage.setItem(IN_PROGRESS_TASK_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function clearTaskDraft(taskId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(IN_PROGRESS_TASK_STORAGE_KEY);
    if (!raw) return;
    const map: Record<string, SavedTaskProgressDraft> = JSON.parse(raw);
    if (taskId in map) {
      delete map[taskId];
      window.localStorage.setItem(IN_PROGRESS_TASK_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Interactive Single-Task Visual Step Card Runner (Buddy V2.5 – Auto Voice Guidance + 10s Auto-Advance)
 * - Auto-speaks each step using Leda voice via shared speechScriptBuilder & explicit asset IDs.
 * - Starts 10-second countdown ONLY after real audio `ended` event.
 * - Intermediate steps auto-advance after 10s; final step waits for explicit child confirmation.
 * - Full child controls: "Nghe lại", "Mình chưa hiểu" (stops countdown + speaks detailed help),
 *   "Tạm dừng"/"Tiếp tục", "Xong bước này – Tiếp theo", and "Bước trước".
 * - Pauses 10s countdown automatically while 20s Wash-Hands helper timer or tab background is active.
 */
export const BuddyTaskStepRunner: React.FC<{
  taskId: string;
  routineId?: string;
  onBack: () => void;
}> = ({ taskId, routineId, onBack }) => {
  const {
    data,
    completeTaskStepRun,
    navigateTab,
    openSubView,
    setActiveTaskStepContext,
  } = useBuddy();
  const task = data.tasks.find((t) => t.id === taskId);
  const steps = task?.steps || [];
  const todayKey = getTodayDateKey();

  const initialDraft = React.useMemo(
    () => loadSavedTaskDraft(taskId, todayKey),
    [taskId, todayKey]
  );

  const [currentStepIndex, setCurrentStepIndex] = useState<number>(() => {
    if (!initialDraft || steps.length === 0) return 0;
    return Math.min(Math.max(0, initialDraft.currentStepIndex), steps.length - 1);
  });
  const [completedStepIds, setCompletedStepIds] = useState<string[]>(
    () => initialDraft?.completedStepIds || []
  );
  const [helpRequestedStepIds, setHelpRequestedStepIds] = useState<string[]>(
    () => initialDraft?.helpRequestedStepIds || []
  );
  const [showSimpleHint, setShowSimpleHint] = useState(false);
  const [isSubmittingStep, setIsSubmittingStep] = useState(false);
  const [washHandsTimerActive, setWashHandsTimerActive] = useState(false);
  const isSubmittingStepRef = useRef(false);

  const [completionResult, setCompletionResult] = useState<{
    done: boolean;
    awarded: boolean;
    starsAdded: number;
    message: string;
  } | null>(null);

  const currentStep = steps[currentStepIndex] || steps[0];

  const {
    state: guidanceState,
    startGuidance,
    togglePauseCountdown,
    cancelAll,
  } = useAutoGuidanceFlow({
    voicePreference: data.voicePreference,
    externalPause: washHandsTimerActive,
  });

  // Sync current step context for Floating Buddy AI Assistant
  useEffect(() => {
    if (!task || completionResult?.done) {
      setActiveTaskStepContext(null);
      return;
    }
    setActiveTaskStepContext({
      taskId: task.id,
      stepIndex: currentStepIndex,
    });
    return () => {
      setActiveTaskStepContext(null);
    };
  }, [task, currentStepIndex, completionResult?.done, setActiveTaskStepContext]);

  // Persist mid-task step progress whenever step or completedStepIds updates (never marks completed)
  useEffect(() => {
    if (!task || completionResult?.done) return;
    if (currentStepIndex > 0 || completedStepIds.length > 0 || helpRequestedStepIds.length > 0) {
      saveTaskDraft({
        taskId: task.id,
        dateKey: todayKey,
        currentStepIndex,
        completedStepIds,
        helpRequestedStepIds,
        updatedAt: new Date().toISOString(),
      });
    }
  }, [
    task,
    todayKey,
    currentStepIndex,
    completedStepIds,
    helpRequestedStepIds,
    completionResult?.done,
  ]);

  const runCurrentStepGuidance = useCallback(
    (stepIdx: number, targetStep: (typeof steps)[number], taskObj: NonNullable<typeof task>) => {
      const isFinal = stepIdx >= taskObj.steps.length - 1;
      const script = buildActivityStepGuideScript(targetStep);
      const assetId = getActivityStepGuideAssetId(taskObj.id, targetStep.stepNumber);

      startGuidance({
        text: script,
        context: 'guide',
        explicitAssetId: assetId,
        countdownMode: isFinal ? 'wait_for_input' : 'auto_advance',
        countdownMs: AUTO_ADVANCE_DELAY_MS,
        onAutoAdvance: isFinal
          ? undefined
          : () => {
              setCompletedStepIds((prev) =>
                prev.includes(targetStep.id) ? prev : [...prev, targetStep.id]
              );
              setShowSimpleHint(false);
              setCurrentStepIndex((idx) =>
                idx === stepIdx && idx < taskObj.steps.length - 1 ? idx + 1 : idx
              );
            },
      });
    },
    [startGuidance]
  );

  const taskRef = useRef(task);
  taskRef.current = task;
  const currentStepRef = useRef(currentStep);
  currentStepRef.current = currentStep;
  const activeTaskId = task?.id;
  const activeStepId = currentStep?.id;

  // Auto-speak step guidance & start 10-second countdown after real audio ends
  useEffect(() => {
    const activeTask = taskRef.current;
    const activeStep = currentStepRef.current;
    if (!activeTask || !activeStep || completionResult?.done) return;
    setShowSimpleHint(false);
    runCurrentStepGuidance(currentStepIndex, activeStep, activeTask);

    return () => {
      cancelAll();
    };
  }, [
    currentStepIndex,
    activeTaskId,
    activeStepId,
    completionResult?.done,
    runCurrentStepGuidance,
    cancelAll,
  ]);

  if (!task || !currentStep) {
    return (
      <div className="rounded-[24px] bg-white p-6 text-center space-y-4">
        <p className="font-kids font-bold text-lg">Không tìm thấy nhiệm vụ này.</p>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-5 py-2 rounded-[18px] bg-[#3978F6] text-white font-bold cursor-pointer"
        >
          Quay lại
        </button>
      </div>
    );
  }

  const isCurrentStepDone = completedStepIds.includes(currentStep.id);
  const isFinalStep = currentStepIndex >= steps.length - 1;

  // Map shared AutoGuidancePhase -> TaskStepCard StepRunnerFlowPhase
  const mappedFlowPhase: StepRunnerFlowPhase = (() => {
    if (showSimpleHint && guidanceState.phase === 'HELP_MODE') return 'help_paused';
    switch (guidanceState.phase) {
      case 'LOADING_AUDIO':
        return 'loading_audio';
      case 'SPEAKING':
        return 'speaking';
      case 'WAITING_COUNTDOWN':
        return 'waiting_countdown';
      case 'PAUSED':
        return 'paused';
      case 'HELP_MODE':
        return 'help_paused';
      case 'AUDIO_ERROR':
        return guidanceState.audioErrorKind === 'autoplay_blocked'
          ? 'paused_blocked'
          : 'audio_error';
      case 'WAITING_FOR_INPUT':
      case 'COMPLETED':
      case 'IDLE':
      default:
        return isFinalStep ? 'ready_final' : 'ready';
    }
  })();

  // "Nghe lại": unlock audio synchronously from user gesture, stop countdown, replay & restart 10s
  const handleListenCurrentStep = () => {
    if (isSubmittingStepRef.current || completionResult?.done) return;
    voiceService.unlockAudioFromUserGesture();
    setShowSimpleHint(false);
    runCurrentStepGuidance(currentStepIndex, currentStep, task);
  };

  // "Mình chưa hiểu": cancel countdown immediately, show visual HelpCard, speak distinct help script, NEVER auto-advance
  const handleNeedHelp = () => {
    if (isSubmittingStepRef.current || completionResult?.done) return;
    voiceService.unlockAudioFromUserGesture();
    setShowSimpleHint(true);
    if (!helpRequestedStepIds.includes(currentStep.id)) {
      setHelpRequestedStepIds((prev) => [...prev, currentStep.id]);
    }
    startGuidance({
      text: buildActivityStepHelpScript(currentStep),
      context: 'help',
      explicitAssetId: getActivityStepHelpAssetId(task.id, currentStep.stepNumber),
      countdownMode: 'help',
    });
  };

  // "Mình hiểu rồi, làm tiếp thôi!" on HelpCard: close HelpCard & replay step or let child continue calmly
  const handleResumeFromHelp = () => {
    if (isSubmittingStepRef.current || completionResult?.done) return;
    voiceService.unlockAudioFromUserGesture();
    setShowSimpleHint(false);
    runCurrentStepGuidance(currentStepIndex, currentStep, task);
  };

  // "Bước trước": cancel countdown & audio cleanly, move to previous step (which auto-speaks & restarts 10s)
  const handlePrevStep = () => {
    if (currentStepIndex <= 0 || isSubmittingStepRef.current || completionResult?.done) {
      return;
    }
    cancelAll();
    voiceService.unlockAudioFromUserGesture();
    setShowSimpleHint(false);
    setCurrentStepIndex((idx) => Math.max(0, idx - 1));
  };

  // Explicit child confirmation for current step:
  // - Intermediate step ("Xong bước này – Tiếp theo"): cancels countdown, advances immediately
  // - Final step ("Mình làm xong rồi!"): records all completed steps, calls completeTaskStepRun() ONCE, clears draft
  const handleConfirmCurrentStep = async () => {
    if (isSubmittingStepRef.current || completionResult?.done) {
      return;
    }

    cancelAll();
    voiceService.unlockAudioFromUserGesture();

    const updatedStepIds = completedStepIds.includes(currentStep.id)
      ? completedStepIds
      : [...completedStepIds, currentStep.id];

    if (currentStepIndex < steps.length - 1) {
      setCompletedStepIds(updatedStepIds);
      setShowSimpleHint(false);
      setCurrentStepIndex(currentStepIndex + 1);
      return;
    }

    isSubmittingStepRef.current = true;
    setIsSubmittingStep(true);

    try {
      const allStepIds = Array.from(
        new Set([...updatedStepIds, ...steps.map((s) => s.id)])
      );
      setCompletedStepIds(allStepIds);
      setShowSimpleHint(false);
      clearTaskDraft(task.id);

      const result = await completeTaskStepRun(
        task.id,
        allStepIds,
        helpRequestedStepIds,
        routineId
      );
      setCompletionResult({
        done: true,
        awarded: result.awarded,
        starsAdded: result.starsAdded,
        message: result.message,
      });
    } finally {
      isSubmittingStepRef.current = false;
      setIsSubmittingStep(false);
    }
  };

  const handleLeaveRunner = (action: () => void) => {
    cancelAll();
    action();
  };

  // Render Visual ResultCard when task is completed
  if (completionResult?.done) {
    return (
      <div className="pb-6">
        <ResultCard
          task={task}
          childName={data.profile.displayName}
          characterVariant={data.profile.characterVariant}
          awarded={completionResult.awarded}
          starsAdded={completionResult.starsAdded}
          message={completionResult.message}
          onReplayPraise={() =>
            voiceService.speak(
              completionResult.message,
              data.voicePreference,
              'celebration'
            )
          }
          onOpenMonthlyTracker={() =>
            handleLeaveRunner(() =>
              openSubView({ type: 'monthly-tracker', filterTaskId: task.id })
            )
          }
          onGoHome={() => handleLeaveRunner(() => navigateTab('home'))}
          onMoreActivities={() => handleLeaveRunner(onBack)}
        />
      </div>
    );
  }

  const isWashHandsStepTwo =
    task.id === 'task-wash-hands' && currentStep.stepNumber === 2;

  return (
    <div className="space-y-4 pb-6">
      {/* Compact Top Header (leaves room on top-right for compact Floating Buddy pill) */}
      <div className="flex items-center justify-between gap-3 pr-16 sm:pr-0">
        <button
          type="button"
          onClick={() => handleLeaveRunner(onBack)}
          className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-[18px] bg-white hover:bg-[#EAF3FF] border border-[#23324D]/8 text-xs sm:text-sm font-kids font-bold text-[#23324D] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại</span>
        </button>

        <div className="text-right min-w-0">
          <h1 className="font-kids text-sm sm:text-lg font-extrabold text-[#23324D] truncate">
            {task.title}
          </h1>
          <p className="text-[11px] font-kids font-extrabold text-amber-600">
            Thưởng +{task.starReward} ★ · {steps.length} bước
          </p>
        </div>
      </div>

      {/* Visual StepCard (Auto Voice Guidance + 10s Countdown After Audio Ended) */}
      <TaskStepCard
        step={currentStep}
        stepIndex={currentStepIndex}
        totalSteps={steps.length}
        completedCount={completedStepIds.length}
        isStepCompleted={isCurrentStepDone}
        isSubmitting={isSubmittingStep}
        showSimpleHint={showSimpleHint}
        flowPhase={mappedFlowPhase}
        countdownSeconds={guidanceState.remainingSeconds}
        countdownProgressPercent={guidanceState.progressPercent}
        audioErrorMessage={guidanceState.audioErrorMessage}
        pausedReason={guidanceState.pausedReason}
        enableWashHandsHelperTimer={isWashHandsStepTwo}
        onWashHandsTimerActiveChange={setWashHandsTimerActive}
        onCompleteStep={handleConfirmCurrentStep}
        onNeedHelp={handleNeedHelp}
        onRepeatAudio={handleListenCurrentStep}
        onTogglePauseCountdown={togglePauseCountdown}
        onPrevStep={handlePrevStep}
        onResumeFromHelp={handleResumeFromHelp}
      />
    </div>
  );
};

/**
 * TAB HOẠT ĐỘNG – VISUAL DAILY ADVENTURES & WARM STORYBOOK TASK CARDS (v1.4)
 */
export const BuddyActivitiesView: React.FC = () => {
  const {
    data,
    starSummary,
    schoolPrepReminder,
    speakSchoolPrepReminder,
    openSubView,
    toggleRoutineDirectCheckin,
  } = useBuddy();
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);

  const todayKey = getTodayDateKey();
  const approvedTasks = data.tasks.filter((t) => t.approvalStatus === 'approved');
  const approvedRoutines = data.routines.filter((r) => r.approvedByParent);

  const completedRoutinesCount = approvedRoutines.filter((r) =>
    r.completedDates.includes(todayKey)
  ).length;
  const totalRoutinesCount = Math.max(1, approvedRoutines.length);
  const progressPercent = Math.min(
    100,
    Math.round((completedRoutinesCount / totalRoutinesCount) * 100)
  );

  // Pick next uncompleted routine's linked task, or Chuẩn bị cặp sách
  const nextPendingRoutine = approvedRoutines.find(
    (r) => !r.completedDates.includes(todayKey)
  );
  const featuredTask =
    approvedTasks.find((t) => t.id === nextPendingRoutine?.linkedTaskId) ||
    approvedTasks.find(
      (t) =>
        !data.starLedger.some(
          (tx) =>
            tx.dateKey === todayKey &&
            tx.sourceType === 'task_completion' &&
            tx.sourceId === t.id
        )
    ) ||
    approvedTasks[0];

  const periods: Array<{
    key: RoutinePeriod;
    label: string;
    subtitle: string;
    timeRange: string;
    bgClass: string;
    badgeClass: string;
  }> = [
    {
      key: 'morning',
      label: 'Buổi sáng năng lượng',
      subtitle: 'Khởi đầu ngày mới tươi vui',
      timeRange: '06:30 – 08:00',
      bgClass: 'bg-[#FFF0C9]/70',
      badgeClass: 'bg-white text-amber-800',
    },
    {
      key: 'after_school',
      label: 'Sau giờ học',
      subtitle: 'Góc học tập & đồ chơi ngăn nắp',
      timeRange: '16:30 – 18:30',
      bgClass: 'bg-[#FFE4D8]/70',
      badgeClass: 'bg-white text-rose-800',
    },
    {
      key: 'evening',
      label: 'Buổi tối ấm áp',
      subtitle: 'Sẵn sàng cho ngày mai & nghe truyện',
      timeRange: '19:30 – 21:00',
      bgClass: 'bg-[#EDE7FF]/75',
      badgeClass: 'bg-white text-indigo-800',
    },
  ];

  const handleToggleRoutine = async (routineId: string) => {
    const res = await toggleRoutineDirectCheckin(routineId);
    setFeedbackToast(res.message);
    window.setTimeout(() => setFeedbackToast(null), 3500);
  };

  return (
    <div className="space-y-5 pb-6">
      {/* 1. Header & Việc hôm nay */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <div>
          <p className="text-xs font-kids font-extrabold text-[#3978F6]">
            Khám phá bằng thẻ hình minh họa ấm áp
          </p>
          <h1 className="font-kids text-2xl font-extrabold text-[#23324D]">
            Việc hôm nay của mình
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openSubView({ type: 'monthly-tracker' })}
            className="min-h-[40px] px-3 py-1.5 rounded-[18px] bg-[#DDF5E8] hover:bg-[#c8ecd8] text-emerald-950 font-kids font-extrabold text-xs inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
            title="Bảng theo dõi hoạt động tháng"
          >
            <Calendar className="w-3.5 h-3.5 text-emerald-700" />
            <span>Lịch tháng</span>
          </button>

          <button
            type="button"
            onClick={() => openSubView({ type: 'stars-detail' })}
            className="min-h-[40px] px-3.5 py-1.5 rounded-[18px] bg-[#FFF0C9] hover:bg-[#ffe5a3] text-[#23324D] font-kids font-extrabold text-sm inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
          >
            <Star className="w-4 h-4 text-amber-500 fill-amber-400" />
            <span className="tabular-nums">{starSummary.monthlyStars}</span>
          </button>
        </div>
      </div>

      {feedbackToast && (
        <div className="rounded-[20px] bg-[#DDF5E8] border border-emerald-400/50 px-4 py-3 text-xs sm:text-sm font-kids font-bold text-[#23324D] flex items-center justify-between gap-2 shadow-2xs">
          <span>{feedbackToast}</span>
          <button
            type="button"
            onClick={() => setFeedbackToast(null)}
            className="text-xs underline shrink-0 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Visual Progress Hero */}
      <section className="rounded-[28px] bg-gradient-to-r from-[#DDF5E8] via-[#EAF3FF] to-[#FFF0C9] border border-[#3978F6]/12 p-4 sm:p-5 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BuddyAvatar size="sm" mood="happy" />
            <div>
              <span className="text-[11px] font-kids font-extrabold text-[#3978F6]">
                Hành trình hôm nay
              </span>
              <h2 className="font-kids text-lg sm:text-xl font-extrabold text-[#23324D]">
                Đã xong {completedRoutinesCount}/{approvedRoutines.length} hoạt động
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={() => openSubView({ type: 'monthly-tracker' })}
            className="px-3 py-1.5 rounded-[18px] bg-white hover:bg-[#EAF3FF] font-kids font-extrabold text-xs text-[#3978F6] shadow-2xs tabular-nums cursor-pointer"
          >
            Xem lịch tháng →
          </button>
        </div>

        <div className="w-full h-3.5 rounded-full bg-white/85 overflow-hidden p-0.5">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#3978F6] to-emerald-500 transition-all duration-300"
            style={{ width: `${Math.max(10, progressPercent)}%` }}
          />
        </div>
      </section>

      {/* School Schedule Prep Reminder Banner in Activities */}
      {schoolPrepReminder && (
        <section className="rounded-[24px] bg-[#FFF0C9]/85 border border-amber-300/80 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Backpack className="w-4 h-4 text-[#3978F6]" />
              <span className="font-kids font-extrabold text-sm text-[#23324D]">
                Chuẩn bị sách vở cho {schoolPrepReminder.tomorrowDayLabel} (Nhắc {schoolPrepReminder.prepTime})
              </span>
            </div>
            <button
              type="button"
              onClick={speakSchoolPrepReminder}
              className="min-h-[32px] px-2.5 py-1 rounded-[18px] bg-white text-[#3978F6] font-kids font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Nghe</span>
            </button>
          </div>
          <p className="text-xs text-[#23324D]/85">
            <strong>Môn học:</strong> {schoolPrepReminder.subjects.join(', ')} ·{' '}
            <strong>Đồ dùng:</strong> {schoolPrepReminder.supplies.join(', ')}
          </p>
        </section>
      )}

      {/* 2. Featured Task (Large Image Card + Mini Step Preview Strip) */}
      {featuredTask && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-kids font-extrabold text-[#3978F6]">
              ★ Nhiệm vụ nổi bật tiếp theo
            </span>
            {nextPendingRoutine && (
              <span className="text-xs font-kids font-bold text-[#23324D]/65 tabular-nums">
                Hẹn lúc {nextPendingRoutine.dueTime}
              </span>
            )}
          </div>

          <div className="rounded-[30px] bg-white border border-[#3978F6]/15 p-4 sm:p-5 shadow-[0_12px_32px_rgba(57,120,246,0.08)] space-y-4">
            {/* Large Warm Storybook Action Scene */}
            <div className="relative">
              <TaskStepIllustration
                illustrationKey={featuredTask.coverIllustration}
                variant="cover"
                className="w-full h-52 sm:h-60 rounded-[24px]"
                showActionCaption
              />
              <div className="absolute top-3 left-3 flex items-center gap-1.5">
                <span className="px-3 py-1 rounded-xl bg-white/95 text-[#23324D] font-kids font-extrabold text-xs shadow-2xs">
                  {featuredTask.steps.length} bước cảnh
                </span>
                <span className="px-3 py-1 rounded-xl bg-[#FFF0C9] text-amber-900 font-kids font-extrabold text-xs shadow-2xs">
                  +{featuredTask.starReward} ★
                </span>
              </div>
            </div>

            <div className="space-y-1">
              <h3 className="font-kids text-xl font-extrabold text-[#23324D]">
                {featuredTask.title}
              </h3>
              <p className="text-xs sm:text-sm text-[#23324D]/75 leading-relaxed">
                {featuredTask.subtitle}
              </p>
            </div>

            {/* Visual Step Preview Strip (supports all 5 steps of Chuẩn bị cặp sách) */}
            <div
              className={`grid gap-2 ${
                featuredTask.steps.length >= 5 ? 'grid-cols-5' : 'grid-cols-4'
              }`}
            >
              {featuredTask.steps.slice(0, 5).map((st, idx) => (
                <div
                  key={st.id}
                  className="rounded-2xl bg-[#F7F9FD] p-1.5 border border-[#23324D]/6 text-center"
                >
                  <TaskStepIllustration
                    illustrationKey={st.illustrationKey}
                    className="w-full h-14 rounded-xl p-0.5"
                  />
                  <span className="block text-[10px] font-kids font-extrabold text-[#23324D]/75 mt-1 truncate">
                    Bước {idx + 1}
                  </span>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                openSubView({
                  type: 'guide-task',
                  taskId: featuredTask.id,
                  routineId: nextPendingRoutine?.id,
                })
              }
              className="w-full min-h-[52px] px-6 py-3 rounded-[18px] bg-[#3978F6] hover:bg-[#2964DF] text-white font-kids font-extrabold text-base shadow-[0_8px_20px_rgba(57,120,246,0.25)] inline-flex items-center justify-center gap-2 transition-transform active:scale-[0.98] cursor-pointer"
            >
              <Play className="w-5 h-5 fill-white" />
              <span>Bắt đầu theo thẻ hình</span>
            </button>
          </div>
        </section>
      )}

      {/* 3. Hoạt động theo buổi (Visual Period Cards with Large Warm Storybook Scenes) */}
      <section className="space-y-3">
        <h2 className="font-kids text-lg font-extrabold text-[#23324D] px-1">
          Hoạt động theo buổi
        </h2>

        <div className="space-y-4">
          {periods.map((period) => {
            const periodRoutines = approvedRoutines.filter((r) => r.period === period.key);
            const doneInPeriod = periodRoutines.filter((r) =>
              r.completedDates.includes(todayKey)
            ).length;

            return (
              <div
                key={period.key}
                className={`rounded-[28px] ${period.bgClass} border border-[#23324D]/8 p-4 sm:p-5 space-y-3.5`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <RoutinePeriodIllustration
                      period={period.key}
                      className="w-15 h-15 shrink-0 shadow-2xs"
                    />
                    <div>
                      <h3 className="font-kids text-base sm:text-lg font-extrabold text-[#23324D]">
                        {period.label}
                      </h3>
                      <p className="text-xs text-[#23324D]/70">
                        {period.subtitle} · <span className="tabular-nums">{period.timeRange}</span>
                      </p>
                    </div>
                  </div>

                  <span
                    className={`px-3 py-1 rounded-xl text-xs font-kids font-extrabold tabular-nums shadow-2xs ${period.badgeClass}`}
                  >
                    {doneInPeriod}/{periodRoutines.length}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {periodRoutines.map((routine) => {
                    const isDone = routine.completedDates.includes(todayKey);
                    const linkedTask = approvedTasks.find((t) => t.id === routine.linkedTaskId);

                    return (
                      <div
                        key={routine.id}
                        className="rounded-[24px] bg-white border border-[#23324D]/8 p-3 sm:p-3.5 flex items-center justify-between gap-3 shadow-2xs"
                      >
                        <div
                          onClick={() => {
                            if (linkedTask) {
                              openSubView({
                                type: 'guide-task',
                                taskId: linkedTask.id,
                                routineId: routine.id,
                              });
                            } else {
                              handleToggleRoutine(routine.id);
                            }
                          }}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              if (linkedTask) {
                                openSubView({
                                  type: 'guide-task',
                                  taskId: linkedTask.id,
                                  routineId: routine.id,
                                });
                              } else {
                                handleToggleRoutine(routine.id);
                              }
                            }
                          }}
                          className="flex items-center gap-3.5 min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="w-20 h-20 sm:w-22 sm:h-22 shrink-0">
                            <TaskStepIllustration
                              illustrationKey={
                                linkedTask?.coverIllustration || 'check-list'
                              }
                              className="w-full h-full rounded-[18px]"
                            />
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[11px] font-kids font-extrabold text-[#3978F6] tabular-nums">
                              <span>{routine.dueTime}</span>
                              {isDone && (
                                <span className="text-emerald-700">
                                  · ✓ Đã hoàn thành
                                </span>
                              )}
                            </div>
                            <h4
                              className={`font-kids text-sm sm:text-base font-extrabold leading-snug mt-0.5 ${
                                isDone ? 'text-[#23324D]/60' : 'text-[#23324D]'
                              }`}
                            >
                              {routine.title}
                            </h4>
                            {linkedTask && (
                              <p className="text-[11px] text-[#23324D]/65 mt-0.5">
                                {linkedTask.steps.length} bước cảnh hướng dẫn · +{linkedTask.starReward} ★
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {linkedTask && (
                            <button
                              type="button"
                              onClick={() =>
                                openSubView({
                                  type: 'guide-task',
                                  taskId: linkedTask.id,
                                  routineId: routine.id,
                                })
                              }
                              className="min-h-[40px] px-3.5 py-1.5 rounded-[18px] bg-[#EAF3FF] hover:bg-[#3978F6] text-[#3978F6] hover:text-white font-kids font-extrabold text-xs transition-colors cursor-pointer"
                            >
                              Mở thẻ
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleToggleRoutine(routine.id)}
                            className={`w-10 h-10 rounded-[18px] flex items-center justify-center transition-colors cursor-pointer ${
                              isDone
                                ? 'bg-emerald-500 text-white'
                                : 'bg-[#F7F9FD] hover:bg-[#DDF5E8] text-[#23324D]/45 hover:text-emerald-700'
                            }`}
                            title={isDone ? 'Đã hoàn thành hôm nay' : 'Đánh dấu hoàn thành'}
                          >
                            <CheckCircle2 className="w-5 h-5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
