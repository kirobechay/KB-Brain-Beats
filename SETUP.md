# KB Brain Beats setup

The app runs as **Synth Studio** immediately: binaural beats, brown/pink noise, a harmonic drone, Pomodoro and sleep timers, presets, and Zen mode. Google Drive is only required for your private music library and cross-device sync.

No client secret, token, folder ID, or audio file belongs in this repository.

## 1. Put audio in Drive

1. In Google Drive, create a folder at **My Drive** root named exactly `KB Brain Beats`.
2. Inside it, create one folder per channel:
   - `Cinematic`
   - `Classic`
   - `Electronic`
   - `Lo-Fi` (a folder named `Lofi Deep Focus` is recognized as the same channel)
3. Upload your audio into those folders. Files whose names contain `(Alt)` or a standalone `Alt` are tagged as alternate takes. The library can show or hide them.
4. Leave out operating-system junk such as `.DS_Store`. Do not commit audio to git.

If the root folder is missing or duplicated, paste the folder link into **Settings** once. The id stays on this device.

## 2. Create an OAuth client

1. Open Google Cloud Console and create a project.
2. Enable the **Google Drive API**.
3. Configure the OAuth consent screen:
   - User type: **External**
   - Publishing status: **Testing**
   - Add your own Google account as a test user
4. Create an OAuth client ID of type **Web application**.
5. Authorized JavaScript origins:
   - `http://localhost:5173` for local development
   - `https://<user>.github.io` for GitHub Pages
6. No redirect URI and no client secret are required. The browser receives a short-lived access token only.

Scopes requested by the app:

- `drive.readonly` — list and stream the library. The app cannot edit or delete your files.
- `drive.appdata` — read and write one hidden file, `kb-beats-sync.json`, for favorites, custom presets, session history, and settings.

Paste the client ID into **Settings → OAuth client ID** and press **Connect Drive**. The ID is public by design; it is stored in IndexedDB on the device, not in the repo.

Testing-mode grants can expire after about seven days. For a single personal user you can move the consent screen to **In production** while the app stays unverified. That avoids the weekly prompt and does not require a code change.

## 3. Install and deploy

Local:

```bash
npm install
npm run dev
```

Production build (base path `/`, suitable for a local preview):

```bash
npm run typecheck
npm test
npm run build
npm run preview
```

GitHub Pages uses the workflow in `.github/workflows/deploy.yml`. It typechecks, tests, scans for audio files and secrets, then builds with:

```bash
BASE_PATH=/<repository-name>/
```

A project site is served at `https://<user>.github.io/<repository-name>/`. The same build works on `localhost` when `BASE_PATH` is unset.

Install to the Home Screen on iPhone (Share → Add to Home Screen) or install the prompt on Android Chrome. Offline copies are more reliable from an installed app. The app asks for persistent storage after the first download.

## 4. What sync stores

`kb-beats-sync.json` lives in Drive’s hidden app-data folder, not in your visible My Drive. Favorites use add/remove timestamps, custom presets are last-write-wins with a delete flag, sessions are deduplicated by id, and each preference keeps its own timestamp. Daily streaks are derived (a day counts at 10 minutes or more) using the civil date of the session.

## 5. Keyboard

- `Space` play or pause
- `←` / `→` previous or next
- `M` mute
- `F` Zen focus mode
