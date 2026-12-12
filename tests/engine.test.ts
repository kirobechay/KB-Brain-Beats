import { describe, expect, it } from 'vitest';
import { allFinite, brownNoise, droneFrequencies, lag1Correlation, mulberry32, pinkNoise, whiteNoise } from '../src/engine/ambient';
import { bandForHz, binauralPair, clampBeatHz } from '../src/engine/binaural';
import { formatRemaining } from '../src/engine/clock';
import { buildGainCurve, clampCrossfade, equalPowerGains, shouldPrimeNext } from '../src/engine/crossfade';
import { clampGain, fadeGain, layerOutput, scheduleSleepFade, withMixer, DEFAULT_MIXER } from '../src/engine/mixer';
import { applyPreset, BUILTIN_PRESETS, getPreset } from '../src/engine/presets';
import { emptyBag, shuffleBag, takeNext } from '../src/engine/shuffle';
import { shortcutFor } from '../src/engine/shortcuts';
import {
  armSleepToTrackEnd,
  catchUp,
  elapsedFocusMs,
  initialTimer,
  pauseTimer,
  PRESET_25_5,
  remainingMs,
  resumeTimer,
  startEndless,
  startPomodoro,
  startSleep,
  stopTimer,
} from '../src/engine/timer';

describe('equal-power crossfade', () => {
  it('starts fully on the outgoing deck and ends fully on the incoming deck', () => {
    expect(equalPowerGains(0)).toEqual({ outgoing: 1, incoming: 0 });
    const end = equalPowerGains(1);
    expect(end.outgoing).toBeCloseTo(0, 10);
    expect(end.incoming).toBeCloseTo(1, 10);
  });

  it('holds constant energy across the fade', () => {
    for (const progress of [0, 0.15, 0.5, 0.8, 1]) {
      const { outgoing, incoming } = equalPowerGains(progress);
      expect(outgoing * outgoing + incoming * incoming).toBeCloseTo(1, 10);
    }
  });

  it('is about −3 dB for both decks at the midpoint', () => {
    const mid = equalPowerGains(0.5);
    expect(mid.outgoing).toBeCloseTo(Math.SQRT1_2, 10);
    expect(mid.incoming).toBeCloseTo(Math.SQRT1_2, 10);
  });

  it('builds curves that match the endpoints', () => {
    const outgoing = buildGainCurve(17, 'outgoing');
    const incoming = buildGainCurve(17, 'incoming');
    expect(outgoing[0]).toBeCloseTo(1);
    expect(outgoing[outgoing.length - 1]).toBeCloseTo(0);
    expect(incoming[0]).toBeCloseTo(0);
    expect(incoming[incoming.length - 1]).toBeCloseTo(1);
  });

  it('clamps the crossfade duration to 0–12 seconds and defaults to 8', () => {
    expect(clampCrossfade(8)).toBe(8);
    expect(clampCrossfade(-4)).toBe(0);
    expect(clampCrossfade(40)).toBe(12);
    expect(clampCrossfade(Number.NaN)).toBe(8);
  });

  it('primes the next deck about 20 seconds before the end', () => {
    expect(shouldPrimeNext(10, 1800, false)).toBe(false);
    expect(shouldPrimeNext(1785, 1800, false)).toBe(true);
    expect(shouldPrimeNext(1785, 1800, true)).toBe(false);
    expect(shouldPrimeNext(0.2, 10, false)).toBe(false);
  });
});

