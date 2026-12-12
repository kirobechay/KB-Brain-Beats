export const DEFAULT_CROSSFADE_SEC = 8;
export const MIN_CROSSFADE_SEC = 0;
export const MAX_CROSSFADE_SEC = 12;

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function clampCrossfade(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_CROSSFADE_SEC;
  return Math.min(MAX_CROSSFADE_SEC, Math.max(MIN_CROSSFADE_SEC, seconds));
}

/** Equal-power crossfade. outgoing² + incoming² = 1 for every progress in [0, 1]. */
export function equalPowerGains(progress: number): { outgoing: number; incoming: number } {
  const p = clamp01(progress);
  return {
    outgoing: Math.cos((p * Math.PI) / 2),
    incoming: Math.sin((p * Math.PI) / 2),
  };
}

export function buildGainCurve(samples: number, which: 'outgoing' | 'incoming'): Float32Array {
  const n = Math.max(2, Math.floor(samples));
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const gains = equalPowerGains(i / (n - 1));
    curve[i] = gains[which];
  }
  return curve;
}

/** How early to prime the idle deck, in seconds of media time. */
export const PRIME_AHEAD_SEC = 20;

export function shouldPrimeNext(currentTime: number, duration: number, alreadyPrimed: boolean): boolean {
  if (alreadyPrimed) return false;
  if (!Number.isFinite(duration) || duration <= 0) return false;
  if (!Number.isFinite(currentTime) || currentTime < 0) return false;
  return duration - currentTime <= PRIME_AHEAD_SEC && currentTime > 1;
}
