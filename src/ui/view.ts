import type { StudioSnapshot, TimerChoice } from '../app/studio';
import type { MixerLevels } from '../engine/mixer';

const RING = 2 * Math.PI * 54;

export function mount(root: HTMLElement): void {
  root.innerHTML = `
    <div class="app">
      <div id="reconnect" class="banner" hidden>
        <p>Drive session expired. Saved tracks and the synth keep going.</p>
        <button id="reconnect-btn" class="primary" type="button">Reconnect</button>
      </div>
      <div id="resume" class="resume" hidden>
        <p>Audio is paused. Tap resume after a call or a lock.</p>
        <button id="resume-btn" class="primary" type="button">Resume</button>
      </div>
      <header class="top">
        <div class="brand">
          <svg class="logo" viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="14" fill="#141820"/><circle cx="24" cy="24" r="14" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 25c3.5-7 6.5 7 10 0s6.5 7 10 0 6.5 7 8 0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
          <div>
            <p class="eyebrow">Personal studio</p>
            <h1>KB Brain Beats</h1>
          </div>
        </div>
        <div class="actions">
          <button id="mute-btn" class="ghost" type="button" aria-pressed="false">Mute</button>
          <button id="zen-btn" class="ghost" type="button" aria-pressed="false">Zen</button>
        </div>
      </header>
      <button id="zen-exit" class="ghost" type="button">Exit zen</button>
      <div class="shell">
        <section id="view-focus" class="view">
          <div id="presets" class="presets" role="list"></div>
          <div class="stage">
            <div class="ring-wrap">
              <svg class="ring" viewBox="0 0 120 120" aria-hidden="true">
                <circle class="ring-track" cx="60" cy="60" r="54"></circle>
                <circle id="ring" class="ring-value" cx="60" cy="60" r="54" stroke-dasharray="${RING.toFixed(3)}"></circle>
              </svg>
              <div class="clock-block">
                <p id="phase" class="phase">Ready</p>
                <div id="clock" class="clock">25:00</div>
              </div>
            </div>
            <button id="play" class="play" type="button" aria-label="Play" aria-pressed="false">
              <svg id="play-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.5v11l10-5.5z"/></svg>
            </button>
          </div>
          <canvas id="viz" class="viz" width="640" height="140" aria-hidden="true"></canvas>
          <div class="now">
            <p id="band" class="eyebrow">Beta · 14 Hz</p>
            <h2 id="track-title">Synth Studio</h2>
            <p id="track-sub">Synth Studio · works before Drive is connected</p>
          </div>
          <div class="transport">
            <button id="prev" class="icon-btn" type="button" aria-label="Previous">←</button>
            <button id="next" class="icon-btn" type="button" aria-label="Next">→</button>
          </div>
          <div class="side">
            <section class="panel" id="timer-panel">
              <h3>Timer</h3>
              <div id="timer-chips" class="chips"></div>
              <div id="sleep-chips" class="chips"></div>
              <div id="custom-grid" class="custom-grid" hidden>
                <label>Work<input id="custom-work" type="number" min="1" max="180" value="25" /></label>
                <label>Short<input id="custom-short" type="number" min="1" max="60" value="5" /></label>
                <label>Long<input id="custom-long" type="number" min="1" max="90" value="15" /></label>
                <label>Every<input id="custom-every" type="number" min="1" max="12" value="4" /></label>
              </div>
              <label class="check"><input id="auto-advance" type="checkbox" checked /> Auto-advance phases</label>
              <label class="field"><span>On a break</span>
                <select id="break-behavior">
                  <option value="ambient">Fade music, keep the bed</option>
                  <option value="continue">Keep the music</option>
                  <option value="pause">Pause the music</option>
                </select>
              </label>
              <p id="streak" class="meta"></p>
            </section>
            <section class="panel" id="binaural-panel">
              <h3>Entrainment</h3>
              <label class="slider"><span>Beat <b id="beat-readout">14 Hz</b></span>
                <input id="beat" type="range" min="1" max="42" step="0.5" value="14" />
              </label>
              <div class="seg" id="carriers"></div>
              <div class="seg" id="intensities"></div>
            </section>
            <section class="panel" id="mixer-panel">
              <h3>Mixer</h3>
              <div class="sliders" id="mixer"></div>
              <div class="actions">
                <input id="mix-name" class="searchy" type="text" maxlength="40" placeholder="Name this mix" />
                <button id="save-mix" class="primary" type="button">Save mix</button>
              </div>
            </section>
          </div>
        </section>
        <section id="view-library" class="view" hidden>
          <div class="library-wrap">
            <div class="actions">
              <label class="check"><input id="show-alts" type="checkbox" /> Show alternate takes</label>
              <span id="offline-bytes" class="meta"></span>
            </div>
            <div id="download" hidden>
              <p id="download-label" class="meta"></p>
              <div class="progress"><span id="download-bar"></span></div>
              <div class="actions">
                <button id="download-pause" class="ghost" type="button">Pause</button>
                <button id="download-resume" class="ghost" type="button">Resume</button>
              </div>
            </div>
            <div id="library"></div>
          </div>
        </section>
        <section id="view-settings" class="view" hidden>
          <div class="settings-wrap panel stack">
            <h3>Drive</h3>
            <p class="meta">The client ID is public by design. Nothing secret belongs in the app, and audio never leaves your Drive.</p>
            <label class="field"><span>OAuth client ID</span><input id="client-id" type="text" autocomplete="off" spellcheck="false" placeholder="Paste the Web client ID" /></label>
            <label class="field"><span>Folder link or ID</span><input id="folder-id" type="text" autocomplete="off" spellcheck="false" placeholder="Optional — discovered as KB Brain Beats" /></label>
            <div class="actions">
              <button id="save-connection" class="ghost" type="button">Save</button>
              <button id="connect" class="primary" type="button">Connect Drive</button>
              <button id="disconnect" class="ghost danger" type="button">Sign out</button>
            </div>
            <p id="connection" class="meta"></p>
            <label class="slider"><span>Crossfade <b id="crossfade-readout">8s</b></span>
              <input id="crossfade" type="range" min="0" max="12" step="0.5" value="8" />
            </label>
            <label class="slider"><span>Sleep fade <b id="sleep-fade-readout">45s</b></span>
              <input id="sleep-fade" type="range" min="30" max="60" step="1" value="45" />
            </label>
            <p id="storage" class="meta"></p>
            <div class="actions">
              <button id="sync-now" class="ghost" type="button">Sync now</button>
              <button id="open-setup" class="ghost" type="button">Setup guide</button>
            </div>
            <p class="keys"><kbd>Space</kbd> play <kbd>←</kbd><kbd>→</kbd> skip <kbd>M</kbd> mute <kbd>F</kbd> zen</p>
          </div>
        </section>
        <p id="toast" class="toast" role="status"></p>
        <nav class="tabs" aria-label="Sections">
          <button id="tab-focus" class="tab" type="button">Focus</button>
          <button id="tab-library" class="tab" type="button">Library</button>
          <button id="tab-settings" class="tab" type="button">Settings</button>
        </nav>
      </div>
    </div>
    <dialog id="setup">
      <div class="dialog-top">
        <div>
          <p class="eyebrow">One-time setup</p>
          <h2>Bring your own library</h2>
        </div>
        <button id="close-setup" class="ghost" type="button">Close</button>
      </div>
      <p>Synth Studio already plays binaural beats, noise beds, presets, and timers. Drive is only for your private audio.</p>
      <ol>
        <li>In Google Drive, create a folder named exactly <strong>KB Brain Beats</strong> at My Drive root. Inside it, add channel folders: Cinematic, Classic, Electronic, and Lo-Fi (or “Lofi Deep Focus”). Upload audio there. Do not put audio in this repository.</li>
        <li>In Google Cloud, create a project, enable the Drive API, and configure the OAuth consent screen as External / Testing with your own Google account as a test user.</li>
        <li>Create an OAuth client of type Web application. Add your GitHub Pages origin and <strong>http://localhost:5173</strong> as authorized JavaScript origins. There is no client secret.</li>
        <li>Paste that client ID into Settings and press Connect Drive. Scopes are read-only Drive plus the hidden app-data folder used for sync.</li>
        <li>Install the app to your Home Screen. iOS keeps offline storage more reliably for an installed web app. Testing-mode consent can expire after about a week; moving the consent screen to production (still unverified, one user) avoids that.</li>
      </ol>
      <p class="meta">Favorites, history, and settings sync through a private <strong>kb-beats-sync.json</strong> file in Drive’s app data folder. It is not visible in your Drive file list.</p>
    </dialog>
  `;
  const carriers = document.getElementById('carriers');
  const intensities = document.getElementById('intensities');
  const mixer = document.getElementById('mixer');
  const timers = document.getElementById('timer-chips');
  const sleeps = document.getElementById('sleep-chips');
  if (!carriers || !intensities || !mixer || !timers || !sleeps) return;
  for (const hz of [136, 200, 256]) {
    carriers.insertAdjacentHTML('beforeend', `<button class="chip" type="button" data-carrier="${hz}">${hz} Hz</button>`);
  }
  for (const level of [
    ['low', 'Low'],
    ['medium', 'Med'],
    ['high', 'High'],
  ] as const) {
    intensities.insertAdjacentHTML('beforeend', `<button class="chip" type="button" data-intensity="${level[0]}">${level[1]}</button>`);
  }
  const layers: { key: keyof MixerLevels; label: string }[] = [
    { key: 'music', label: 'Music' },
    { key: 'binaural', label: 'Binaural' },
    { key: 'brown', label: 'Brown' },
    { key: 'pink', label: 'Pink' },
    { key: 'drone', label: 'Drone' },
    { key: 'master', label: 'Master' },
  ];
  for (const layer of layers) {
    mixer.insertAdjacentHTML(
      'beforeend',
      `<label class="slider"><span>${layer.label} <b id="mix-${layer.key}">0</b></span><input data-layer="${layer.key}" type="range" min="0" max="1" step="0.01" /></label>`,
    );
  }
  const timerChoices: { id: TimerChoice; label: string }[] = [
    { id: '25/5', label: '25/5' },
    { id: '50/10', label: '50/10' },
    { id: '90/15', label: '90/15' },
    { id: 'custom', label: 'Custom' },
    { id: 'endless', label: 'Endless' },
  ];
  for (const choice of timerChoices) {
    timers.insertAdjacentHTML('beforeend', `<button class="chip" type="button" data-timer="${choice.id}">${choice.label}</button>`);
  }
  for (const choice of [
    ['sleep-15', '15m'],
    ['sleep-30', '30m'],
    ['sleep-45', '45m'],
    ['sleep-60', '60m'],
    ['sleep-track', 'End of track'],
  ] as const) {
    sleeps.insertAdjacentHTML('beforeend', `<button class="chip" type="button" data-timer="${choice[0]}">${choice[1]}</button>`);
  }
}

