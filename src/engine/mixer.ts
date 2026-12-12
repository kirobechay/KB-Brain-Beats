export interface MixerLevels {
  music: number;
  binaural: number;
  brown: number;
  pink: number;
  drone: number;
  master: number;
}

export const DEFAULT_MIXER: MixerLevels = {
  music: 0.82,
  binaural: 0.5,
  brown: 0,
  pink: 0,
  drone: 0,
  master: 0.9,
};

export type LayerName = keyof MixerLevels;

export function clampGain(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function withMixer(state: MixerLevels, patch: Partial<MixerLevels>): MixerLevels {
  const next: MixerLevels = { ...state };
  (Object.keys(patch) as LayerName[]).forEach((key) => {
    const value = patch[key];
    if (value !== undefined) next[key] = clampGain(value);
  });
  return next;
}

export function layerOutput(levels: MixerLevels, layer: Exclude<LayerName, 'master'>): number {
  return clampGain(levels[layer] * levels.master);
}

/** Cosine fade from 1 to 0. Progress 0 is full level, 1 is silence. */
export function fadeGain(progress: number): number {
  const p = clampGain(progress);
  return Math.cos((p * Math.PI) / 2);
}

export const DEFAULT_SLEEP_FADE_MS = 45_000;
export const MIN_SLEEP_FADE_MS = 30_000;
export const MAX_SLEEP_FADE_MS = 60_000;

export function clampSleepFadeMs(ms: number): number {
  if (!Number.isFinite(ms)) return DEFAULT_SLEEP_FADE_MS;
  return Math.min(MAX_SLEEP_FADE_MS, Math.max(MIN_SLEEP_FADE_MS, ms));
}

/**
 * Wall-clock instants for a sleep fade. The fade occupies the final
 * `fadeMs` (clamped to the remaining duration when that is shorter).
 */
export function scheduleSleepFade(now: number, endsAt: number, fadeMs: number): { fadeAt: number; endsAt: number; fadeMs: number } {
  const fade = clampSleepFadeMs(fadeMs);
  const span = Math.max(0, endsAt - now);
  const used = Math.min(fade, span);
  return { fadeAt: endsAt - used, endsAt, fadeMs: used };
}
