import { INTENSITY_FADER, type CarrierHz, type Intensity } from './binaural';
import { DEFAULT_MIXER, withMixer, type MixerLevels } from './mixer';
import { PRESET_25_5, PRESET_50_10, PRESET_90_15, type PomodoroConfig } from './timer';

export type ChannelId = 'cinematic' | 'classic' | 'electronic' | 'lofi';

export interface PresetTimer {
  kind: 'pomodoro' | 'endless' | 'sleep';
  work?: number;
  short?: number;
  long?: number;
  every?: number;
  sleepMin?: number;
}

export interface Preset {
  id: string;
  name: string;
  channel: ChannelId;
  channelAlt?: ChannelId;
  beatHz: number;
  carrierHz: CarrierHz;
  intensity: Intensity;
  ambient: { brown: number; pink: number; drone: number };
  crossfadeSec: number;
  timer: PresetTimer;
  builtIn: boolean;
}

export const BUILTIN_PRESETS: readonly Preset[] = [
  {
    id: 'deep-focus',
    name: 'Deep Focus',
    channel: 'electronic',
    beatHz: 14,
    carrierHz: 200,
    intensity: 'medium',
    ambient: { brown: 0.15, pink: 0, drone: 0 },
    crossfadeSec: 8,
    timer: { kind: 'pomodoro', work: 25, short: 5, long: 15, every: 4 },
    builtIn: true,
  },
  {
    id: 'flow',
    name: 'Flow',
    channel: 'classic',
    channelAlt: 'cinematic',
    beatHz: 10,
    carrierHz: 200,
    intensity: 'medium',
    ambient: { brown: 0, pink: 0, drone: 0.1 },
    crossfadeSec: 8,
    timer: { kind: 'pomodoro', work: 50, short: 10, long: 20, every: 4 },
    builtIn: true,
  },
  {
    id: 'peak-recall',
    name: 'Peak Recall',
    channel: 'electronic',
    beatHz: 40,
    carrierHz: 256,
    intensity: 'low',
    ambient: { brown: 0, pink: 0, drone: 0 },
    crossfadeSec: 8,
    timer: { kind: 'pomodoro', work: 25, short: 5, long: 15, every: 4 },
    builtIn: true,
  },
  {
    id: 'calm-study',
    name: 'Calm Study',
    channel: 'lofi',
    beatHz: 6,
    carrierHz: 200,
    intensity: 'medium',
    ambient: { brown: 0, pink: 0.1, drone: 0 },
    crossfadeSec: 8,
    timer: { kind: 'endless' },
    builtIn: true,
  },
  {
    id: 'wind-down',
    name: 'Wind Down',
    channel: 'lofi',
    channelAlt: 'classic',
    beatHz: 3,
    carrierHz: 136,
    intensity: 'low',
    ambient: { brown: 0.25, pink: 0, drone: 0 },
    crossfadeSec: 8,
    timer: { kind: 'sleep', sleepMin: 45 },
    builtIn: true,
  },
];

export function getPreset(id: string, custom: readonly Preset[] = []): Preset | undefined {
  return BUILTIN_PRESETS.find((p) => p.id === id) ?? custom.find((p) => p.id === id);
}

export function listPresets(custom: readonly Preset[] = []): Preset[] {
  return [...BUILTIN_PRESETS, ...custom.filter((p) => !p.builtIn)];
}

export interface AppliedPreset {
  preset: Preset;
  mixer: MixerLevels;
  channel: ChannelId;
  beatHz: number;
  carrierHz: CarrierHz;
  intensity: Intensity;
  crossfadeSec: number;
  pomodoro: PomodoroConfig | null;
  timerKind: PresetTimer['kind'];
  sleepMin: number | null;
}

export function pomodoroFromPreset(timer: PresetTimer, base: PomodoroConfig = PRESET_25_5): PomodoroConfig | null {
  if (timer.kind !== 'pomodoro') return null;
  const work = (timer.work ?? 25) * 60_000;
  const short = (timer.short ?? 5) * 60_000;
  const long = (timer.long ?? base.longBreakMs / 60_000) * 60_000;
  const every = timer.every ?? base.longEvery;
  return {
    workMs: work,
    shortBreakMs: short,
    longBreakMs: long,
    longEvery: every,
    autoAdvance: base.autoAdvance,
  };
}

export function applyPreset(preset: Preset, autoAdvance = true): AppliedPreset {
  const mixer = withMixer(DEFAULT_MIXER, {
    music: 0.82,
    binaural: INTENSITY_FADER[preset.intensity],
    brown: preset.ambient.brown,
    pink: preset.ambient.pink,
    drone: preset.ambient.drone,
    master: 0.9,
  });
  const base =
    preset.timer.work === 90 ? PRESET_90_15 : preset.timer.work === 50 ? PRESET_50_10 : PRESET_25_5;
  const pomodoro = pomodoroFromPreset(preset.timer, { ...base, autoAdvance });
  return {
    preset,
    mixer,
    channel: preset.channel,
    beatHz: preset.beatHz,
    carrierHz: preset.carrierHz,
    intensity: preset.intensity,
    crossfadeSec: preset.crossfadeSec,
    pomodoro,
    timerKind: preset.timer.kind,
    sleepMin: preset.timer.kind === 'sleep' ? (preset.timer.sleepMin ?? 45) : null,
  };
}

export function customPresetFrom(input: Omit<Preset, 'builtIn'> & { builtIn?: boolean }): Preset {
  return {
    ...input,
    builtIn: false,
    ambient: { ...input.ambient },
    timer: { ...input.timer },
  };
}
