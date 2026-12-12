# KB Brain Beats

A personal Brain.FM-style focus studio. It is a static PWA: binaural beats, ambient beds, Pomodoro and sleep timers, and — when you connect Google Drive — streaming and offline playback of a private library.

Synth Studio works before any account is connected. Audio files are never part of this repository.

## Scripts

```bash
npm install
npm run dev
npm run typecheck
npm test
npm run build
npm run preview
```

Set `BASE_PATH` when building for GitHub Pages (`/<repo>/`). Leave it unset for localhost.

See [SETUP.md](SETUP.md) for the Drive folder layout and the OAuth client ID steps.

## Layout

- `src/engine/` — timer, crossfade, mixer, presets, Web Audio graph
- `src/drive/` — OAuth, folder index, downloads
- `src/sync/` — versioned sync document and merge
- `src/sw/` — service worker streaming and byte ranges
- `src/ui/` — mobile-first studio

## Privacy

The OAuth client ID is entered in Settings. Access tokens stay in IndexedDB. Scopes are `drive.readonly` and `drive.appdata` only. CI rejects audio files, oversized blobs, and anything that looks like a secret or a personal email address.
