import { AudioEngine, type DemoChannel } from '../engine/audio-engine';
import { bandForHz, bandLabel, clampBeatHz, normalizeCarrier, type CarrierHz, type Intensity } from '../engine/binaural';
import { formatElapsed, formatRemaining } from '../engine/clock';
import { clampCrossfade, shouldPrimeNext } from '../engine/crossfade';
import { clampSleepFadeMs, withMixer, type MixerLevels } from '../engine/mixer';
import {
  applyPreset,
  BUILTIN_PRESETS,
  customPresetFrom,
  getPreset,
  type ChannelId,
  type Preset,
} from '../engine/presets';
import { emptyBag, takeNext, type BagState } from '../engine/shuffle';
import {
  armSleepToTrackEnd,
  catchUp,
  elapsedFocusMs,
  initialTimer,
  pauseTimer,
  phaseLabel,
  PRESET_25_5,
  PRESET_50_10,
  PRESET_90_15,
  remainingMs,
  resumeTimer,
  startEndless,
  startPomodoro,
  startSleep,
  stopTimer,
  type Phase,
  type PomodoroConfig,
  type TimerEffect,
  type TimerState,
} from '../engine/timer';
import { DriveAuthError, listFiles } from '../drive/api';
import { childrenQuery, parseFolderId, rootFolderQuery } from '../drive/folder';
import {
  buildLibrary,
  CHANNEL_STYLES,
  FOLDER_MIME,
  rememberDuration,
  visibleTrackKeys,
  type LibraryIndex,
  type TrackRecord,
} from '../drive/indexer';
import {
  deleteOffline,
  downloadToCache,
  isOffline,
  requestPersistentStorage,
  storageEstimate,
  verifyOfflineSizes,
} from '../drive/offline';
import { requestAccessToken, revokeToken } from '../drive/oauth';
import { downloadDecision, formatBytes } from '../drive/downloads';
import { refreshDelayMs, tokenExpired, tokenNeedsRefresh, type StoredToken } from '../drive/token';
import { IDB_KEYS, idbGet, idbSet, idbDel } from '../storage/idb';
import { docsEqual, mergeSync, migrateSync } from '../sync/merge';
import { createSyncFile, findSyncFileId, readSyncFile, updateSyncFile } from '../sync/remote';
import { currentStreak, localDateFromEpoch, minutesByDate } from '../sync/streaks';
import { emptySync, favoriteActive, type SyncDoc } from '../sync/types';

export type TimerChoice =
  | '25/5'
  | '50/10'
  | '90/15'
  | 'custom'
  | 'endless'
  | 'sleep-15'
  | 'sleep-30'
  | 'sleep-45'
  | 'sleep-60'
  | 'sleep-track';

export type BreakBehavior = 'ambient' | 'continue' | 'pause';
export type AppView = 'focus' | 'library' | 'settings';

export interface TrackRow {
  key: string;
  title: string;
  session: string;
  alt: boolean;
  sizeLabel: string;
  offline: boolean;
  favorite: boolean;
  fileId: string;
}

export interface ChannelCard {
  id: string;
  name: string;
  accent: string;
  blurb: string;
  count: number;
  demo: boolean;
  tracks: TrackRow[];
}

export interface StudioSnapshot {
  band: string;
  bandLabel: string;
  presetId: string;
  presets: { id: string; name: string; custom: boolean }[];
  phase: string;
  clock: string;
  ring: number;
  running: boolean;
  trackTitle: string;
  trackSub: string;
  zen: boolean;
  muted: boolean;
  showAlts: boolean;
  mixer: MixerLevels;
  beatHz: number;
  carrierHz: CarrierHz;
  intensity: Intensity;
  connected: boolean;
  reconnect: boolean;
  demo: boolean;
  view: AppView;
  channels: ChannelCard[];
  download: { title: string; ratio: number; paused: boolean; queued: number } | null;
  storageLabel: string;
  persisted: boolean;
  offlineBytes: string;
  streak: number;
  todayLabel: string;
  clientId: string;
  folderId: string;
  autoAdvance: boolean;
  breakBehavior: BreakBehavior;
  crossfadeSec: number;
  sleepFadeSec: number;
  timerChoice: TimerChoice;
  customWork: number;
  customShort: number;
  customLong: number;
  customEvery: number;
  setupOpen: boolean;
  suspended: boolean;
  error: string;
  readOnly: boolean;
}

interface Settings {
  clientId: string;
  folderId: string;
  showAlts: boolean;
  crossfadeSec: number;
  sleepFadeMs: number;
  autoAdvance: boolean;
  breakBehavior: BreakBehavior;
  capBytes: number;
  setupSeen: boolean;
  presetId: string;
  timerChoice: TimerChoice;
  customWork: number;
  customShort: number;
  customLong: number;
  customEvery: number;
  beatHz: number;
  carrierHz: CarrierHz;
  intensity: Intensity;
  mixer: MixerLevels;
  channelId: string;
}

interface OfflineEntry {
  fileId: string;
  size: number;
  key: string;
}

interface DownloadJob {
  fileId: string;
  size: number;
  title: string;
  key: string;
}

const DEMO_CHANNELS = new Set<string>(['cinematic', 'classic', 'electronic', 'lofi']);

function demoChannel(id: string): DemoChannel {
  return DEMO_CHANNELS.has(id) ? (id as DemoChannel) : 'lofi';
}

function streamUrl(fileId: string): string {
  return new URL(`${import.meta.env.BASE_URL}gdrive-stream/${encodeURIComponent(fileId)}`, location.origin).toString();
}

function pomodoroFor(choice: TimerChoice, custom: PomodoroConfig, autoAdvance: boolean): PomodoroConfig | null {
  const base =
    choice === '50/10' ? PRESET_50_10 : choice === '90/15' ? PRESET_90_15 : choice === 'custom' ? custom : PRESET_25_5;
  if (choice === 'endless' || choice.startsWith('sleep')) return null;
  return { ...base, autoAdvance };
}

