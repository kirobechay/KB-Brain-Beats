import { clampSleepFadeMs, scheduleSleepFade } from './mixer';

export const MIN_FOCUS_MS = 5 * 60 * 1000;
const MAX_CATCHUP = 800;

export interface PomodoroConfig {
  workMs: number;
  shortBreakMs: number;
  longBreakMs: number;
  /** Long break after every N completed work blocks. */
  longEvery: number;
  autoAdvance: boolean;
}

export const PRESET_25_5: PomodoroConfig = {
  workMs: 25 * 60_000,
  shortBreakMs: 5 * 60_000,
  longBreakMs: 15 * 60_000,
  longEvery: 4,
  autoAdvance: true,
};

export const PRESET_50_10: PomodoroConfig = {
  workMs: 50 * 60_000,
  shortBreakMs: 10 * 60_000,
  longBreakMs: 20 * 60_000,
  longEvery: 4,
  autoAdvance: true,
};

export const PRESET_90_15: PomodoroConfig = {
  workMs: 90 * 60_000,
  shortBreakMs: 15 * 60_000,
  longBreakMs: 30 * 60_000,
  longEvery: 4,
  autoAdvance: true,
};

export type Phase = 'idle' | 'work' | 'shortBreak' | 'longBreak' | 'sleep';
export type TimerKind = 'idle' | 'pomodoro' | 'endless' | 'sleep';

export interface TimerState {
  kind: TimerKind;
  phase: Phase;
  running: boolean;
  /** Epoch ms when the current phase ends. Null when idle, paused, or endless. */
  endsAt: number | null;
  phaseStartedAt: number | null;
  pausedRemainingMs: number | null;
  config: PomodoroConfig;
  completedWorkBlocks: number;
  sleepFadeMs: number;
  fadeAt: number | null;
  fadeConsumed: boolean;
  committedFocusMs: number;
  /** Focus accumulated on an endless timer across pauses. */
  endlessBankedMs: number;
  sleepAnchor: 'duration' | 'end-of-track' | null;
}

export interface SessionLog {
  focusMs: number;
  startedAt: number;
  endedAt: number;
  completed: boolean;
}

export type TimerEffect =
  | { type: 'phase'; at: number; phase: Phase }
  | { type: 'chime'; at: number }
  | { type: 'session'; at: number; session: SessionLog }
  | { type: 'sleep-fade'; at: number; fadeMs: number }
  | { type: 'sleep-done'; at: number };

export interface TimerStep {
  state: TimerState;
  effects: TimerEffect[];
}

export function initialTimer(config: PomodoroConfig = PRESET_25_5): TimerState {
  return {
    kind: 'idle',
    phase: 'idle',
    running: false,
    endsAt: null,
    phaseStartedAt: null,
    pausedRemainingMs: null,
    config: { ...config },
    completedWorkBlocks: 0,
    sleepFadeMs: 45_000,
    fadeAt: null,
    fadeConsumed: false,
    committedFocusMs: 0,
    endlessBankedMs: 0,
    sleepAnchor: null,
  };
}

/** Remaining time. Null means an open-ended phase (endless). */
export function remainingMs(state: TimerState, now: number): number | null {
  if (state.kind === 'endless') return null;
  if (!state.running) return state.pausedRemainingMs;
  if (state.endsAt == null) return state.kind === 'sleep' ? null : state.pausedRemainingMs;
  return Math.max(0, state.endsAt - now);
}

export function elapsedFocusMs(state: TimerState, now: number): number {
  if (state.kind === 'endless') {
    const live = state.running && state.phaseStartedAt != null ? Math.max(0, now - state.phaseStartedAt) : 0;
    return state.endlessBankedMs + live;
  }
  if (state.phase !== 'work') return state.committedFocusMs;
  if (state.running && state.phaseStartedAt != null) {
    return state.committedFocusMs + Math.max(0, now - state.phaseStartedAt);
  }
  if (!state.running && state.pausedRemainingMs != null) {
    return state.committedFocusMs + Math.max(0, state.config.workMs - state.pausedRemainingMs);
  }
  return state.committedFocusMs;
}

function phaseDuration(config: PomodoroConfig, phase: Phase): number {
  if (phase === 'work') return config.workMs;
  if (phase === 'shortBreak') return config.shortBreakMs;
  if (phase === 'longBreak') return config.longBreakMs;
  return 0;
}

function afterWork(state: TimerState): Phase {
  const long = state.config.longEvery > 0 && state.completedWorkBlocks % state.config.longEvery === 0;
  return long ? 'longBreak' : 'shortBreak';
}

