export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function whiteNoise(length: number, rng: () => number): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = rng() * 2 - 1;
  return out;
}

/** Leaky-integrator brown noise. Consecutive samples are strongly correlated. */
export function brownNoise(length: number, rng: () => number): Float32Array {
  const out = new Float32Array(length);
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = rng() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    out[i] = last * 3.5;
  }
  return out;
}

/** Paul Kellet pink-noise filter, scaled to roughly ±1. */
export function pinkNoise(length: number, rng: () => number): Float32Array {
  const out = new Float32Array(length);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = rng() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    out[i] = pink * 0.11;
  }
  return out;
}

export function lag1Correlation(samples: Float32Array): number {
  const n = samples.length;
  if (n < 3) return 0;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += samples[i] ?? 0;
  mean /= n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const d = (samples[i] ?? 0) - mean;
    den += d * d;
    if (i > 0) num += d * ((samples[i - 1] ?? 0) - mean);
  }
  return den === 0 ? 0 : num / den;
}

/** Fundamental plus a just fifth. Loop length should be an integer number of both periods when rendered. */
export function droneFrequencies(fundamental = 110): { low: number; high: number } {
  return { low: fundamental, high: fundamental * 1.5 };
}

export function allFinite(samples: Float32Array): boolean {
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (s === undefined || !Number.isFinite(s)) return false;
  }
  return true;
}