describe('mixer', () => {
  it('clamps every layer and the master into 0..1', () => {
    const next = withMixer(DEFAULT_MIXER, { music: 2, brown: -1, pink: 0.25, master: Number.NaN });
    expect(next.music).toBe(1);
    expect(next.brown).toBe(0);
    expect(next.pink).toBe(0.25);
    expect(next.master).toBe(0);
    expect(next.binaural).toBe(DEFAULT_MIXER.binaural);
  });

  it('multiplies a layer by the master gain', () => {
    const levels = withMixer(DEFAULT_MIXER, { music: 0.5, master: 0.4 });
    expect(layerOutput(levels, 'music')).toBeCloseTo(0.2);
    expect(clampGain(1.4)).toBe(1);
  });

  it('fades sleep gain out on a cosine curve over the final 30–60 seconds', () => {
    expect(fadeGain(0)).toBeCloseTo(1);
    expect(fadeGain(1)).toBeCloseTo(0);
    expect(fadeGain(0.5)).toBeCloseTo(Math.SQRT1_2);
    const planned = scheduleSleepFade(1_000, 1_000 + 15 * 60_000, 45_000);
    expect(planned.endsAt - planned.fadeAt).toBe(45_000);
    expect(scheduleSleepFade(0, 20_000, 45_000).fadeMs).toBe(20_000);
    expect(scheduleSleepFade(0, 120_000, 10_000).fadeMs).toBe(30_000);
    expect(scheduleSleepFade(0, 120_000, 90_000).fadeMs).toBe(60_000);
  });
});

describe('binaural math', () => {
  it('places the beat on the right channel only', () => {
    expect(binauralPair(200, 14)).toEqual({ leftHz: 200, rightHz: 214, beatHz: 14, carrierHz: 200 });
    expect(binauralPair(136, 3).rightHz - binauralPair(136, 3).leftHz).toBe(3);
    expect(binauralPair(999, 10).carrierHz).toBe(200);
  });

  it('steps between 1 and 42 Hz', () => {
    expect(clampBeatHz(0)).toBe(1);
    expect(clampBeatHz(14.2)).toBe(14);
    expect(clampBeatHz(14.25)).toBe(14.5);
    expect(clampBeatHz(80)).toBe(42);
  });

  it('names the bands used by the studio presets', () => {
    expect(bandForHz(3)).toBe('delta');
    expect(bandForHz(6)).toBe('theta');
    expect(bandForHz(10)).toBe('alpha');
    expect(bandForHz(14)).toBe('beta');
    expect(bandForHz(40)).toBe('gamma');
  });
});

describe('ambient beds', () => {
  it('makes brown noise much more correlated than white noise', () => {
    const brown = brownNoise(5000, mulberry32(7));
    const white = whiteNoise(5000, mulberry32(7));
    expect(allFinite(brown)).toBe(true);
    expect(lag1Correlation(brown)).toBeGreaterThan(0.9);
    expect(lag1Correlation(brown)).toBeGreaterThan(lag1Correlation(white) + 0.5);
  });

  it('keeps pink noise finite and builds a fifth above the drone', () => {
    const pink = pinkNoise(2000, mulberry32(3));
    expect(allFinite(pink)).toBe(true);
    expect(Math.max(...pink)).toBeLessThan(2);
    expect(droneFrequencies(110)).toEqual({ low: 110, high: 165 });
  });
});

describe('presets', () => {
  it('ships the five Brain.FM-style modes with their entrainment and timer defaults', () => {
    expect(BUILTIN_PRESETS.map((preset) => preset.id)).toEqual([
      'deep-focus',
      'flow',
      'peak-recall',
      'calm-study',
      'wind-down',
    ]);
    const deep = getPreset('deep-focus');
    expect(deep).toMatchObject({
      channel: 'electronic',
      beatHz: 14,
      intensity: 'medium',
      ambient: { brown: 0.15, pink: 0, drone: 0 },
      timer: { kind: 'pomodoro', work: 25, short: 5, long: 15 },
    });
    const flow = applyPreset(getPreset('flow')!);
    expect(flow.channel).toBe('classic');
    expect(flow.beatHz).toBe(10);
    expect(flow.mixer.drone).toBeCloseTo(0.1);
    expect(flow.pomodoro?.workMs).toBe(50 * 60_000);
    expect(flow.pomodoro?.shortBreakMs).toBe(10 * 60_000);
    const peak = applyPreset(getPreset('peak-recall')!);
    expect(peak.beatHz).toBe(40);
    expect(peak.intensity).toBe('low');
    expect(peak.mixer.brown + peak.mixer.pink + peak.mixer.drone).toBe(0);
    const calm = applyPreset(getPreset('calm-study')!);
    expect(calm.timerKind).toBe('endless');
    expect(calm.channel).toBe('lofi');
    expect(calm.mixer.pink).toBeCloseTo(0.1);
    const wind = applyPreset(getPreset('wind-down')!);
    expect(wind).toMatchObject({ beatHz: 3, carrierHz: 136, intensity: 'low', timerKind: 'sleep', sleepMin: 45 });
    expect(wind.mixer.brown).toBeCloseTo(0.25);
  });
});