export function startPomodoro(state: TimerState, now: number, config?: PomodoroConfig): TimerStep {
  const cfg = config ? { ...config } : { ...state.config };
  return {
    state: {
      ...initialTimer(cfg),
      kind: 'pomodoro',
      phase: 'work',
      running: true,
      endsAt: now + cfg.workMs,
      phaseStartedAt: now,
      config: cfg,
    },
    effects: [{ type: 'phase', at: now, phase: 'work' }],
  };
}

export function startEndless(state: TimerState, now: number): TimerStep {
  return {
    state: {
      ...initialTimer(state.config),
      kind: 'endless',
      phase: 'work',
      running: true,
      endsAt: null,
      phaseStartedAt: now,
    },
    effects: [{ type: 'phase', at: now, phase: 'work' }],
  };
}

export function startSleep(state: TimerState, now: number, durationMs: number, fadeMs = state.sleepFadeMs): TimerStep {
  const endsAt = now + Math.max(0, durationMs);
  const planned = scheduleSleepFade(now, endsAt, fadeMs);
  return {
    state: {
      ...initialTimer(state.config),
      kind: 'sleep',
      phase: 'sleep',
      running: true,
      endsAt,
      phaseStartedAt: now,
      sleepFadeMs: planned.fadeMs || clampSleepFadeMs(fadeMs),
      fadeAt: planned.fadeAt,
      fadeConsumed: false,
      sleepAnchor: 'duration',
    },
    effects: [{ type: 'phase', at: now, phase: 'sleep' }],
  };
}

/** Arm a sleep timer that ends when the current track ends. */
export function armSleepToTrackEnd(state: TimerState, now: number, trackEndsAt: number, fadeMs = state.sleepFadeMs): TimerState {
  const endsAt = Math.max(now, trackEndsAt);
  const planned = scheduleSleepFade(now, endsAt, fadeMs);
  return {
    ...state,
    kind: 'sleep',
    phase: 'sleep',
    running: true,
    endsAt,
    phaseStartedAt: state.phaseStartedAt ?? now,
    pausedRemainingMs: null,
    sleepFadeMs: clampSleepFadeMs(fadeMs),
    fadeAt: planned.fadeAt,
    fadeConsumed: now >= planned.fadeAt,
    sleepAnchor: 'end-of-track',
  };
}

export function pauseTimer(state: TimerState, now: number): TimerState {
  if (!state.running) return state;
  if (state.kind === 'endless') {
    const live = state.phaseStartedAt != null ? Math.max(0, now - state.phaseStartedAt) : 0;
    return {
      ...state,
      running: false,
      endsAt: null,
      phaseStartedAt: null,
      endlessBankedMs: state.endlessBankedMs + live,
      pausedRemainingMs: null,
    };
  }
  const rem = state.endsAt != null ? Math.max(0, state.endsAt - now) : 0;
  return {
    ...state,
    running: false,
    endsAt: null,
    pausedRemainingMs: rem,
  };
}

export function resumeTimer(state: TimerState, now: number): TimerState {
  if (state.running || state.kind === 'idle') return state;
  if (state.kind === 'endless') {
    return { ...state, running: true, phaseStartedAt: now, endsAt: null };
  }
  const rem = state.pausedRemainingMs ?? 0;
  const endsAt = now + rem;
  let fadeAt = state.fadeAt;
  let fadeConsumed = state.fadeConsumed;
  if (state.kind === 'sleep') {
    const planned = scheduleSleepFade(now, endsAt, state.sleepFadeMs);
    fadeAt = planned.fadeAt;
    fadeConsumed = false;
  }
  return {
    ...state,
    running: true,
    endsAt,
    pausedRemainingMs: null,
    fadeAt,
    fadeConsumed,
  };
}

function workAlreadyCounted(state: TimerState, now: number): number {
  if (state.phase !== 'work') return 0;
  if (state.running && state.phaseStartedAt != null) return Math.max(0, now - state.phaseStartedAt);
  if (!state.running && state.pausedRemainingMs != null) {
    return Math.max(0, state.config.workMs - state.pausedRemainingMs);
  }
  return 0;
}

