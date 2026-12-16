import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoicePreference } from '../types/domain';
import { voiceService, type VoiceSpeakContext } from '../services/voiceService';

export const AUTO_ADVANCE_DELAY_MS = 10_000;
export const AUTO_ADVANCE_SECONDS = 10;

export type AutoGuidancePhase =
  | 'IDLE'
  | 'LOADING_AUDIO'
  | 'SPEAKING'
  | 'WAITING_COUNTDOWN'
  | 'PAUSED'
  | 'WAITING_FOR_INPUT'
  | 'HELP_MODE'
  | 'COMPLETED'
  | 'AUDIO_ERROR';

export type GuidanceCountdownMode =
  | 'auto_advance'
  | 'wait_for_input'
  | 'help'
  | 'none';

export type GuidanceAudioErrorKind = 'autoplay_blocked' | 'missing_audio' | 'muted' | null;

export interface GuidanceRunConfig {
  text: string;
  context: VoiceSpeakContext;
  explicitAssetId?: string;
  countdownMode: GuidanceCountdownMode;
  countdownMs?: number;
  /**
   * Invoked ONLY when countdownMode === 'auto_advance' and the 10-second timer
   * naturally reaches 0 after real audio playback ended.
   */
  onAutoAdvance?: () => void;
}

export interface AutoGuidanceFlowState {
  phase: AutoGuidancePhase;
  remainingMs: number;
  remainingSeconds: number;
  totalCountdownMs: number;
  progressPercent: number;
  audioErrorKind: GuidanceAudioErrorKind;
  audioErrorMessage: string | null;
  pausedReason: 'user' | 'background' | 'external' | null;
}

/**
 * BUDDY V2.5 — SHARED AUTO VOICE GUIDANCE & 10-SECOND COUNTDOWN CONTROLLER
 *
 * Architectural guarantees:
 * 1. Countdown NEVER starts while audio is loading or speaking — strictly triggers
 *    after `voiceService.speak(...)` resolves from real `HTMLAudioElement.onended`.
 * 2. Monotonic run token prevents race conditions across rapid clicks, step transitions,
 *    modal closes, or unmounts.
 * 3. `pauseCountdown` / `resumeCountdown` preserves exact remaining milliseconds.
 * 4. Automatically pauses countdown when browser tab goes hidden (`visibilitychange`)
 *    or when `externalPause` is true (e.g., 20s hand-washing helper timer).
 * 5. Strictly respects `countdownMode`:
 *    - `'auto_advance'`: counts 10..1 -> calls `onAutoAdvance()`
 *    - `'wait_for_input'`: counts 10..1 -> settles in `'WAITING_FOR_INPUT'` (NEVER auto-picks or auto-completes)
 *    - `'help'`: plays help explanation -> settles in `'HELP_MODE'` (NEVER starts countdown)
 */