function text(id: string, value: string): void {
  const node = document.getElementById(id);
  if (node && node.textContent !== value) node.textContent = value;
}

function valueOf(id: string, value: string): void {
  const node = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
  if (!node || document.activeElement === node) return;
  if (node.value !== value) node.value = value;
}

let presetSignature = '';
let librarySignature = '';

export function paint(snapshot: StudioSnapshot): void {
  document.body.dataset.band = snapshot.band;
  document.body.classList.toggle('zen', snapshot.zen);
  document.body.classList.toggle('is-running', snapshot.running);
  text('phase', snapshot.phase);
  text('clock', snapshot.clock);
  text('band', `${snapshot.bandLabel} · ${snapshot.beatHz} Hz`);
  text('track-title', snapshot.trackTitle);
  text('track-sub', snapshot.trackSub);
  text('streak', `${snapshot.streak} day streak · ${snapshot.todayLabel}`);
  text('beat-readout', `${snapshot.beatHz} Hz`);
  text('crossfade-readout', `${snapshot.crossfadeSec}s`);
  text('sleep-fade-readout', `${snapshot.sleepFadeSec}s`);
  text('offline-bytes', `${snapshot.offlineBytes} saved`);
  text('storage', `${snapshot.storageLabel}${snapshot.persisted ? ' · persistent storage on' : ' · persistence not granted yet'}`);
  text('connection', snapshot.connected ? 'Drive connected' : snapshot.reconnect ? 'Reconnect required' : 'Synth Studio only');
  text('toast', snapshot.readOnly ? `${snapshot.error}`.trim() : snapshot.error);
  const ring = document.getElementById('ring');
  if (ring) ring.style.strokeDashoffset = String(RING * (1 - snapshot.ring));
  const play = document.getElementById('play');
  play?.setAttribute('aria-pressed', String(snapshot.running));
  play?.setAttribute('aria-label', snapshot.running ? 'Pause' : 'Play');
  const icon = document.getElementById('play-icon');
  if (icon) {
    icon.innerHTML = snapshot.running
      ? '<path d="M3 2h3.2v12H3zM9.8 2H13v12H9.8z"/>'
      : '<path d="M4 2.5v11l10-5.5z"/>';
  }
  press('zen-btn', snapshot.zen);
  press('mute-btn', snapshot.muted);
  text('mute-btn', snapshot.muted ? 'Muted' : 'Mute');
  const beat = document.getElementById('beat') as HTMLInputElement | null;
  if (beat && document.activeElement !== beat) beat.value = String(snapshot.beatHz);
  document.querySelectorAll<HTMLButtonElement>('[data-carrier]').forEach((button) => {
    button.setAttribute('aria-pressed', String(Number(button.dataset.carrier) === snapshot.carrierHz));
  });
  document.querySelectorAll<HTMLButtonElement>('[data-intensity]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.intensity === snapshot.intensity));
  });
  document.querySelectorAll<HTMLInputElement>('[data-layer]').forEach((input) => {
    const key = input.dataset.layer as keyof MixerLevels | undefined;
    if (!key || document.activeElement === input) return;
    input.value = String(snapshot.mixer[key]);
    text(`mix-${key}`, snapshot.mixer[key].toFixed(2));
  });
  document.querySelectorAll<HTMLButtonElement>('[data-timer]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.timer === snapshot.timerChoice));
  });
  const custom = document.getElementById('custom-grid');
  if (custom) custom.hidden = snapshot.timerChoice !== 'custom';
  valueOf('custom-work', String(snapshot.customWork));
  valueOf('custom-short', String(snapshot.customShort));
  valueOf('custom-long', String(snapshot.customLong));
  valueOf('custom-every', String(snapshot.customEvery));
  const auto = document.getElementById('auto-advance') as HTMLInputElement | null;
  if (auto && document.activeElement !== auto) auto.checked = snapshot.autoAdvance;
  valueOf('break-behavior', snapshot.breakBehavior);
  valueOf('crossfade', String(snapshot.crossfadeSec));
  valueOf('sleep-fade', String(snapshot.sleepFadeSec));
  const alts = document.getElementById('show-alts') as HTMLInputElement | null;
  if (alts && document.activeElement !== alts) alts.checked = snapshot.showAlts;
  valueOf('client-id', snapshot.clientId);
  valueOf('folder-id', snapshot.folderId);
  show('reconnect', snapshot.reconnect);
  show('resume', snapshot.suspended);
  show('view-focus', snapshot.view === 'focus');
  show('view-library', snapshot.view === 'library');
  show('view-settings', snapshot.view === 'settings');
  current('tab-focus', snapshot.view === 'focus');
  current('tab-library', snapshot.view === 'library');
  current('tab-settings', snapshot.view === 'settings');
  const setup = document.getElementById('setup') as HTMLDialogElement | null;
  if (setup) {
    if (snapshot.setupOpen && !setup.open) setup.showModal();
    if (!snapshot.setupOpen && setup.open) setup.close();
  }
  const presetKey = snapshot.presets.map((preset) => `${preset.id}:${preset.name}:${preset.id === snapshot.presetId}`).join('|');
  if (presetKey !== presetSignature) {
    presetSignature = presetKey;
    const host = document.getElementById('presets');
    if (host) {
      host.innerHTML = snapshot.presets
        .map((preset) => {
          const chip = `<button class="chip" type="button" data-preset="${preset.id}" aria-pressed="${preset.id === snapshot.presetId}">${escapeHtml(preset.name)}${preset.custom ? '<small>Custom</small>' : ''}</button>`;
          if (!preset.custom) return chip;
          return `<span class="actions">${chip}<button class="mini" type="button" data-delete-preset="${preset.id}" aria-label="Delete ${escapeHtml(preset.name)}">×</button></span>`;
        })
        .join('');
    }
  } else {
    document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.preset === snapshot.presetId));
    });
  }
  paintLibrary(snapshot);
  paintDownload(snapshot);
}