describe('wall-clock timer', () => {
  const start = 1_700_000_000_000;

  it('measures remaining time from the end timestamp, not from tick counts', () => {
    const started = startPomodoro(initialTimer(), start, PRESET_25_5);
    const late = start + 10 * 60_000 + 400;
    expect(remainingMs(started.state, late)).toBe(15 * 60_000 - 400);
    const caught = catchUp(started.state, late);
    expect(caught.state.phase).toBe('work');
    expect(caught.effects).toEqual([]);
    expect(formatRemaining(remainingMs(caught.state, late))).toBe('15:00');
  });

  it('does not drift when callbacks are late', () => {
    let state = startPomodoro(initialTimer(), start, PRESET_25_5).state;
    let now = start;
    for (let i = 0; i < 1000; i++) {
      now += 1500;
      state = catchUp(state, now).state;
    }
    expect(now - start).toBe(25 * 60_000);
    expect(state.phase).toBe('shortBreak');
    expect(state.completedWorkBlocks).toBe(1);
    expect(remainingMs(state, now)).toBe(5 * 60_000);
  });

  it('walks work, short break, and a long break after every fourth block', () => {
    const config = {
      workMs: 1000,
      shortBreakMs: 100,
      longBreakMs: 500,
      longEvery: 4,
      autoAdvance: true,
    };
    let state = startPomodoro(initialTimer(), 0, config).state;
    const sessions = [];
    const jumped = catchUp(state, 4300);
    state = jumped.state;
    sessions.push(...jumped.effects.filter((effect) => effect.type === 'session'));
    expect(state.phase).toBe('longBreak');
    expect(state.completedWorkBlocks).toBe(4);
    expect(remainingMs(state, 4300)).toBe(500);
    expect(sessions).toHaveLength(4);
    expect(sessions.every((effect) => effect.type === 'session' && effect.session.completed)).toBe(true);
  });

  it('applies missed phases after the tab was hidden and logs the real focus time', () => {
    const config = { ...PRESET_25_5, workMs: 1000, shortBreakMs: 100, longBreakMs: 500, autoAdvance: true };
    const started = startPomodoro(initialTimer(), 0, config);
    const caught = catchUp(started.state, 1050);
    expect(caught.state.phase).toBe('shortBreak');
    expect(caught.effects.filter((effect) => effect.type === 'session')).toEqual([
      expect.objectContaining({
        type: 'session',
        session: expect.objectContaining({ focusMs: 1000, completed: true }),
      }),
    ]);
    expect(caught.effects.some((effect) => effect.type === 'chime')).toBe(true);
    expect(remainingMs(caught.state, 1050)).toBe(50);
  });

  it('chimes and waits when auto-advance is off', () => {
    const config = { ...PRESET_25_5, workMs: 1000, shortBreakMs: 200, autoAdvance: false };
    const started = startPomodoro(initialTimer(), 0, config);
    const caught = catchUp(started.state, 5000);
    expect(caught.state.running).toBe(false);
    expect(caught.state.phase).toBe('shortBreak');
    expect(caught.state.pausedRemainingMs).toBe(200);
    expect(caught.effects.filter((effect) => effect.type === 'session')).toHaveLength(1);
  });

  it('counts an early stop only after the minimum focus time', () => {
    const started = startPomodoro(initialTimer(), start, PRESET_25_5);
    const tooSoon = stopTimer(started.state, start + 4 * 60_000);
    expect(tooSoon.effects).toEqual([]);
    expect(tooSoon.state.kind).toBe('idle');
    const kept = stopTimer(started.state, start + 6 * 60_000);
    expect(kept.effects[0]).toMatchObject({
      type: 'session',
      session: { focusMs: 6 * 60_000, completed: false },
    });
  });

  it('pauses and resumes without losing remaining time', () => {
    let state = startPomodoro(initialTimer(), start, PRESET_25_5).state;
    state = pauseTimer(state, start + 60_000);
    expect(state.running).toBe(false);
    expect(remainingMs(state, start + 9_999_000)).toBe(24 * 60_000);
    state = resumeTimer(state, start + 120_000);
    expect(state.endsAt).toBe(start + 120_000 + 24 * 60_000);
    expect(remainingMs(state, start + 120_000)).toBe(24 * 60_000);
  });

  it('keeps an endless session open until it is stopped', () => {
    let state = startEndless(initialTimer(), start).state;
    expect(catchUp(state, start + 5 * 60 * 60_000).state.kind).toBe('endless');
    expect(remainingMs(state, start + 1000)).toBeNull();
    state = pauseTimer(state, start + 3 * 60_000);
    state = resumeTimer(state, start + 4 * 60_000);
    expect(elapsedFocusMs(state, start + 4 * 60_000 + 2 * 60_000)).toBe(5 * 60_000);
    const stopped = stopTimer(state, start + 4 * 60_000 + 2 * 60_000);
    expect(stopped.effects[0]).toMatchObject({ type: 'session', session: { focusMs: 5 * 60_000 } });
  });

  it('schedules the sleep fade and completes even if the page wakes up late', () => {
    const started = startSleep(initialTimer(), 0, 60 * 60_000, 45_000);
    expect(started.state.fadeAt).toBe(60 * 60_000 - 45_000);
    const fading = catchUp(started.state, started.state.fadeAt! + 1000);
    expect(fading.state.kind).toBe('sleep');
    expect(fading.effects.map((effect) => effect.type)).toEqual(['sleep-fade']);
    const done = catchUp(started.state, 60 * 60_000 + 5);
    expect(done.state.kind).toBe('idle');
    expect(done.effects.map((effect) => effect.type)).toEqual(['sleep-fade', 'sleep-done']);
  });

  it('can end the sleep timer when the track ends', () => {
    const armed = armSleepToTrackEnd(initialTimer(), 10_000, 40_000, 30_000);
    expect(armed.endsAt).toBe(40_000);
    expect(armed.fadeAt).toBe(10_000);
    expect(armed.sleepAnchor).toBe('end-of-track');
    expect(catchUp(armed, 40_000).effects.some((effect) => effect.type === 'sleep-done')).toBe(true);
  });
});

describe('shortcuts', () => {
  it('maps the studio keys and ignores typing', () => {
    expect(shortcutFor({ key: ' ' })).toBe('toggle-play');
    expect(shortcutFor({ key: 'ArrowRight' })).toBe('next');
    expect(shortcutFor({ key: 'ArrowLeft' })).toBe('prev');
    expect(shortcutFor({ key: 'm' })).toBe('mute');
    expect(shortcutFor({ key: 'F' })).toBe('zen');
    expect(shortcutFor({ key: ' ', targetTag: 'INPUT' })).toBeNull();
    expect(shortcutFor({ key: 'f', metaKey: true })).toBeNull();
  });
});

describe('shuffle bag', () => {
  it('plays every track once before repeating', () => {
    const rng = mulberry32(1);
    let bag = emptyBag<string>();
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
      const next = takeNext(bag, ['a', 'b', 'c', 'd'], rng);
      bag = next.state;
      seen.add(next.item!);
    }
    expect(seen.size).toBe(4);
    expect(shuffleBag([1, 2, 3], () => 0)).toEqual([2, 3, 1]);
  });
});
