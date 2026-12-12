import '@fontsource/fraunces/latin-500.css';
import '@fontsource/outfit/latin-400.css';
import '@fontsource/outfit/latin-500.css';
import '@fontsource/outfit/latin-600.css';
import type { Intensity } from './engine/binaural';
import type { MixerLevels } from './engine/mixer';
import { shortcutFor } from './engine/shortcuts';
import { AudioEngine } from './engine/audio-engine';
import { Studio, type BreakBehavior, type TimerChoice } from './app/studio';
import { drawVisualizer, mount, paint } from './ui/view';
import './ui/styles.css';

const root = document.querySelector('#app');
const deckA = document.querySelector('#deck-a');
const deckB = document.querySelector('#deck-b');
if (!(root instanceof HTMLElement) || !(deckA instanceof HTMLAudioElement) || !(deckB instanceof HTMLAudioElement)) {
  throw new Error('App shell is missing');
}

const engine = new AudioEngine(deckA, deckB);
const studio = new Studio(engine);
mount(root);
studio.subscribe(() => paint(studio.snapshot()));

const frequencies = new Uint8Array(128);
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function frame(): void {
  const canvas = document.querySelector('#viz');
  if (canvas instanceof HTMLCanvasElement && document.visibilityState === 'visible') {
    const accent = getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#e0a15a';
    const live = engine.readFrequencies(frequencies);
    drawVisualizer(canvas, live ? frequencies : null, accent, reduceMotion.matches);
  }
  if (document.visibilityState === 'visible') requestAnimationFrame(frame);
}

function resumeFrames(): void {
  if (document.visibilityState === 'visible') requestAnimationFrame(frame);
}

function onClick(id: string, handler: () => void): void {
  document.getElementById(id)?.addEventListener('click', handler);
}

onClick('play', () => void studio.togglePlay());
onClick('resume-btn', () => void studio.togglePlay());
onClick('prev', () => void studio.prev());
onClick('next', () => void studio.next());
onClick('mute-btn', () => studio.toggleMute());
onClick('zen-btn', () => studio.toggleZen());
onClick('zen-exit', () => studio.toggleZen());
onClick('reconnect-btn', () => void studio.reconnectNow());
onClick('tab-focus', () => studio.setView('focus'));
onClick('tab-library', () => studio.setView('library'));
onClick('tab-settings', () => studio.setView('settings'));
onClick('connect', () => void studio.connect());
onClick('disconnect', () => void studio.disconnect());
onClick('sync-now', () => void studio.syncNow());
onClick('open-setup', () => studio.openSetup());
onClick('close-setup', () => studio.closeSetup());
onClick('save-mix', () => {
  const name = (document.getElementById('mix-name') as HTMLInputElement | null)?.value ?? '';
  studio.saveMix(name);
  const input = document.getElementById('mix-name') as HTMLInputElement | null;
  if (input) input.value = '';
});
onClick('save-connection', () => {
  const clientId = (document.getElementById('client-id') as HTMLInputElement | null)?.value ?? '';
  const folderId = (document.getElementById('folder-id') as HTMLInputElement | null)?.value ?? '';
  void studio.saveConnection(clientId, folderId);
});
onClick('download-pause', () => studio.pauseDownloads());
onClick('download-resume', () => studio.resumeDownloads());

