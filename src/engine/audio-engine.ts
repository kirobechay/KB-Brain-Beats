import { brownNoise, mulberry32, pinkNoise } from './ambient';
import { BINAURAL_OSC_GAIN, binauralPair } from './binaural';
import { buildGainCurve, clampCrossfade } from './crossfade';
import type { MixerLevels } from './mixer';

export type DemoChannel = 'cinematic' | 'classic' | 'electronic' | 'lofi';

const DEMO_FUNDAMENTAL: Record<DemoChannel, number> = {
  cinematic: 55,
  classic: 73.416,
  electronic: 110,
  lofi: 82.407,
};

/** 1-sample silent WAV so iOS will unlock an audio element inside a tap. Served as a blob so production CSP can keep media-src off data:. */
const SILENT_WAV_BYTES = Uint8Array.from(atob('UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='), (char) => char.charCodeAt(0));
let silentWavUrl: string | null = null;
function silentWav(): string {
  if (!silentWavUrl) silentWavUrl = URL.createObjectURL(new Blob([SILENT_WAV_BYTES], { type: 'audio/wav' }));
  return silentWavUrl;
}

type AudioContextCtor = typeof AudioContext;

function audioContextCtor(): AudioContextCtor {
  const webkit = (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  return window.AudioContext ?? webkit;
}

function seamlessMono(samples: Float32Array, fade: number): void {
  const n = samples.length;
  const width = Math.min(fade, n >> 1);
  for (let i = 0; i < width; i++) {
    const gain = i / width;
    const tail = samples[n - width + i] ?? 0;
    samples[i] = (samples[i] ?? 0) * gain + tail * (1 - gain);
  }
}

export class AudioEngine {
  readonly deckA: HTMLAudioElement;
  readonly deckB: HTMLAudioElement;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private music: GainNode | null = null;
  private binauralBus: GainNode | null = null;
  private brownGain: GainNode | null = null;
  private pinkGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private deckGain: [GainNode, GainNode] | null = null;
  private demoGain: [GainNode, GainNode] | null = null;
  private deckSlot: 0 | 1 = 0;
  private demoSlot: 0 | 1 = 0;
  private demoSources: [AudioBufferSourceNode | null, AudioBufferSourceNode | null] = [null, null];
  private demoBuffers = new Map<DemoChannel, AudioBuffer>();
  private oscL: OscillatorNode | null = null;
  private oscR: OscillatorNode | null = null;
  private brownSrc: AudioBufferSourceNode | null = null;
  private pinkSrc: AudioBufferSourceNode | null = null;
  private keepAlive: AudioNode[] = [];
  private levels: MixerLevels = {
    music: 0.82,
    binaural: 0.5,
    brown: 0,
    pink: 0,
    drone: 0,
    master: 0.9,
  };
  private muted = false;
  private duckMusic = false;
  private mode: 'idle' | 'demo' | 'stream' = 'idle';
  private unlocked = false;
  onState: ((state: AudioContextState) => void) | null = null;

  constructor(deckA: HTMLAudioElement, deckB: HTMLAudioElement) {
    this.deckA = deckA;
    this.deckB = deckB;
    for (const deck of [deckA, deckB]) {
      deck.preload = 'auto';
      deck.setAttribute('playsinline', 'true');
      deck.crossOrigin = 'anonymous';
    }
  }

  get isUnlocked(): boolean {
    return this.unlocked;
  }

  activeElement(): HTMLAudioElement {
    return this.deckSlot === 0 ? this.deckA : this.deckB;
  }

  private decks(): [HTMLAudioElement, HTMLAudioElement] {
    return [this.deckA, this.deckB];
  }

  private ensure(): AudioContext {
    if (this.ctx && this.master && this.music && this.deckGain && this.demoGain) return this.ctx;
    const Ctor = audioContextCtor();
    const ctx = new Ctor();
    this.ctx = ctx;
    const master = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.86;
    master.connect(analyser);
    analyser.connect(ctx.destination);
    this.master = master;
    this.analyser = analyser;

    const music = ctx.createGain();
    const binauralBus = ctx.createGain();
    const brownGain = ctx.createGain();
    const pinkGain = ctx.createGain();
    const droneGain = ctx.createGain();
    music.connect(master);
    binauralBus.connect(master);
    brownGain.connect(master);
    pinkGain.connect(master);
    droneGain.connect(master);
    this.music = music;
    this.binauralBus = binauralBus;
    this.brownGain = brownGain;
    this.pinkGain = pinkGain;
    this.droneGain = droneGain;

    const deckAGain = ctx.createGain();
    const deckBGain = ctx.createGain();
    const demoAGain = ctx.createGain();
    const demoBGain = ctx.createGain();
    deckAGain.gain.value = 1;
    deckBGain.gain.value = 0;
    demoAGain.gain.value = 0;
    demoBGain.gain.value = 0;
    ctx.createMediaElementSource(this.deckA).connect(deckAGain);
    ctx.createMediaElementSource(this.deckB).connect(deckBGain);
    deckAGain.connect(music);
    deckBGain.connect(music);
    demoAGain.connect(music);
    demoBGain.connect(music);
    this.deckGain = [deckAGain, deckBGain];
    this.demoGain = [demoAGain, demoBGain];

    ctx.onstatechange = () => {
      if (this.ctx) this.onState?.(this.ctx.state);
    };
    this.applyGains(0.01);
    return ctx;
  }

  async unlock(): Promise<void> {
    const ctx = this.ensure();
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    if (ctx.state === 'suspended') await ctx.resume();
    const pingBuffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    const ping = ctx.createBufferSource();
    ping.buffer = pingBuffer;
    ping.connect(ctx.destination);
    ping.start();
    for (const deck of this.decks()) {
      const placeholder = !deck.currentSrc || deck.currentSrc === location.href;
      if (placeholder) deck.src = silentWav();
      deck.muted = true;
      try {
        await deck.play();
        deck.pause();
      } catch {
        /* A later play() in this same gesture can still succeed. */
      } finally {
        deck.muted = false;
        if (placeholder) {
          deck.removeAttribute('src');
          deck.load();
        }
      }
    }
    this.startBinaural();
    this.startBeds();
    this.unlocked = true;
  }

  async resume(): Promise<void> {
    const ctx = this.ensure();
    if (ctx.state === 'suspended') await ctx.resume();
    if (this.mode === 'stream') {
      const deck = this.activeElement();
      if (deck.src && deck.paused) {
        try {
          await deck.play();
        } catch {
          /* The UI surfaces a tap-to-resume if this keeps failing. */
        }
      }
    }
  }

  async suspend(): Promise<void> {
    for (const deck of this.decks()) deck.pause();
    if (this.ctx && this.ctx.state === 'running') await this.ctx.suspend();
  }

  async release(): Promise<void> {
    this.stopDemo();
    for (const deck of this.decks()) {
      deck.pause();
      deck.removeAttribute('src');
      deck.load();
    }
    this.mode = 'idle';
    if (this.ctx && this.ctx.state === 'running') await this.ctx.suspend();
  }

  setMixer(levels: MixerLevels): void {
    this.levels = { ...levels };
    this.applyGains(0.04);
  }

  setMusicDucked(ducked: boolean): void {
    this.duckMusic = ducked;
    this.applyGains(0.35);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(muted ? 0 : this.levels.master, now, 0.03);
  }

  get isMuted(): boolean {
    return this.muted;
  }

  setBinaural(carrierHz: number, beatHz: number): void {
    this.ensure();
    this.startBinaural();
    if (!this.ctx || !this.oscL || !this.oscR) return;
    const pair = binauralPair(carrierHz, beatHz);
    const now = this.ctx.currentTime;
    this.oscL.frequency.setTargetAtTime(pair.leftHz, now, 0.08);
    this.oscR.frequency.setTargetAtTime(pair.rightHz, now, 0.08);
  }

  scheduleSleepFade(startsInSec: number, fadeSec: number): void {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const start = now + Math.max(0, startsInSec);
    const current = this.muted ? 0 : this.levels.master;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.setValueAtTime(current, start);
    this.master.gain.linearRampToValueAtTime(0.0001, start + Math.max(0.3, fadeSec));
  }

  clearSleepFade(): void {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.levels.master, now, 0.05);
  }

  chime(): void {
    if (this.muted) return;
    const ctx = this.ensure();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, now);
    osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.16);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.05, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.75);
  }

  async playUrl(url: string, fadeSec: number, startAt = 0): Promise<void> {
    const ctx = this.ensure();
    if (ctx.state === 'suspended') await ctx.resume();
    this.stopDemo();
    const incoming: 0 | 1 = this.mode === 'stream' ? (this.deckSlot === 0 ? 1 : 0) : 0;
    const outgoing: 0 | 1 = this.deckSlot;
    const decks = this.decks();
    const gains = this.deckGain;
    if (!gains) return;
    const element = decks[incoming];
    if (element.src !== url) element.src = url;
    try {
      if (startAt > 0 && Number.isFinite(element.duration)) element.currentTime = Math.min(startAt, element.duration);
    } catch {
      /* Metadata may not be ready; the saved position is applied on loadedmetadata. */
    }
    await element.play();
    if (startAt > 0) {
      const apply = () => {
        if (Number.isFinite(element.duration)) element.currentTime = Math.min(startAt, Math.max(0, element.duration - 0.25));
      };
      if (element.readyState >= 1) apply();
      else element.addEventListener('loadedmetadata', apply, { once: true });
    }
    if (this.mode !== 'stream') {
      gains[incoming].gain.setValueAtTime(1, ctx.currentTime);
      gains[outgoing === incoming ? (incoming === 0 ? 1 : 0) : outgoing].gain.setValueAtTime(0, ctx.currentTime);
    } else {
      this.ramp(gains[outgoing], gains[incoming], fadeSec);
      const previous = decks[outgoing];
      window.setTimeout(() => {
        if (this.deckSlot !== outgoing) previous.pause();
      }, clampCrossfade(fadeSec) * 1000 + 80);
    }
    this.deckSlot = incoming;
    this.mode = 'stream';
  }

  prime(url: string): void {
    if (!this.deckGain) return;
    const incoming = this.deckSlot === 0 ? this.deckB : this.deckA;
    if (incoming.src === url) return;
    incoming.preload = 'auto';
    incoming.src = url;
    incoming.load();
  }

  async playDemo(channel: DemoChannel, fadeSec: number): Promise<void> {
    const ctx = this.ensure();
    if (ctx.state === 'suspended') await ctx.resume();
    for (const deck of this.decks()) deck.pause();
    const gains = this.demoGain;
    if (!gains) return;
    const buffer = this.demoBuffer(channel);
    const incoming: 0 | 1 = this.demoSources[this.demoSlot] ? (this.demoSlot === 0 ? 1 : 0) : this.demoSlot;
    const outgoing = this.demoSlot;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const fadeSamples = Math.floor(ctx.sampleRate * 0.03);
    source.loopEnd = Math.max(0.1, (buffer.length - fadeSamples) / ctx.sampleRate);
    source.connect(gains[incoming]);
    source.start();
    const previous = this.demoSources[outgoing];
    const replaced = this.demoSources[incoming];
    if (replaced && replaced !== previous) {
      try {
        replaced.stop();
      } catch {
        /* Already stopped. */
      }
    }
    if (!previous || incoming === outgoing) {
      gains[incoming].gain.setValueAtTime(1, ctx.currentTime);
      gains[incoming === 0 ? 1 : 0].gain.setValueAtTime(0, ctx.currentTime);
    } else {
      this.ramp(gains[outgoing], gains[incoming], fadeSec);
      window.setTimeout(() => {
        try {
          previous.stop();
        } catch {
          /* Already stopped. */
        }
      }, clampCrossfade(fadeSec) * 1000 + 60);
    }
    this.demoSources[incoming] = source;
    this.demoSlot = incoming;
    this.mode = 'demo';
  }

  readFrequencies(target: Uint8Array): boolean {
    if (!this.analyser) return false;
    this.analyser.getByteFrequencyData(target as Uint8Array<ArrayBuffer>);
    return true;
  }

  private applyGains(timeConstant: number): void {
    if (!this.ctx || !this.master || !this.music || !this.binauralBus || !this.brownGain || !this.pinkGain || !this.droneGain) return;
    const now = this.ctx.currentTime;
    const master = this.muted ? 0 : this.levels.master;
    this.master.gain.setTargetAtTime(master, now, timeConstant);
    this.music.gain.setTargetAtTime(this.duckMusic ? 0 : this.levels.music, now, timeConstant);
    this.binauralBus.gain.setTargetAtTime(this.levels.binaural, now, timeConstant);
    this.brownGain.gain.setTargetAtTime(this.levels.brown, now, timeConstant);
    this.pinkGain.gain.setTargetAtTime(this.levels.pink, now, timeConstant);
    this.droneGain.gain.setTargetAtTime(this.levels.drone, now, timeConstant);
  }

  private ramp(outgoing: GainNode, incoming: GainNode, fadeSec: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime + 0.02;
    const duration = clampCrossfade(fadeSec);
    outgoing.gain.cancelScheduledValues(this.ctx.currentTime);
    incoming.gain.cancelScheduledValues(this.ctx.currentTime);
    if (duration < 0.05) {
      outgoing.gain.setValueAtTime(0, this.ctx.currentTime);
      incoming.gain.setValueAtTime(1, this.ctx.currentTime);
      return;
    }
    const outCurve = buildGainCurve(128, 'outgoing');
    const inCurve = buildGainCurve(128, 'incoming');
    outgoing.gain.setValueAtTime(outgoing.gain.value, this.ctx.currentTime);
    incoming.gain.setValueAtTime(incoming.gain.value, this.ctx.currentTime);
    outgoing.gain.setValueCurveAtTime(outCurve, now, duration);
    incoming.gain.setValueCurveAtTime(inCurve, now, duration);
  }

  private startBinaural(): void {
    if (this.oscL || !this.ctx || !this.binauralBus) return;
    const ctx = this.ctx;
    const merger = ctx.createChannelMerger(2);
    const left = ctx.createOscillator();
    const right = ctx.createOscillator();
    left.type = 'sine';
    right.type = 'sine';
    left.frequency.value = 200;
    right.frequency.value = 210;
    const leftGain = ctx.createGain();
    const rightGain = ctx.createGain();
    leftGain.gain.value = BINAURAL_OSC_GAIN;
    rightGain.gain.value = BINAURAL_OSC_GAIN;
    left.connect(leftGain);
    right.connect(rightGain);
    leftGain.connect(merger, 0, 0);
    rightGain.connect(merger, 0, 1);
    merger.connect(this.binauralBus);
    left.start();
    right.start();
    this.oscL = left;
    this.oscR = right;
  }

  private startBeds(): void {
    if (!this.ctx || !this.brownGain || !this.pinkGain || !this.droneGain || this.brownSrc) return;
    const ctx = this.ctx;
    this.brownSrc = this.noiseSource('brown');
    this.pinkSrc = this.noiseSource('pink');
    this.brownSrc.connect(this.brownGain);
    this.pinkSrc.connect(this.pinkGain);
    this.brownSrc.start();
    this.pinkSrc.start();
    const low = ctx.createOscillator();
    const high = ctx.createOscillator();
    low.type = 'sine';
    high.type = 'sine';
    low.frequency.value = 110;
    high.frequency.value = 165;
    const mix = ctx.createGain();
    mix.gain.value = 0.32;
    low.connect(mix);
    high.connect(mix);
    mix.connect(this.droneGain);
    low.start();
    high.start();
    this.keepAlive.push(low, high, mix);
  }

  private noiseSource(kind: 'brown' | 'pink'): AudioBufferSourceNode {
    const ctx = this.ensure();
    const length = ctx.sampleRate * 2;
    const data = kind === 'brown' ? brownNoise(length, mulberry32(11)) : pinkNoise(length, mulberry32(29));
    seamlessMono(data, Math.floor(ctx.sampleRate * 0.05));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    buffer.copyToChannel(new Float32Array(data), 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopEnd = (length - Math.floor(ctx.sampleRate * 0.05)) / ctx.sampleRate;
    return source;
  }

  private demoBuffer(channel: DemoChannel): AudioBuffer {
    const cached = this.demoBuffers.get(channel);
    if (cached) return cached;
    const ctx = this.ensure();
    const seconds = 4;
    const length = ctx.sampleRate * seconds;
    const fundamental = DEMO_FUNDAMENTAL[channel];
    const low = Math.round(fundamental * seconds) / seconds;
    const high = Math.round(fundamental * 1.5 * seconds) / seconds;
    const noise =
      channel === 'electronic' || channel === 'cinematic'
        ? brownNoise(length, mulberry32(channel.length * 19))
        : pinkNoise(length, mulberry32(channel.length * 19));
    const noiseAmount = channel === 'electronic' ? 0.045 : 0.15;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    for (let i = 0; i < length; i++) {
      const t = i / ctx.sampleRate;
      const pulse = channel === 'electronic' ? 0.55 + 0.45 * Math.sin(2 * Math.PI * 2 * t) : 1;
      const tone = Math.sin(2 * Math.PI * low * t) * 0.2 + Math.sin(2 * Math.PI * high * t) * 0.07;
      const sample = (tone * pulse + (noise[i] ?? 0) * noiseAmount) * 0.85;
      left[i] = sample;
      right[i] = sample * 0.94 + (noise[i] ?? 0) * 0.015;
    }
    const fade = Math.floor(ctx.sampleRate * 0.03);
    for (let i = 0; i < fade; i++) {
      const gain = i / fade;
      const tail = length - fade + i;
      left[i] = (left[i] ?? 0) * gain + (left[tail] ?? 0) * (1 - gain);
      right[i] = (right[i] ?? 0) * gain + (right[tail] ?? 0) * (1 - gain);
    }
    this.demoBuffers.set(channel, buffer);
    return buffer;
  }

  private stopDemo(): void {
    for (const source of this.demoSources) {
      if (!source) continue;
      try {
        source.stop();
      } catch {
        /* Already stopped. */
      }
    }
    this.demoSources = [null, null];
    if (this.ctx && this.demoGain) {
      this.demoGain[0].gain.setValueAtTime(0, this.ctx.currentTime);
      this.demoGain[1].gain.setValueAtTime(0, this.ctx.currentTime);
    }
  }
}
