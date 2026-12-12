export const CARRIERS = [136, 200, 256] as const;
export type CarrierHz = (typeof CARRIERS)[number];
export type Intensity = 'low' | 'medium' | 'high';
export type BrainBand = 'delta' | 'theta' | 'alpha' | 'beta' | 'gamma';

export const INTENSITY_FADER: Record<Intensity, number> = {
  low: 0.28,
  medium: 0.5,
  high: 0.72,
};

/** Fixed oscillator level into the binaural fader. Kept modest on purpose. */
export const BINAURAL_OSC_GAIN = 0.2;

export function clampBeatHz(hz: number): number {
  if (!Number.isFinite(hz)) return 10;
  const stepped = Math.round(hz * 2) / 2;
  return Math.min(42, Math.max(1, stepped));
}

export function normalizeCarrier(hz: number): CarrierHz {
  return (CARRIERS as readonly number[]).includes(hz) ? (hz as CarrierHz) : 200;
}

export function binauralPair(carrierHz: number, beatHz: number): { leftHz: number; rightHz: number; beatHz: number; carrierHz: CarrierHz } {
  const carrier = normalizeCarrier(carrierHz);
  const beat = clampBeatHz(beatHz);
  return { leftHz: carrier, rightHz: carrier + beat, beatHz: beat, carrierHz: carrier };
}

export function bandForHz(hz: number): BrainBand {
  const beat = clampBeatHz(hz);
  if (beat < 4) return 'delta';
  if (beat < 8) return 'theta';
  if (beat < 13) return 'alpha';
  if (beat < 30) return 'beta';
  return 'gamma';
}

export function bandLabel(band: BrainBand): string {
  switch (band) {
    case 'delta':
      return 'Delta';
    case 'theta':
      return 'Theta';
    case 'alpha':
      return 'Alpha';
    case 'beta':
      return 'Beta';
    case 'gamma':
      return 'Gamma';
  }
}