function paintDownload(snapshot: StudioSnapshot): void {
  const box = document.getElementById('download');
  if (!box) return;
  box.hidden = !snapshot.download;
  if (!snapshot.download) return;
  text(
    'download-label',
    `${snapshot.download.title} · ${Math.round(snapshot.download.ratio * 100)}%${snapshot.download.queued ? ` · ${snapshot.download.queued} queued` : ''}`,
  );
  const bar = document.getElementById('download-bar');
  if (bar) bar.style.width = `${Math.round(snapshot.download.ratio * 100)}%`;
}

function paintLibrary(snapshot: StudioSnapshot): void {
  const signature = JSON.stringify(snapshot.channels.map((channel) => [channel.id, channel.count, channel.tracks.map((track) => [track.key, track.offline, track.favorite, track.alt])]));
  if (signature === librarySignature && snapshot.view !== 'library') return;
  if (signature === librarySignature) return;
  librarySignature = signature;
  const host = document.getElementById('library');
  if (!host) return;
  if (snapshot.channels.every((channel) => channel.demo)) {
    host.innerHTML = `<p class="meta">These are synth beds. Connect Drive to stream your own channel folders. Alternate takes are tagged and can be hidden.</p>${snapshot.channels
      .map(
        (channel) => `<article class="channel"><header><h3><i class="swatch" style="background:${channel.accent}"></i>${escapeHtml(channel.name)}</h3><button class="chip" type="button" data-play-channel="${channel.id}">Play bed</button></header><p>${escapeHtml(channel.blurb)}</p></article>`,
      )
      .join('')}`;
    return;
  }
  host.innerHTML = snapshot.channels
    .map((channel) => {
      const tracks = channel.tracks
        .map(
          (track) => `<div class="track"><div><strong>${escapeHtml(track.title)}</strong>${track.alt ? '<em>Alt</em>' : ''}<div class="meta">${escapeHtml(track.session)} · ${escapeHtml(track.sizeLabel)}${track.offline ? ' · offline' : ''}</div></div><div class="row-actions"><button class="mini" type="button" data-fav="${track.key}" aria-pressed="${track.favorite}">${track.favorite ? 'Saved' : 'Save'}</button><button class="mini" type="button" data-download="${track.key}">${track.offline ? 'Saved' : 'Download'}</button>${track.offline ? `<button class="mini" type="button" data-delete="${track.key}">Remove</button>` : ''}</div></div>`,
        )
        .join('');
      return `<article class="channel"><header><div><h3><i class="swatch" style="background:${channel.accent}"></i>${escapeHtml(channel.name)}</h3><p>${channel.count} tracks · ${escapeHtml(channel.blurb)}</p></div><div class="row-actions"><button class="chip" type="button" data-play-channel="${channel.id}">Play</button><button class="mini" type="button" data-download-channel="${channel.id}">Download</button><button class="mini" type="button" data-delete-channel="${channel.id}">Clear</button></div></header>${tracks || '<p class="meta">No audio in this folder yet.</p>'}</article>`;
    })
    .join('');
}