export class Studio {
  timer: TimerState = initialTimer();
  mixer: MixerLevels = applyPreset(BUILTIN_PRESETS[0]!).mixer;
  presetId = 'deep-focus';
  beatHz = 14;
  carrierHz: CarrierHz = 200;
  intensity: Intensity = 'medium';
  channelId = 'electronic';
  crossfadeSec = 8;
  showAlts = false;
  zen = false;
  muted = false;
  autoAdvance = true;
  breakBehavior: BreakBehavior = 'ambient';
  view: AppView = 'focus';
  library: LibraryIndex | null = null;
  syncDoc: SyncDoc = emptySync('device', Date.now());
  token: StoredToken | null = null;
  clientId = '';
  folderId = '';
  reconnect = false;
  demo = true;
  trackKey: string | null = null;
  trackTitle = 'Synth Studio';
  error = '';
  setupOpen = false;
  suspended = false;
  readOnly = false;
  sleepFadeMs = 45_000;
  timerChoice: TimerChoice = '25/5';
  customWork = 25;
  customShort = 5;
  customLong = 15;
  customEvery = 4;
  capBytes = 2 * 1024 * 1024 * 1024;
  storage = { usage: 0, quota: 0, persisted: false };
  downloadPaused = false;

  private engine: AudioEngine;
  private bag: BagState<string> = emptyBag();
  private listeners = new Set<() => void>();
  private deviceId = '';
  private offline: OfflineEntry[] = [];
  private jobs: DownloadJob[] = [];
  private activeJob: (DownloadJob & { loaded: number; total: number }) | null = null;
  private pumping = false;
  private abort: AbortController | null = null;
  private syncHandle = 0;
  private refreshHandle = 0;
  private syncFileId: string | null = null;
  private primedKey: string | null = null;
  private mediaBound = false;
  private setupSeen = false;
  private pendingSeek: number | null = null;