export function stopTimer(state: TimerState, now: number, minFocusMs = MIN_FOCUS_MS): TimerStep {
  const effects: TimerEffect[] = [];
  if (state.kind === 'pomodoro' && state.phase === 'work') {
    const focus = workAlreadyCounted(state, now);
    if (focus >= minFocusMs && state.phaseStartedAt != null) {
      effects.push({
        type: 'session',
        at: now,
        session: {
          focusMs: focus,
          startedAt: state.phaseStartedAt,
          endedAt: now,
          completed: false,
        },
      });
    }
  } else if (state.kind === 'endless') {
    const focus = elapsedFocusMs(state, now);
    const startedAt = now - focus;
    if (focus >= minFocusMs) {
      effects.push({
        type: 'session',
        at: now,
        session: { focusMs: focus, startedAt, endedAt: now, completed: false },
      });
    }
  }
  return { state: initialTimer(state.config), effects };
}

function finishSleep(state: TimerState, at: number): TimerStep {
  const effects: TimerEffect[] = [{ type: 'sleep-done', at }];
  if (state.fadeAt != null && !state.fadeConsumed) {
    effects.unshift({ type: 'sleep-fade', at: state.fadeAt, fadeMs: Math.max(0, at - state.fadeAt) });
  }
  return { state: initialTimer(state.config), effects };
}

function catchUpSleep(state: TimerState, now: number): TimerStep {
  if (state.endsAt == null) return { state, effects: [] };
  const effects: TimerEffect[] = [];
  let fadeConsumed = state.fadeConsumed;
  if (state.fadeAt != null && !fadeConsumed && now >= state.fadeAt && now < state.endsAt) {
    effects.push({ type: 'sleep-fade', at: state.fadeAt, fadeMs: state.endsAt - state.fadeAt });
    fadeConsumed = true;
  }
  if (now >= state.endsAt) {
    const done = finishSleep({ ...state, fadeConsumed }, state.endsAt);
    return done;
  }
  return { state: { ...state, fadeConsumed }, effects };
}

export function catchUp(state: TimerState, now: number): TimerStep {
  if (!state.running) return { state, effects: [] };
  if (state.kind === 'endless') return { state, effects: [] };
  if (state.kind === 'sleep') return catchUpSleep(state, now);
  if (state.kind !== 'pomodoro' || state.endsAt == null) return { state, effects: [] };

  let s = state;
  const effects: TimerEffect[] = [];
  let guard = 0;
  while (s.running && s.endsAt != null && now >= s.endsAt && guard++ < MAX_CATCHUP) {
    const endedAt = s.endsAt;
    const startedAt = s.phaseStartedAt ?? endedAt;
    if (s.phase === 'work') {
      const focusMs = Math.max(0, endedAt - startedAt);
      s = {
        ...s,
        completedWorkBlocks: s.completedWorkBlocks + 1,
        committedFocusMs: s.committedFocusMs + focusMs,
      };
      effects.push({
        type: 'session',
        at: endedAt,
        session: { focusMs, startedAt, endedAt, completed: true },
      });
      const next = afterWork(s);
      const duration = phaseDuration(s.config, next);
      effects.push({ type: 'chime', at: endedAt });
      effects.push({ type: 'phase', at: endedAt, phase: next });
      if (!s.config.autoAdvance) {
        s = {
          ...s,
          phase: next,
          running: false,
          endsAt: null,
          phaseStartedAt: null,
          pausedRemainingMs: duration,
        };
        break;
      }
      s = {
        ...s,
        phase: next,
        running: true,
        phaseStartedAt: endedAt,
        endsAt: endedAt + duration,
        pausedRemainingMs: null,
      };
    } else if (s.phase === 'shortBreak' || s.phase === 'longBreak') {
      const duration = s.config.workMs;
      effects.push({ type: 'chime', at: endedAt });
      effects.push({ type: 'phase', at: endedAt, phase: 'work' });
      if (!s.config.autoAdvance) {
        s = {
          ...s,
          phase: 'work',
          running: false,
          endsAt: null,
          phaseStartedAt: null,
          pausedRemainingMs: duration,
        };
        break;
      }
      s = {
        ...s,
        phase: 'work',
        running: true,
        phaseStartedAt: endedAt,
        endsAt: endedAt + duration,
        pausedRemainingMs: null,
      };
    } else {
      break;
    }
  }
  return { state: s, effects };
}

export function phaseLabel(phase: Phase, kind: TimerKind): string {
  if (kind === 'endless' && phase === 'work') return 'Endless focus';
  switch (phase) {
    case 'idle':
      return 'Ready';
    case 'work':
      return 'Focus';
    case 'shortBreak':
      return 'Short break';
    case 'longBreak':
      return 'Long break';
    case 'sleep':
      return 'Wind down';
  }
}