function press(id: string, on: boolean): void {
  document.getElementById(id)?.setAttribute('aria-pressed', String(on));
}
function show(id: string, on: boolean): void {
  const node = document.getElementById(id);
  if (node) node.hidden = !on;
}
function current(id: string, on: boolean): void {
  const node = document.getElementById(id);
  if (!node) return;
  if (on) node.setAttribute('aria-current', 'page');
  else node.removeAttribute('aria-current');
}
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}

export function drawVisualizer(canvas: HTMLCanvasElement, bars: Uint8Array | null, accent: string, reduceMotion: boolean): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  const width = canvas.width;
  const height = canvas.height;
  context.clearRect(0, 0, width, height);
  context.strokeStyle = accent;
  context.lineWidth = 3;
  context.beginPath();
  const time = reduceMotion ? 0 : performance.now() / 1000;
  const bins = bars?.length ?? 0;
  let energy = 0;
  if (bars) {
    for (let i = 0; i < bins; i++) energy += bars[i] ?? 0;
    energy = bins ? energy / bins / 255 : 0;
  }
  for (let x = 0; x <= width; x += 6) {
    const t = x / width;
    const bin = bars ? bars[Math.floor(t * Math.min(bins, 48))] ?? 0 : 0;
    const wave = Math.sin(t * Math.PI * 3 + time * 1.4) * (10 + energy * 28);
    const y = height / 2 + wave + (bin / 255 - 0.2) * 18;
    if (x === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.globalAlpha = 0.85;
  context.stroke();
  context.globalAlpha = 1;
}