  constructor(engine: AudioEngine) {
    this.engine = engine;
    this.engine.onState = (state) => {
      this.suspended = state === 'suspended' && this.timer.running;
      this.emit();
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  async init(): Promise<void> {
    this.deviceId = (await idbGet<string>(IDB_KEYS.deviceId)) ?? crypto.randomUUID();
    await idbSet(IDB_KEYS.deviceId, this.deviceId);
    const settings = await idbGet<Settings>(IDB_KEYS.settings);
    if (settings) this.applySettings(settings);
    const storedSync = await idbGet<unknown>(IDB_KEYS.sync);
    this.syncDoc = storedSync
      ? migrateSync(storedSync, this.deviceId, Date.now()).doc
      : emptySync(this.deviceId, Date.now());
    this.applySyncedPrefs();
    this.library = (await idbGet<LibraryIndex>(IDB_KEYS.library)) ?? null;
    const storedTimer = await idbGet<TimerState>(IDB_KEYS.timer);
    if (storedTimer) {
      const caught = catchUp(storedTimer, Date.now());
      this.timer = caught.state;
      this.consume(caught.effects);
    }
    this.token = (await idbGet<StoredToken>(IDB_KEYS.token)) ?? null;
    if (this.token && tokenExpired(this.token.expiresAt, Date.now())) this.reconnect = true;
    else if (this.token) this.scheduleRefresh();
    this.offline = (await idbGet<OfflineEntry[]>(IDB_KEYS.offlineIndex)) ?? [];
    if (this.offline.length) {
      const missing = await verifyOfflineSizes(this.offline);
      if (missing.length) {
        this.offline = this.offline.filter((entry) => !missing.includes(entry.fileId));
        await idbSet(IDB_KEYS.offlineIndex, this.offline);
        this.error = 'Some saved tracks are missing from this device. Download them again when you are online.';
      }
    }
    this.storage = await storageEstimate().catch(() => this.storage);
    if (this.token && !tokenExpired(this.token.expiresAt, Date.now())) {
      void this.refreshLibrary();
      void this.syncNow();
    }
    if (!this.setupSeen) this.setupOpen = true;
    this.bindMediaSession();
    this.emit();
  }

  snapshot(now = Date.now()): StudioSnapshot {
    const custom = this.syncDoc.customPresets
      .filter((preset) => !preset.deleted)
      .map((preset) => ({ id: preset.id, name: preset.name, custom: true }));
    const today = localDateFromEpoch(now, Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
    const minutes = minutesByDate(this.syncDoc);
    return {
      band: bandForHz(this.beatHz),
      bandLabel: bandLabel(bandForHz(this.beatHz)),
      presetId: this.presetId,
      presets: [...BUILTIN_PRESETS.map((preset) => ({ id: preset.id, name: preset.name, custom: false })), ...custom],
      phase: this.timer.kind === 'idle' ? 'Ready' : phaseLabel(this.timer.phase, this.timer.kind),
      clock: this.clockText(now),
      ring: this.ring(now),
      running: this.timer.running,
      trackTitle: this.trackTitle,
      trackSub: this.demo
        ? this.trackTitle === 'Synth Studio'
          ? 'Binaural, beds, and timers — your Drive library is optional'
          : 'Generated in the browser'
        : this.channelName(),
      zen: this.zen,
      muted: this.muted,
      showAlts: this.showAlts,
      mixer: this.mixer,
      beatHz: this.beatHz,
      carrierHz: this.carrierHz,
      intensity: this.intensity,
      connected: Boolean(this.token) && !this.reconnect,
      reconnect: this.reconnect,
      demo: this.demo,
      view: this.view,
      channels: this.channelCards(),
      download: this.activeJob
        ? {
            title: this.activeJob.title,
            ratio: this.activeJob.total ? this.activeJob.loaded / this.activeJob.total : 0,
            paused: this.downloadPaused,
            queued: this.jobs.length,
          }
        : this.jobs.length
          ? { title: 'Queued', ratio: 0, paused: this.downloadPaused, queued: this.jobs.length }
          : null,
      storageLabel:
        this.storage.quota > 0
          ? `${formatBytes(this.storage.usage)} of ${formatBytes(this.storage.quota)}`
          : 'Storage estimate unavailable',
      persisted: this.storage.persisted,
      offlineBytes: formatBytes(this.offline.reduce((sum, entry) => sum + entry.size, 0)),
      streak: currentStreak(this.syncDoc, today),
      todayLabel: `${Math.round(minutes[today] ?? 0)} min today`,
      clientId: this.clientId,
      folderId: this.folderId,
      autoAdvance: this.autoAdvance,
      breakBehavior: this.breakBehavior,
      crossfadeSec: this.crossfadeSec,
      sleepFadeSec: Math.round(this.sleepFadeMs / 1000),
      timerChoice: this.timerChoice,
      customWork: this.customWork,
      customShort: this.customShort,
      customLong: this.customLong,
      customEvery: this.customEvery,
      setupOpen: this.setupOpen,
      suspended: this.suspended,
      error: this.error,
      readOnly: this.readOnly,
    };
  }

  tick(): void {
    const step = catchUp(this.timer, Date.now());
    const changed = step.effects.length > 0 || step.state.phase !== this.timer.phase;
    this.timer = step.state;
    if (step.effects.length) this.consume(step.effects);
    if (changed) void this.persistTimer();
    this.publishPosition();
    this.emit();
  }

  async togglePlay(): Promise<void> {
    this.error = '';
    await this.engine.unlock();
    this.suspended = false;
    if (this.timer.running) {
      this.timer = pauseTimer(this.timer, Date.now());
      await this.engine.suspend();
      this.publishPlaybackState();
      await this.persistTimer();
      this.emit();
      return;
    }
    const fresh = this.timer.kind === 'idle';
    if (fresh) this.beginTimer(Date.now());
    else {
      this.timer = resumeTimer(this.timer, Date.now());
      if (this.timer.kind === 'sleep') this.armFade();
    }
    await this.engine.resume();
    this.engine.setBinaural(this.carrierHz, this.beatHz);
    this.engine.setMixer(this.mixer);
    this.engine.setMuted(this.muted);
    if (fresh || this.engine.activeElement().paused) await this.startLayer(false);
    this.applyBreak(this.timer.phase);
    this.publishPlaybackState();
    await this.persistTimer();
    this.emit();
  }

  async next(): Promise<void> {
    await this.engine.unlock();
    await this.startLayer(true);
    this.emit();
  }

  async prev(): Promise<void> {
    await this.engine.unlock();
    const history = this.bag.history;
    if (history.length < 2) {
      const deck = this.engine.activeElement();
      if (deck.src && deck.currentTime > 2) deck.currentTime = 0;
      return;
    }
    const previous = history[history.length - 2] ?? null;
    const current = history[history.length - 1];
    this.bag = {
      remaining: current ? [current, ...this.bag.remaining] : this.bag.remaining,
      history: history.slice(0, -1),
    };
    this.trackKey = previous;
    await this.startLayer(false);
    this.emit();
  }

  toggleMute(): void {
    this.muted = !this.muted;
    this.engine.setMuted(this.muted);
    this.emit();
  }

  toggleZen(): void {
    this.zen = !this.zen;
    this.emit();
  }

  setView(view: AppView): void {
    this.view = view;
    if (view === 'settings') void this.refreshStorage();
    this.emit();
  }

  selectPreset(id: string): void {
    const custom = this.customPreset(id);
    const preset = custom ?? getPreset(id);
    if (!preset) return;
    const applied = applyPreset(preset, this.autoAdvance);
    this.presetId = preset.id;
    this.channelId = applied.channel;
    this.beatHz = applied.beatHz;
    this.carrierHz = applied.carrierHz;
    this.intensity = applied.intensity;
    this.mixer = applied.mixer;
    this.crossfadeSec = applied.crossfadeSec;
    if (applied.timerKind === 'endless') this.timerChoice = 'endless';
    else if (applied.timerKind === 'sleep') this.timerChoice = `sleep-${applied.sleepMin ?? 45}` as TimerChoice;
    else if (applied.preset.timer.work === 50) this.timerChoice = '50/10';
    else if (applied.preset.timer.work === 90) this.timerChoice = '90/15';
    else this.timerChoice = '25/5';
    const wasRunning = this.timer.running;
    const stopped = stopTimer(this.timer, Date.now());
    this.consume(stopped.effects);
    this.timer = initialTimer(applied.pomodoro ?? this.customConfig());
    if (wasRunning) this.beginTimer(Date.now());
    this.engine.setMixer(this.mixer);
    this.engine.setBinaural(this.carrierHz, this.beatHz);
    this.engine.setMusicDucked(false);
    this.bag = emptyBag();
    if (wasRunning) void this.startLayer(true).then(() => this.emit());
    void this.persistSettings();
    void this.persistTimer();
    this.emit();
  }

  setBeat(hz: number): void {
    this.beatHz = clampBeatHz(hz);
    this.engine.setBinaural(this.carrierHz, this.beatHz);
    this.emit();
  }

  setCarrier(hz: number): void {
    this.carrierHz = normalizeCarrier(hz);
    this.engine.setBinaural(this.carrierHz, this.beatHz);
    this.emit();
  }

  setIntensity(level: Intensity): void {
    this.intensity = level;
    const fader = level === 'low' ? 0.28 : level === 'high' ? 0.72 : 0.5;
    this.mixer = withMixer(this.mixer, { binaural: fader });
    this.engine.setMixer(this.mixer);
    this.emit();
  }

  setLayer(layer: keyof MixerLevels, value: number): void {
    this.mixer = withMixer(this.mixer, { [layer]: value });
    if (layer === 'binaural') {
      this.intensity = value < 0.38 ? 'low' : value > 0.62 ? 'high' : 'medium';
    }
    this.engine.setMixer(this.mixer);
    this.emit();
  }

  setTimerChoice(choice: TimerChoice): void {
    this.timerChoice = choice;
    if (this.timer.running) return;
    this.timer = initialTimer(this.customConfig());
    this.emit();
  }

  setCustom(field: 'work' | 'short' | 'long' | 'every', value: number): void {
    const safe = Number.isFinite(value) ? value : 0;
    if (field === 'work') this.customWork = Math.min(180, Math.max(1, safe));
    if (field === 'short') this.customShort = Math.min(60, Math.max(1, safe));
    if (field === 'long') this.customLong = Math.min(90, Math.max(1, safe));
    if (field === 'every') this.customEvery = Math.min(12, Math.max(1, Math.round(safe)));
    this.timerChoice = 'custom';
    if (!this.timer.running) this.timer = initialTimer(this.customConfig());
    this.emit();
  }

  setAutoAdvance(on: boolean): void {
    this.autoAdvance = on;
    this.timer = { ...this.timer, config: { ...this.timer.config, autoAdvance: on } };
    void this.persistSettings();
    this.emit();
  }

  setBreakBehavior(value: BreakBehavior): void {
    this.breakBehavior = value;
    this.applyBreak(this.timer.phase);
    void this.persistSettings();
    this.emit();
  }

  setCrossfade(seconds: number): void {
    this.crossfadeSec = clampCrossfade(seconds);
    this.writePref('crossfadeSec', this.crossfadeSec);
    void this.persistSettings();
    this.emit();
  }

  setSleepFade(seconds: number): void {
    this.sleepFadeMs = clampSleepFadeMs(seconds * 1000);
    void this.persistSettings();
    this.emit();
  }

  setShowAlts(on: boolean): void {
    this.showAlts = on;
    this.bag = emptyBag();
    this.writePref('showAlts', on);
    void this.persistSettings();
    this.emit();
  }

  saveMix(name: string): void {
    const trimmed = name.trim();
    if (!trimmed) return;
    const preset = customPresetFrom({
      id: crypto.randomUUID(),
      name: trimmed,
      channel: this.asChannel(this.channelId),
      beatHz: this.beatHz,
      carrierHz: this.carrierHz,
      intensity: this.intensity,
      ambient: { brown: this.mixer.brown, pink: this.mixer.pink, drone: this.mixer.drone },
      crossfadeSec: this.crossfadeSec,
      timer: this.timerSpec(),
    });
    this.syncDoc.customPresets.push({
      id: preset.id,
      name: preset.name,
      updatedAt: Date.now(),
      deleted: false,
      channel: preset.channel,
      beatHz: preset.beatHz,
      carrierHz: preset.carrierHz,
      intensity: preset.intensity,
      ambient: preset.ambient,
      timer: preset.timer,
    });
    this.presetId = preset.id;
    this.touchSync();
    this.emit();
  }

  deleteCustom(id: string): void {
    this.syncDoc.customPresets = this.syncDoc.customPresets.map((preset) =>
      preset.id === id ? { ...preset, deleted: true, updatedAt: Date.now() } : preset,
    );
    if (this.presetId === id) this.presetId = 'deep-focus';
    this.touchSync();
    this.emit();
  }

  toggleFavorite(key: string): void {
    const current = this.syncDoc.favorites[key];
    const now = Date.now();
    if (current && favoriteActive(current)) this.syncDoc.favorites[key] = { addedAt: current.addedAt, removedAt: now };
    else this.syncDoc.favorites[key] = { addedAt: now, removedAt: current?.removedAt ?? null };
    this.touchSync();
    this.emit();
  }

  async saveConnection(clientId: string, folderInput: string): Promise<void> {
    this.clientId = clientId.trim();
    const parsed = parseFolderId(folderInput);
    this.folderId = parsed ?? '';
    if (folderInput.trim() && !parsed) this.error = 'That folder link does not contain a Drive folder id.';
    else this.error = '';
    await this.persistSettings();
    this.emit();
  }

  async connect(): Promise<void> {
    if (!this.clientId) {
      this.error = 'Add your Google OAuth Client ID in Settings first.';
      this.view = 'settings';
      this.emit();
      return;
    }
    try {
      const token = await requestAccessToken(this.clientId, 'consent');
      await this.acceptToken(token);
      await this.refreshLibrary();
      await this.syncNow();
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Sign-in failed';
    }
    this.emit();
  }

  async reconnectNow(): Promise<void> {
    await this.connect();
  }

  async disconnect(): Promise<void> {
    if (this.token) {
      try {
        await revokeToken(this.token.accessToken);
      } catch {
        /* Revoke is best-effort. Local credentials are cleared either way. */
      }
    }
    this.token = null;
    this.reconnect = false;
    this.library = null;
    await idbDel(IDB_KEYS.token);
    await idbDel(IDB_KEYS.library);
    window.clearTimeout(this.refreshHandle);
    this.demo = true;
    this.trackTitle = 'Synth Studio';
    this.emit();
  }

  async syncNow(): Promise<void> {
    if (!this.token || tokenExpired(this.token.expiresAt, Date.now())) return;
    try {
      const remoteId = this.syncFileId ?? (await findSyncFileId(this.token.accessToken));
      this.syncFileId = remoteId;
      const remoteRaw = remoteId ? await readSyncFile(this.token.accessToken, remoteId) : emptySync(this.deviceId, 0);
      const merged = mergeSync(this.syncDoc, remoteRaw ?? emptySync(this.deviceId, 0), Date.now());
      if (merged.readOnly) {
        this.readOnly = true;
        this.error = 'Sync data was written by a newer version of this app. Update before changing favorites or history.';
        this.emit();
        return;
      }
      this.readOnly = false;
      this.syncDoc = merged.doc;
      this.applySyncedPrefs();
      if (!remoteId || !docsEqual(merged.doc, migrateSync(remoteRaw ?? emptySync(this.deviceId, 0), this.deviceId, Date.now()).doc)) {
        const id = remoteId ?? (await createSyncFile(this.token.accessToken, this.syncDoc));
        this.syncFileId = id;
        if (remoteId) await updateSyncFile(this.token.accessToken, id, this.syncDoc);
        const echoed = await readSyncFile(this.token.accessToken, id);
        const again = mergeSync(this.syncDoc, echoed ?? this.syncDoc, Date.now());
        this.syncDoc = again.doc;
        if (!again.readOnly && echoed && !docsEqual(again.doc, migrateSync(echoed, this.deviceId, Date.now()).doc)) {
          await updateSyncFile(this.token.accessToken, id, this.syncDoc);
        }
      }
      await idbSet(IDB_KEYS.sync, this.syncDoc);
    } catch (error) {
      if (error instanceof DriveAuthError) {
        this.reconnect = true;
      } else if (this.token) {
        this.error = 'Sync will retry when Drive is reachable.';
      }
    }
    this.emit();
  }

  async refreshLibrary(): Promise<void> {
    if (!this.token) return;
    try {
      let root = this.folderId;
      if (!root) {
        const found = await listFiles(this.token.accessToken, rootFolderQuery());
        if (found.length !== 1) {
          this.error =
            found.length === 0
              ? 'No folder named KB Brain Beats at the root of My Drive. Paste a folder link in Settings.'
              : 'Several folders share that name. Paste the one you want in Settings.';
          this.view = 'settings';
          this.emit();
          return;
        }
        root = found[0]?.id ?? '';
        this.folderId = root;
        await this.persistSettings();
      }
      const query = childrenQuery(root);
      if (!query) return;
      const children = await listFiles(this.token.accessToken, query);
      const entries = [...children];
      for (const folder of children.filter((file) => file.mimeType === FOLDER_MIME)) {
        const innerQuery = childrenQuery(folder.id);
        if (!innerQuery) continue;
        const inner = await listFiles(this.token.accessToken, innerQuery);
        entries.push(...inner.map((file) => ({ ...file, parents: file.parents?.length ? file.parents : [folder.id] })));
      }
      const previous = this.library;
      let library = buildLibrary(root, entries, Date.now());
      if (previous) {
        for (const track of Object.values(library.tracks)) {
          const prior = Object.values(previous.tracks).find((item) => item.fileId === track.fileId);
          if (prior?.durationSec) track.durationSec = prior.durationSec;
        }
      }
      this.library = library;
      this.demo = visibleTrackKeys(library, this.channelId, this.showAlts).length === 0;
      await idbSet(IDB_KEYS.library, library);
      this.error = '';
    } catch (error) {
      if (error instanceof DriveAuthError) this.reconnect = true;
      else this.error = error instanceof Error ? error.message : 'Could not read the Drive folder.';
    }
    this.emit();
  }

  async playChannel(channelId: string): Promise<void> {
    this.channelId = channelId;
    this.bag = emptyBag();
    this.trackKey = null;
    if (this.timer.running) {
      await this.engine.unlock();
      await this.startLayer(true);
      this.emit();
      return;
    }
    await this.togglePlay();
  }

  downloadTrack(key: string): void {
    const track = this.library?.tracks[key];
    if (!track) return;
    this.enqueue([track]);
  }

  downloadChannel(channelId: string): void {
    if (!this.library) return;
    const keys = visibleTrackKeys(this.library, channelId, true);
    this.enqueue(keys.map((key) => this.library?.tracks[key]).filter((track): track is TrackRecord => Boolean(track)));
  }

  async deleteTrack(key: string): Promise<void> {
    const track = this.library?.tracks[key];
    if (!track) return;
    await deleteOffline(track.fileId);
    this.offline = this.offline.filter((entry) => entry.fileId !== track.fileId);
    await idbSet(IDB_KEYS.offlineIndex, this.offline);
    this.storage = await storageEstimate().catch(() => this.storage);
    this.emit();
  }

  async deleteChannel(channelId: string): Promise<void> {
    if (!this.library) return;
    const tracks = visibleTrackKeys(this.library, channelId, true)
      .map((key) => this.library?.tracks[key])
      .filter((track): track is TrackRecord => Boolean(track));
    for (const track of tracks) await deleteOffline(track.fileId);
    const ids = new Set(tracks.map((track) => track.fileId));
    this.offline = this.offline.filter((entry) => !ids.has(entry.fileId));
    await idbSet(IDB_KEYS.offlineIndex, this.offline);
    this.storage = await storageEstimate().catch(() => this.storage);
    this.emit();
  }

  pauseDownloads(): void {
    this.downloadPaused = true;
    this.abort?.abort();
    this.emit();
  }

  resumeDownloads(): void {
    this.downloadPaused = false;
    void this.pump();
  }

  dismissError(): void {
    this.error = '';
    this.emit();
  }

  closeSetup(): void {
    this.setupOpen = false;
    this.setupSeen = true;
    void this.persistSettings();
    this.emit();
  }

  openSetup(): void {
    this.setupOpen = true;
    this.emit();
  }

  noteDuration(durationSec: number): void {
    if (!this.library || !this.trackKey || !Number.isFinite(durationSec)) return;
    this.library = rememberDuration(this.library, this.trackKey, durationSec);
    void idbSet(IDB_KEYS.library, this.library);
    if (this.timerChoice === 'sleep-track' && this.timer.kind === 'sleep') {
      const deck = this.engine.activeElement();
      const ends = Date.now() + Math.max(0, durationSec - deck.currentTime) * 1000;
      this.timer = armSleepToTrackEnd(this.timer, Date.now(), ends, this.sleepFadeMs);
      this.armFade();
    }
    if (this.pendingSeek != null) {
      const deck = this.engine.activeElement();
      deck.currentTime = Math.min(this.pendingSeek, Math.max(0, durationSec - 0.25));
      this.pendingSeek = null;
    }
  }

  maybePrime(deck: HTMLAudioElement): void {
    if (this.demo || deck !== this.engine.activeElement()) return;
    if (!shouldPrimeNext(deck.currentTime, deck.duration, this.primedKey != null)) return;
    const nextKey = this.peekNext();
    const track = nextKey ? this.library?.tracks[nextKey] : undefined;
    if (!track) return;
    this.engine.prime(streamUrl(track.fileId));
    this.primedKey = nextKey;
  }

  async onAuthRequired(): Promise<void> {
    const deck = this.engine.activeElement();
    const position = deck.currentTime;
    const refreshed = await this.silentRefresh();
    if (!refreshed) {
      this.reconnect = true;
      this.emit();
      return;
    }
    if (!this.demo && this.trackKey && this.timer.running) {
      const track = this.library?.tracks[this.trackKey];
      if (track) {
        this.pendingSeek = position;
        await this.engine.playUrl(streamUrl(track.fileId), 0.4, position);
      }
    }
  }

  private async silentRefresh(): Promise<boolean> {
    if (!this.clientId) return false;
    try {
      const token = await requestAccessToken(this.clientId, '');
      await this.acceptToken(token);
      return true;
    } catch {
      return false;
    }
  }

  private async acceptToken(token: StoredToken): Promise<void> {
    this.token = token;
    this.reconnect = false;
    await idbSet(IDB_KEYS.token, token);
    this.scheduleRefresh();
  }

  private scheduleRefresh(): void {
    window.clearTimeout(this.refreshHandle);
    if (!this.token) return;
    const delay = Math.min(refreshDelayMs(this.token.expiresAt, Date.now()), 2_000_000_000);
    this.refreshHandle = window.setTimeout(() => {
      if (!this.token) return;
      if (tokenNeedsRefresh(this.token.expiresAt, Date.now())) {
        void this.silentRefresh().then((ok) => {
          if (!ok) {
            this.reconnect = true;
            this.emit();
          }
        });
      }
    }, delay);
  }

  private beginTimer(now: number): void {
    if (this.timerChoice === 'endless') {
      this.timer = startEndless(this.timer, now).state;
      return;
    }
    if (this.timerChoice.startsWith('sleep')) {
      if (this.timerChoice === 'sleep-track') {
        this.timer = {
          ...initialTimer(this.customConfig()),
          kind: 'sleep',
          phase: 'sleep',
          running: true,
          phaseStartedAt: now,
          sleepAnchor: 'end-of-track',
          sleepFadeMs: this.sleepFadeMs,
        };
        const deck = this.engine.activeElement();
        if (Number.isFinite(deck.duration) && deck.duration > 0) {
          const ends = now + Math.max(0, deck.duration - deck.currentTime) * 1000;
          this.timer = armSleepToTrackEnd(this.timer, now, ends, this.sleepFadeMs);
          this.armFade();
        }
        return;
      }
      const minutes = Number(this.timerChoice.slice('sleep-'.length));
      const started = startSleep(this.timer, now, minutes * 60_000, this.sleepFadeMs);
      this.timer = started.state;
      this.armFade();
      return;
    }
    const config = pomodoroFor(this.timerChoice, this.customConfig(), this.autoAdvance) ?? {
      ...PRESET_25_5,
      autoAdvance: this.autoAdvance,
    };
    this.timer = startPomodoro(this.timer, now, config).state;
  }

  private customConfig(): PomodoroConfig {
    return {
      workMs: this.customWork * 60_000,
      shortBreakMs: this.customShort * 60_000,
      longBreakMs: this.customLong * 60_000,
      longEvery: this.customEvery,
      autoAdvance: this.autoAdvance,
    };
  }

  private async startLayer(forceNext: boolean): Promise<void> {
    const keys = this.library ? visibleTrackKeys(this.library, this.channelId, this.showAlts) : [];
    if (keys.length === 0) {
      this.demo = true;
      this.trackTitle = `${this.channelName()} bed`;
      await this.engine.playDemo(demoChannel(this.channelId), this.crossfadeSec);
      this.publishMetadata();
      return;
    }
    let key = this.trackKey;
    if (forceNext || !key || !keys.includes(key)) {
      const next = takeNext(this.bag, keys);
      this.bag = next.state;
      key = next.item;
    }
    const track = key ? this.library?.tracks[key] : undefined;
    if (!track) return;
    this.demo = false;
    this.trackKey = track.key;
    this.trackTitle = track.title;
    this.primedKey = null;
    await this.engine.playUrl(streamUrl(track.fileId), this.crossfadeSec);
    this.publishMetadata();
  }

  private peekNext(): string | null {
    const keys = this.library ? visibleTrackKeys(this.library, this.channelId, this.showAlts) : [];
    if (keys.length === 0) return null;
    if (this.bag.remaining.length > 0) return this.bag.remaining[0] ?? null;
    const last = this.bag.history[this.bag.history.length - 1];
    return keys.find((key) => key !== last) ?? keys[0] ?? null;
  }

  private consume(effects: TimerEffect[]): void {
    for (const effect of effects) {
      if (effect.type === 'chime' || effect.type === 'sleep-done') this.engine.chime();
      if (effect.type === 'phase') this.applyBreak(effect.phase);
      if (effect.type === 'sleep-fade') this.armFade();
      if (effect.type === 'sleep-done') {
        void this.engine.release();
        this.demo = true;
      }
      if (effect.type === 'session') this.recordSession(effect.session.focusMs, effect.session.startedAt);
    }
  }

  private applyBreak(phase: Phase): void {
    const onBreak = phase === 'shortBreak' || phase === 'longBreak';
    const duck = onBreak && this.breakBehavior !== 'continue';
    this.engine.setMusicDucked(duck);
    if (onBreak && this.breakBehavior === 'pause') {
      this.engine.deckA.pause();
      this.engine.deckB.pause();
    } else if (!onBreak && this.timer.running && !this.demo) {
      const deck = this.engine.activeElement();
      if (deck.src && deck.paused) void deck.play().catch(() => undefined);
    }
  }

  private armFade(): void {
    if (this.timer.kind !== 'sleep' || this.timer.endsAt == null || this.timer.fadeAt == null) return;
    const now = Date.now();
    if (now >= this.timer.endsAt) return;
    const startIn = Math.max(0, (this.timer.fadeAt - now) / 1000);
    const fade = Math.max(0.3, (this.timer.endsAt - Math.max(now, this.timer.fadeAt)) / 1000);
    this.engine.scheduleSleepFade(startIn, fade);
  }

  private recordSession(focusMs: number, startedAt: number): void {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    this.syncDoc.sessions.push({
      id: crypto.randomUUID(),
      start: startedAt,
      focusSec: Math.max(1, Math.round(focusMs / 1000)),
      kind: this.timerChoice,
      presetId: this.presetId,
      channel: this.channelId,
      trackKeys: this.trackKey ? [this.trackKey] : [],
      localDate: localDateFromEpoch(startedAt, zone),
    });
    this.touchSync();
  }

  private touchSync(): void {
    this.syncDoc.updatedAt = Date.now();
    this.syncDoc.deviceId = this.deviceId;
    void idbSet(IDB_KEYS.sync, this.syncDoc);
    window.clearTimeout(this.syncHandle);
    this.syncHandle = window.setTimeout(() => void this.syncNow(), 5000);
  }

  async flushSync(): Promise<void> {
    window.clearTimeout(this.syncHandle);
    await this.syncNow();
  }

  private writePref(name: string, value: unknown): void {
    this.syncDoc.prefs[name] = { v: value, t: Date.now() };
    this.touchSync();
  }

  private applySyncedPrefs(): void {
    const show = this.syncDoc.prefs.showAlts;
    if (show && typeof show.v === 'boolean') this.showAlts = show.v;
    const crossfade = this.syncDoc.prefs.crossfadeSec;
    if (crossfade && typeof crossfade.v === 'number') this.crossfadeSec = clampCrossfade(crossfade.v);
  }

  private enqueue(tracks: TrackRecord[]): void {
    if (!this.token) {
      this.reconnect = true;
      this.error = 'Connect Google Drive before downloading.';
      this.emit();
      return;
    }
    const offlineBytes = this.offline.reduce((sum, entry) => sum + entry.size, 0);
    let running = offlineBytes;
    for (const track of tracks) {
      if (this.offline.some((entry) => entry.fileId === track.fileId)) continue;
      if (this.jobs.some((job) => job.fileId === track.fileId) || this.activeJob?.fileId === track.fileId) continue;
      const decision = downloadDecision({
        trackBytes: track.size,
        alreadyOfflineBytes: running,
        estimateQuota: this.storage.quota || undefined,
        estimateUsage: this.storage.usage || undefined,
        capBytes: this.capBytes,
      });
      if (!decision.ok) {
        this.error =
          decision.reason === 'quota'
            ? 'Not enough free space for that download.'
            : decision.reason === 'cap'
              ? 'That download would pass the 2 GB offline cap.'
              : 'That track has no size yet.';
        continue;
      }
      running += track.size;
      this.jobs.push({ fileId: track.fileId, size: track.size, title: track.title, key: track.key });
    }
    void this.pump();
    this.emit();
  }

  private async pump(): Promise<void> {
    if (this.pumping || this.downloadPaused) return;
    this.pumping = true;
    while (this.jobs.length > 0 && !this.downloadPaused) {
      const job = this.jobs[0];
      if (!job || !this.token) break;
      this.activeJob = { ...job, loaded: 0, total: job.size || 1 };
      this.abort = new AbortController();
      this.emit();
      try {
        await downloadToCache({
          fileId: job.fileId,
          token: this.token.accessToken,
          size: job.size,
          signal: this.abort.signal,
          onProgress: (loaded, total) => {
            if (this.activeJob && this.activeJob.fileId === job.fileId) {
              this.activeJob = { ...this.activeJob, loaded, total };
              this.emit();
            }
          },
        });
        this.jobs.shift();
        if (!this.offline.some((entry) => entry.fileId === job.fileId)) {
          this.offline.push({ fileId: job.fileId, size: job.size, key: job.key });
          await idbSet(IDB_KEYS.offlineIndex, this.offline);
        }
        if (this.offline.length === 1) {
          const persisted = await requestPersistentStorage();
          this.storage = { ...this.storage, persisted };
        }
        const present = await isOffline(job.fileId);
        if (!present) this.error = 'The browser did not keep that download.';
      } catch (error) {
        if (error instanceof DriveAuthError) {
          this.reconnect = true;
          break;
        }
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          this.jobs.shift();
          this.error = error instanceof Error ? error.message : 'Download failed';
        } else if (this.downloadPaused) {
          break;
        }
      } finally {
        this.activeJob = null;
        this.abort = null;
      }
    }
    this.pumping = false;
    this.storage = await storageEstimate().catch(() => this.storage);
    this.emit();
  }

  private async refreshStorage(): Promise<void> {
    this.storage = await storageEstimate().catch(() => this.storage);
    this.emit();
  }

  private clockText(now: number): string {
    if (this.timer.kind === 'endless') return formatElapsed(elapsedFocusMs(this.timer, now));
    if (this.timer.kind === 'idle') return formatRemaining(this.idleMs());
    if (this.timer.kind === 'sleep' && this.timer.sleepAnchor === 'end-of-track' && this.timer.endsAt == null) return 'Track';
    return formatRemaining(remainingMs(this.timer, now));
  }

  private idleMs(): number {
    if (this.timerChoice === 'endless') return 0;
    if (this.timerChoice === 'sleep-track') return 0;
    if (this.timerChoice.startsWith('sleep-')) return Number(this.timerChoice.slice(6)) * 60_000;
    return pomodoroFor(this.timerChoice, this.customConfig(), this.autoAdvance)?.workMs ?? PRESET_25_5.workMs;
  }

  private ring(now: number): number {
    if (this.timer.kind === 'endless') return this.timer.running ? 1 : 0.08;
    if (this.timer.kind === 'idle') return 1;
    const left = remainingMs(this.timer, now);
    const total = this.phaseTotal();
    if (left == null || total <= 0) return 1;
    return Math.min(1, Math.max(0, left / total));
  }

  private phaseTotal(): number {
    if (this.timer.phase === 'shortBreak') return this.timer.config.shortBreakMs;
    if (this.timer.phase === 'longBreak') return this.timer.config.longBreakMs;
    if (this.timer.phase === 'sleep' && this.timer.endsAt != null && this.timer.phaseStartedAt != null) {
      return Math.max(1, this.timer.endsAt - this.timer.phaseStartedAt);
    }
    if (this.timer.phase === 'work') return this.timer.config.workMs;
    return this.idleMs() || 1;
  }

  private channelCards(): ChannelCard[] {
    const offline = new Set(this.offline.map((entry) => entry.fileId));
    if (!this.library) {
      return CHANNEL_STYLES.map((style) => ({
        id: style.id,
        name: style.name,
        accent: style.accent,
        blurb: style.blurb,
        count: 0,
        demo: true,
        tracks: [],
      }));
    }
    return this.library.channels.map((channel) => {
      const tracks = channel.trackKeys
        .map((key) => this.library?.tracks[key])
        .filter((track): track is TrackRecord => Boolean(track))
        .filter((track) => this.showAlts || !track.alt)
        .map((track) => ({
          key: track.key,
          title: track.title,
          session: track.session,
          alt: track.alt,
          sizeLabel: formatBytes(track.size),
          offline: offline.has(track.fileId),
          favorite: this.isFavorite(track.key),
          fileId: track.fileId,
        }));
      return {
        id: channel.id,
        name: channel.name,
        accent: channel.accent,
        blurb: channel.blurb,
        count: tracks.length,
        demo: false,
        tracks,
      };
    });
  }

  private isFavorite(key: string): boolean {
    const entry = this.syncDoc.favorites[key];
    return Boolean(entry && favoriteActive(entry));
  }

  private channelName(): string {
    return (
      this.library?.channels.find((channel) => channel.id === this.channelId)?.name ??
      CHANNEL_STYLES.find((style) => style.id === this.channelId)?.name ??
      'Focus'
    );
  }

  private customPreset(id: string): Preset | null {
    const record = this.syncDoc.customPresets.find((preset) => preset.id === id && !preset.deleted);
    if (!record) return null;
    return customPresetFrom({
      id: record.id,
      name: record.name,
      channel: this.asChannel(record.channel),
      beatHz: record.beatHz,
      carrierHz: normalizeCarrier(record.carrierHz),
      intensity: record.intensity,
      ambient: record.ambient,
      crossfadeSec: this.crossfadeSec,
      timer: {
        kind: record.timer.kind === 'sleep' || record.timer.kind === 'endless' ? record.timer.kind : 'pomodoro',
        ...(record.timer.work != null ? { work: record.timer.work } : {}),
        ...(record.timer.short != null ? { short: record.timer.short } : {}),
        ...(record.timer.long != null ? { long: record.timer.long } : {}),
        ...(record.timer.every != null ? { every: record.timer.every } : {}),
        ...(record.timer.sleepMin != null ? { sleepMin: record.timer.sleepMin } : {}),
      },
    });
  }

  private asChannel(value: string): ChannelId {
    if (value === 'cinematic' || value === 'classic' || value === 'electronic' || value === 'lofi') return value;
    return 'lofi';
  }

  private timerSpec(): Preset['timer'] {
    if (this.timerChoice === 'endless') return { kind: 'endless' };
    if (this.timerChoice.startsWith('sleep')) {
      return {
        kind: 'sleep',
        sleepMin: this.timerChoice === 'sleep-track' ? 45 : Number(this.timerChoice.slice(6)),
      };
    }
    const config = pomodoroFor(this.timerChoice, this.customConfig(), this.autoAdvance) ?? PRESET_25_5;
    return {
      kind: 'pomodoro',
      work: Math.round(config.workMs / 60_000),
      short: Math.round(config.shortBreakMs / 60_000),
      long: Math.round(config.longBreakMs / 60_000),
      every: config.longEvery,
    };
  }

  private applySettings(settings: Settings): void {
    this.clientId = settings.clientId ?? '';
    this.folderId = settings.folderId ?? '';
    this.showAlts = settings.showAlts ?? false;
    this.crossfadeSec = clampCrossfade(settings.crossfadeSec ?? 8);
    this.sleepFadeMs = clampSleepFadeMs(settings.sleepFadeMs ?? 45_000);
    this.autoAdvance = settings.autoAdvance ?? true;
    this.breakBehavior = settings.breakBehavior ?? 'ambient';
    this.capBytes = settings.capBytes ?? this.capBytes;
    this.setupSeen = settings.setupSeen ?? false;
    this.presetId = settings.presetId ?? this.presetId;
    this.timerChoice = settings.timerChoice ?? this.timerChoice;
    this.customWork = settings.customWork ?? 25;
    this.customShort = settings.customShort ?? 5;
    this.customLong = settings.customLong ?? 15;
    this.customEvery = settings.customEvery ?? 4;
    this.beatHz = clampBeatHz(settings.beatHz ?? this.beatHz);
    this.carrierHz = normalizeCarrier(settings.carrierHz ?? this.carrierHz);
    this.intensity = settings.intensity ?? this.intensity;
    if (settings.mixer) this.mixer = withMixer(this.mixer, settings.mixer);
    if (settings.channelId) this.channelId = settings.channelId;
  }

  private settings(): Settings {
    return {
      clientId: this.clientId,
      folderId: this.folderId,
      showAlts: this.showAlts,
      crossfadeSec: this.crossfadeSec,
      sleepFadeMs: this.sleepFadeMs,
      autoAdvance: this.autoAdvance,
      breakBehavior: this.breakBehavior,
      capBytes: this.capBytes,
      setupSeen: this.setupSeen || !this.setupOpen,
      presetId: this.presetId,
      timerChoice: this.timerChoice,
      customWork: this.customWork,
      customShort: this.customShort,
      customLong: this.customLong,
      customEvery: this.customEvery,
      beatHz: this.beatHz,
      carrierHz: this.carrierHz,
      intensity: this.intensity,
      mixer: this.mixer,
      channelId: this.channelId,
    };
  }

  private async persistSettings(): Promise<void> {
    await idbSet(IDB_KEYS.settings, this.settings());
  }

  private async persistTimer(): Promise<void> {
    await idbSet(IDB_KEYS.timer, this.timer);
  }

  private bindMediaSession(): void {
    if (this.mediaBound || !('mediaSession' in navigator)) return;
    this.mediaBound = true;
    const session = navigator.mediaSession;
    session.setActionHandler('play', () => void this.togglePlay());
    session.setActionHandler('pause', () => void this.togglePlay());
    session.setActionHandler('nexttrack', () => void this.next());
    session.setActionHandler('previoustrack', () => void this.prev());
    session.setActionHandler('seekto', (details) => {
      const deck = this.engine.activeElement();
      if (details.seekTime == null || !Number.isFinite(deck.duration)) return;
      deck.currentTime = Math.min(Math.max(0, details.seekTime), deck.duration);
    });
  }

  private publishMetadata(): void {
    if (!('mediaSession' in navigator)) return;
    const artwork = new URL(`${import.meta.env.BASE_URL}icons/icon-512.png`, location.origin).toString();
    navigator.mediaSession.metadata = new MediaMetadata({
      title: this.trackTitle,
      artist: 'KB Brain Beats',
      album: this.channelName(),
      artwork: [{ src: artwork, sizes: '512x512', type: 'image/png' }],
    });
    this.publishPlaybackState();
  }

  private publishPlaybackState(): void {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = this.timer.running ? 'playing' : 'paused';
  }

  private publishPosition(): void {
    if (!('mediaSession' in navigator) || this.demo) return;
    const deck = this.engine.activeElement();
    if (!Number.isFinite(deck.duration) || deck.duration <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: deck.duration,
        playbackRate: deck.playbackRate || 1,
        position: Math.min(deck.currentTime, deck.duration),
      });
    } catch {
      /* Some browsers reject a position that lands past the duration during a seek. */
    }
  }
}