document.getElementById('presets')?.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest('button');
  if (!(button instanceof HTMLButtonElement)) return;
  if (button.dataset.preset) studio.selectPreset(button.dataset.preset);
  if (button.dataset.deletePreset) studio.deleteCustom(button.dataset.deletePreset);
});
document.getElementById('timer-chips')?.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest('[data-timer]');
  if (button instanceof HTMLButtonElement && button.dataset.timer) studio.setTimerChoice(button.dataset.timer as TimerChoice);
});
document.getElementById('sleep-chips')?.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest('[data-timer]');
  if (button instanceof HTMLButtonElement && button.dataset.timer) studio.setTimerChoice(button.dataset.timer as TimerChoice);
});
document.getElementById('carriers')?.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest('[data-carrier]');
  if (button instanceof HTMLButtonElement && button.dataset.carrier) studio.setCarrier(Number(button.dataset.carrier));
});
document.getElementById('intensities')?.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest('[data-intensity]');
  if (button instanceof HTMLButtonElement && button.dataset.intensity) {
    studio.setIntensity(button.dataset.intensity as Intensity);
  }
});
document.getElementById('mixer')?.addEventListener('input', (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.dataset.layer) return;
  studio.setLayer(input.dataset.layer as keyof MixerLevels, Number(input.value));
});
document.getElementById('beat')?.addEventListener('input', (event) => {
  const input = event.target;
  if (input instanceof HTMLInputElement) studio.setBeat(Number(input.value));
});
document.getElementById('library')?.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest('button');
  if (!(button instanceof HTMLButtonElement)) return;
  if (button.dataset.playChannel) void studio.playChannel(button.dataset.playChannel);
  if (button.dataset.download) studio.downloadTrack(button.dataset.download);
  if (button.dataset.delete) void studio.deleteTrack(button.dataset.delete);
  if (button.dataset.downloadChannel) studio.downloadChannel(button.dataset.downloadChannel);
  if (button.dataset.deleteChannel) void studio.deleteChannel(button.dataset.deleteChannel);
  if (button.dataset.fav) studio.toggleFavorite(button.dataset.fav);
});

for (const field of ['work', 'short', 'long', 'every'] as const) {
  document.getElementById(`custom-${field}`)?.addEventListener('change', (event) => {
    const input = event.target;
    if (input instanceof HTMLInputElement) studio.setCustom(field, Number(input.value));
  });
}
document.getElementById('auto-advance')?.addEventListener('change', (event) => {
  const input = event.target;
  if (input instanceof HTMLInputElement) studio.setAutoAdvance(input.checked);
});
document.getElementById('break-behavior')?.addEventListener('change', (event) => {
  const input = event.target;
  if (input instanceof HTMLSelectElement) studio.setBreakBehavior(input.value as BreakBehavior);
});
document.getElementById('show-alts')?.addEventListener('change', (event) => {
  const input = event.target;
  if (input instanceof HTMLInputElement) studio.setShowAlts(input.checked);
});
document.getElementById('crossfade')?.addEventListener('input', (event) => {
  const input = event.target;
  if (input instanceof HTMLInputElement) studio.setCrossfade(Number(input.value));
});
document.getElementById('sleep-fade')?.addEventListener('input', (event) => {
  const input = event.target;
  if (input instanceof HTMLInputElement) studio.setSleepFade(Number(input.value));
});

for (const deck of [deckA, deckB]) {
  deck.addEventListener('ended', () => {
    if (deck === engine.activeElement() && studio.timer.running) void studio.next();
  });
  deck.addEventListener('loadedmetadata', () => {
    if (deck === engine.activeElement()) studio.noteDuration(deck.duration);
  });
  deck.addEventListener('timeupdate', () => {
    if (deck === engine.activeElement()) studio.maybePrime(deck);
  });
  deck.addEventListener('error', () => {
    if (deck.src.includes('/gdrive-stream/')) void studio.onAuthRequired();
  });
}

window.addEventListener('keydown', (event) => {
  const action = shortcutFor({
    key: event.key,
    metaKey: event.metaKey,
    ctrlKey: event.ctrlKey,
    altKey: event.altKey,
    targetTag: event.target instanceof HTMLElement ? event.target.tagName : undefined,
  });
  if (!action) return;
  event.preventDefault();
  if (action === 'toggle-play') void studio.togglePlay();
  if (action === 'next') void studio.next();
  if (action === 'prev') void studio.prev();
  if (action === 'mute') studio.toggleMute();
  if (action === 'zen') studio.toggleZen();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void studio.flushSync();
  else studio.tick();
  resumeFrames();
});
window.addEventListener('pagehide', () => void studio.flushSync());

document.getElementById('setup')?.addEventListener('close', () => {
  if (studio.setupOpen) studio.closeSetup();
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { type: 'module', scope: import.meta.env.BASE_URL })
      .catch(() => undefined);
  });
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent<{ type?: string }>) => {
    if (event.data?.type === 'auth-required') void studio.onAuthRequired();
  });
}

void studio.init().catch(() => undefined).finally(() => {
  paint(studio.snapshot());
  window.setInterval(() => {
    if (document.visibilityState === 'visible') studio.tick();
  }, 250);
  resumeFrames();
});