export function useAutoGuidanceFlow(params: {
  voicePreference: VoicePreference;
  externalPause?: boolean;
}) {
  const { voicePreference, externalPause = false } = params;

  const voicePrefRef = useRef(voicePreference);
  voicePrefRef.current = voicePreference;
  const externalPauseRef = useRef(externalPause);
  externalPauseRef.current = externalPause;

  const [state, setState] = useState<AutoGuidanceFlowState>({
    phase: 'IDLE',
    remainingMs: AUTO_ADVANCE_DELAY_MS,
    remainingSeconds: AUTO_ADVANCE_SECONDS,
    totalCountdownMs: AUTO_ADVANCE_DELAY_MS,
    progressPercent: 0,
    audioErrorKind: null,
    audioErrorMessage: null,
    pausedReason: null,
  });

  const runTokenRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const phaseRef = useRef<AutoGuidancePhase>('IDLE');
  const remainingMsRef = useRef(AUTO_ADVANCE_DELAY_MS);
  const totalCountdownMsRef = useRef(AUTO_ADVANCE_DELAY_MS);
  const lastTickAtRef = useRef<number>(0);
  const activeModeRef = useRef<GuidanceCountdownMode>('none');
  const onAutoAdvanceRef = useRef<(() => void) | undefined>(undefined);
  const pausedReasonRef = useRef<'user' | 'background' | 'external' | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const commitState = useCallback(
    (patch: Partial<AutoGuidanceFlowState> & { phase?: AutoGuidancePhase }) => {
      if (patch.phase) {
        phaseRef.current = patch.phase;
      }
      if (patch.remainingMs !== undefined) {
        remainingMsRef.current = patch.remainingMs;
      }
      if (patch.totalCountdownMs !== undefined) {
        totalCountdownMsRef.current = patch.totalCountdownMs;
      }
      if (patch.pausedReason !== undefined) {
        pausedReasonRef.current = patch.pausedReason;
      }

      setState((prev) => {
        const nextTotal = patch.totalCountdownMs ?? prev.totalCountdownMs;
        const nextRem = patch.remainingMs ?? prev.remainingMs;
        const nextSecs = Math.max(0, Math.ceil(nextRem / 1000));
        const nextPct =
          nextTotal > 0
            ? Math.min(100, Math.max(0, Math.round(((nextTotal - nextRem) / nextTotal) * 100)))
            : 0;
        return {
          ...prev,
          ...patch,
          totalCountdownMs: nextTotal,
          remainingMs: nextRem,
          remainingSeconds: patch.remainingSeconds ?? nextSecs,
          progressPercent: patch.progressPercent ?? nextPct,
        };
      });
    },
    []
  );

  const startCountdownTicking = useCallback(
    (token: number, initialMs: number, totalMs: number) => {
      clearTimer();
      const clampedMs = Math.max(0, initialMs);
      lastTickAtRef.current = Date.now();
      commitState({
        phase: 'WAITING_COUNTDOWN',
        remainingMs: clampedMs,
        totalCountdownMs: totalMs,
        pausedReason: null,
        audioErrorKind: null,
        audioErrorMessage: null,
      });

      timerRef.current = setInterval(() => {
        if (runTokenRef.current !== token || phaseRef.current !== 'WAITING_COUNTDOWN') {
          clearTimer();
          return;
        }
        const now = Date.now();
        const elapsed = Math.max(0, now - lastTickAtRef.current);
        lastTickAtRef.current = now;
        const nextRemaining = Math.max(0, remainingMsRef.current - elapsed);

        if (nextRemaining <= 0) {
          clearTimer();
          if (activeModeRef.current === 'auto_advance') {
            commitState({
              phase: 'COMPLETED',
              remainingMs: 0,
              remainingSeconds: 0,
              progressPercent: 100,
              pausedReason: null,
            });
            const cb = onAutoAdvanceRef.current;
            onAutoAdvanceRef.current = undefined;
            cb?.();
          } else {
            commitState({
              phase: 'WAITING_FOR_INPUT',
              remainingMs: 0,
              remainingSeconds: 0,
              progressPercent: 100,
              pausedReason: null,
            });
          }
          return;
        }

        commitState({
          remainingMs: nextRemaining,
        });
      }, 150);
    },
    [clearTimer, commitState]
  );

  const pauseCountdown = useCallback(
    (reason: 'user' | 'background' | 'external' = 'user') => {
      if (phaseRef.current !== 'WAITING_COUNTDOWN') return;
      const now = Date.now();
      const elapsed = Math.max(0, now - lastTickAtRef.current);
      const savedMs = Math.max(0, remainingMsRef.current - elapsed);
      clearTimer();
      commitState({
        phase: 'PAUSED',
        remainingMs: savedMs,
        pausedReason: reason,
      });
    },
    [clearTimer, commitState]
  );

  const resumeCountdown = useCallback(() => {
    if (phaseRef.current !== 'PAUSED') return;
    const token = runTokenRef.current;
    const rem = remainingMsRef.current;
    const total = totalCountdownMsRef.current;
    if (rem <= 0) {
      if (activeModeRef.current === 'auto_advance') {
        commitState({
          phase: 'COMPLETED',
          remainingMs: 0,
          remainingSeconds: 0,
          progressPercent: 100,
          pausedReason: null,
        });
        const cb = onAutoAdvanceRef.current;
        onAutoAdvanceRef.current = undefined;
        cb?.();
      } else {
        commitState({
          phase: 'WAITING_FOR_INPUT',
          remainingMs: 0,
          remainingSeconds: 0,
          progressPercent: 100,
          pausedReason: null,
        });
      }
      return;
    }
    startCountdownTicking(token, rem, total);
  }, [commitState, startCountdownTicking]);

  const togglePauseCountdown = useCallback(() => {
    if (phaseRef.current === 'WAITING_COUNTDOWN') {
      pauseCountdown('user');
    } else if (phaseRef.current === 'PAUSED') {
      resumeCountdown();
    }
  }, [pauseCountdown, resumeCountdown]);

  const cancelAll = useCallback(
    (nextPhase: AutoGuidancePhase = 'IDLE') => {
      runTokenRef.current += 1;
      clearTimer();
      onAutoAdvanceRef.current = undefined;
      activeModeRef.current = 'none';
      voiceService.cancel();
      commitState({
        phase: nextPhase,
        remainingMs: AUTO_ADVANCE_DELAY_MS,
        remainingSeconds: AUTO_ADVANCE_SECONDS,
        totalCountdownMs: AUTO_ADVANCE_DELAY_MS,
        progressPercent: 0,
        pausedReason: null,
        audioErrorKind: null,
        audioErrorMessage: null,
      });
    },
    [clearTimer, commitState]
  );

  const startGuidance = useCallback(
    (config: GuidanceRunConfig) => {
      runTokenRef.current += 1;
      const myToken = runTokenRef.current;
      clearTimer();
      voiceService.cancel();

      const durationMs = config.countdownMs ?? AUTO_ADVANCE_DELAY_MS;
      activeModeRef.current = config.countdownMode;
      onAutoAdvanceRef.current = config.onAutoAdvance;

      commitState({
        phase: 'LOADING_AUDIO',
        remainingMs: durationMs,
        remainingSeconds: Math.ceil(durationMs / 1000),
        totalCountdownMs: durationMs,
        progressPercent: 0,
        pausedReason: null,
        audioErrorKind: null,
        audioErrorMessage: null,
      });

      const unsubscribeVoice = voiceService.subscribe((voiceSnap) => {
        if (runTokenRef.current !== myToken) return;
        if (voiceSnap.status === 'playing' && phaseRef.current === 'LOADING_AUDIO') {
          commitState({ phase: 'SPEAKING' });
        }
      });

      void (async () => {
        try {
          const pref = voicePrefRef.current;
          const res = await voiceService.speak(
            config.text,
            pref,
            config.context,
            config.explicitAssetId
          );

          unsubscribeVoice();

          if (runTokenRef.current !== myToken || res.superseded || res.cancelled) {
            return;
          }

          if (config.countdownMode === 'help') {
            commitState({
              phase: 'HELP_MODE',
              pausedReason: null,
              audioErrorKind: res.autoplayBlocked
                ? 'autoplay_blocked'
                : !res.ok && res.error !== 'MUTED'
                ? 'missing_audio'
                : null,
              audioErrorMessage: res.autoplayBlocked
                ? 'Chạm nút “Nghe lại” để Buddy đọc gợi ý nhé!'
                : !res.ok && res.error !== 'MUTED'
                ? 'Gợi ý bằng chữ đã sẵn sàng bên dưới. Bạn có thể bấm “Nghe lại” sau nhé!'
                : null,
            });
            return;
          }

          if (!res.ok) {
            if (res.autoplayBlocked) {
              commitState({
                phase: 'AUDIO_ERROR',
                audioErrorKind: 'autoplay_blocked',
                audioErrorMessage:
                  'Chạm nút “Nghe lại” để Buddy đọc hướng dẫn cho bạn nhé!',
              });
              return;
            }
            if (res.error === 'MUTED') {
              commitState({
                phase: 'WAITING_FOR_INPUT',
                audioErrorKind: 'muted',
                audioErrorMessage:
                  'Âm thanh đang tắt tiếng. Bạn vẫn có thể xem hướng dẫn và thực hiện theo nhịp của mình nhé!',
              });
              return;
            }
            commitState({
              phase: 'AUDIO_ERROR',
              audioErrorKind: 'missing_audio',
              audioErrorMessage:
                'Chưa tải được giọng Buddy cho bước này. Bạn có thể bấm “Thử lại âm thanh” hoặc tiếp tục thực hiện nhé!',
            });
            return;
          }

          // Real audio playback ended cleanly!
          if (
            config.countdownMode === 'auto_advance' ||
            config.countdownMode === 'wait_for_input'
          ) {
            if (
              (typeof document !== 'undefined' && document.hidden) ||
              externalPauseRef.current
            ) {
              commitState({
                phase: 'PAUSED',
                remainingMs: durationMs,
                totalCountdownMs: durationMs,
                pausedReason: externalPauseRef.current ? 'external' : 'background',
              });
              return;
            }
            startCountdownTicking(myToken, durationMs, durationMs);
            return;
          }

          commitState({
            phase: 'WAITING_FOR_INPUT',
            remainingMs: 0,
            remainingSeconds: 0,
          });
        } catch {
          unsubscribeVoice();
          if (runTokenRef.current !== myToken) return;
          commitState({
            phase: 'AUDIO_ERROR',
            audioErrorKind: 'missing_audio',
            audioErrorMessage:
              'Chưa tải được giọng Buddy lúc này. Bạn có thể bấm “Thử lại âm thanh” hoặc tiếp tục nhé!',
          });
        }
      })();
    },
    [clearTimer, commitState, startCountdownTicking]
  );

  // Auto-pause countdown when tab is hidden / backgrounded so steps never advance unseen
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibility = () => {
      if (document.hidden && phaseRef.current === 'WAITING_COUNTDOWN') {
        pauseCountdown('background');
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [pauseCountdown]);

  // Respect externalPause (e.g. 20s wash-hands helper timer active)
  useEffect(() => {
    if (externalPause && phaseRef.current === 'WAITING_COUNTDOWN') {
      pauseCountdown('external');
    } else if (
      !externalPause &&
      phaseRef.current === 'PAUSED' &&
      pausedReasonRef.current === 'external'
    ) {
      resumeCountdown();
    }
  }, [externalPause, pauseCountdown, resumeCountdown]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      runTokenRef.current += 1;
      clearTimer();
      onAutoAdvanceRef.current = undefined;
      voiceService.cancel();
    };
  }, [clearTimer]);

  return {
    state,
    startGuidance,
    pauseCountdown,
    resumeCountdown,
    togglePauseCountdown,
    cancelAll,
  };
}
