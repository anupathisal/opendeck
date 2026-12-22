# OpenDeck

An open-source, local-first two-deck DJ studio that runs in your browser.

**OpenDeck now lives at <https://opendeck-pro.pages.dev/>**, with a free version and paid Pro features. This repository is OpenDeck 1.0, which stays free and open source (MIT): run it yourself with the steps below. Your music never leaves your device.

- **Full DJ Mode** mixes your own music files: waveforms, BPM, key, beat sync, key lock, EQ, effects, hot cues, loops, headphone cue, and Automix with a Smart Queue that keeps the beat going.
- **YouTube Mode** plays YouTube videos in two official players with a volume fade (no audio processing, as YouTube requires).

## Features

- Two independent decks: load audio files (MP3, WAV, OGG, AAC/M4A, FLAC where the browser can decode them), play, pause, stop, cue, seek by clicking the waveform overview, elapsed / remaining / length timers.
- Analysis in a background worker: BPM (70 to 180 by default), beat grid, and musical key with Camelot code. Keys are hidden when a track has no clear key (for example drums only). All values are estimates.
- Scrolling three-band waveform (low, mid, high) with beat and bar markers, cue point and zoom; drag it to scrub. Overview waveform below it for seeking.
- Fix the grid by hand: type a BPM, halve or double it, nudge the grid 10 ms, or put a beat at the playhead. Edits and cue points are saved per track on this device (IndexedDB) and come back when you load the same file again.
- Tempo slider per deck (±4, 8, 16 or 50 %).
- **Key lock** per deck: tempo changes keep the original pitch (our own WSOLA time-stretcher in an AudioWorklet). Remembered on this device. Brake still drops the pitch like a turntable.
- **SYNC**: matches a deck's tempo to the other deck (half and double time too, widening the tempo range if needed) and jumps it by under half a beat so the beats line up. While synced it follows the master deck's tempo and pitch bend, and hot cue jumps and play starts land on the beat. Moving the synced deck's own tempo releases sync. Sync uses the beat grids, so fix a grid first if it is off.
- Mixer: gain, 3-band EQ with full kill, one-knob low-pass / high-pass filter, channel volume faders, crossfader with smooth (constant-power), linear and sharp curves, master volume and level meter.
- Library: add files once and they stay in this browser (IndexedDB), with BPM, key, length and play counts, a favourites filter, drag-and-drop onto decks. Every file loaded onto a deck joins the library too. Remove deletes the stored copy.
- Playlists: create, add songs (+P), remove, delete, and play a whole playlist with Automix.
- Play history: each play is logged as finished, played or skipped (stopped before 60 s or 40 % of the song).
- **Smart Queue** keeps five songs lined up from your own library. Each pick follows the previous one and is scored on tempo fit with what is playing (half and double time count), Camelot key fit, a gentle energy build, and your taste (favourites, songs you play through, songs you skip). Songs played in the last 45 minutes, or among the last quarter of the library's plays, are left out. Each queued song says why it was picked.
- **Automix** plays the queue on its own and mixes every transition:
  - *Basic*: an equal-power crossfade of 2 to 16 seconds, ending where the song goes quiet.
  - *Beatmatched*: matches the next song's tempo, starts it on the beat at a bar of the current song, crossfades over 2 to 32 bars and swaps the bass half-way so two kick drums never clash.
  - *Intelligent*: beatmatched, mixing out where the current song's energy drops into its outro (on a 4-bar phrase) and over the length of the next song's intro, then easing back to the new song's own tempo over 32 beats.
  Transitions are scheduled on the audio clock, so they stay tight even if the page is busy.
- Keyboard shortcuts: `Q`/`W` deck A play/cue, `P`/`O` deck B play/cue, arrow keys for the crossfader.
- Responsive layout: decks either side of the mixer on desktop, tabbed panels on phones.
- Hot cues: 8 per deck. Click an empty pad to set it at the playhead, click again to jump; right-click, Ctrl-click or hold to delete. Saved per track on this device. Keys `1`-`4` (deck A) and `7`-`0` (deck B).
- Loops: beat loops from 1/4 to 32 beats (start on the last beat of the grid), loop in / out snapped to the grid, exit and reloop, halve and double. Loops are sample-accurate. `A` / `L` toggle the loop on deck A / B.
- Pitch bend: hold the `-` / `+` buttons next to the tempo range to nudge a deck 4 % slower or faster.
- Brake: the deck slows to a stop like a turntable losing power (Shift-click for a short brake).
- Effects per deck: echo (time in beats, follows the track's BPM), reverb (size) and a filter sweep synced to the beat, each with mix and on/off.
- Headphone cue: open **Audio** in the header to pick a master output device and a separate headphone device, with a cue/master mix and volume. Choosing devices works in Chrome and Edge on desktop; Firefox can send headphone audio only. Safari and iPhone always use one output, and the dialog says so.
- Mixer settings persist on the device (localStorage); the library, history and playlists persist in IndexedDB. Nothing is uploaded anywhere.

## Use it online

OpenDeck is at **<https://opendeck-pro.pages.dev/>**. The old address, <https://anupathisal.github.io/opendeck/>, sends visitors there (`moved-site/`, published by `.github/workflows/pages.yml`). Your music, library and YouTube key stay on your own device.

## Install it as an app

OpenDeck is an installable web app. After you open it once, it works with no internet (your music is already on your device).

- **Chrome or Edge (Windows, Mac, Linux, Android):** press **Install** in OpenDeck's header, or the install icon at the right of the address bar.
- **iPhone or iPad (Safari):** press **Install** in the header for the steps: tap **Share** (or **···** then **Share**), then **Add to Home Screen**, keep **Open as Web App** on, and tap **Add**.

When a new version is out, OpenDeck tells you and waits for you to press **Reload**, so an update never stops the music. On iPhone, see [docs/iphone.md](docs/iphone.md) for what works and the limits of iOS. There is no separate desktop download for now: see [docs/desktop-packaging.md](docs/desktop-packaging.md) for why.

## Two modes

- **Full DJ Mode** uses your own audio files and the Web Audio API. All mixing features live here.
- **YouTube Mode** plays videos in two official, always-visible YouTube embedded players (at least 200 × 200 px). YouTube's policies forbid separating or modifying a video's audio, so OpenDeck never touches it: there is no EQ, effects, beat sync, key lock, Automix or recording here. What you get:
  - Paste a YouTube link into player A or B (no key needed), or search YouTube with your own free API key ([how to get one](docs/youtube-api-key.md)). The key stays in your browser and goes only to Google.
  - Play / pause and volume per player, and a **volume balance** with 4-second *Fade to A / B* buttons that move each player's own volume control.
  - Save videos for later. Saved details are refreshed or deleted after 30 days, as YouTube's developer policies require.
  - Switching back to Full DJ Mode removes the players, so nothing plays hidden in the background.

Switch modes with the **DJ / YouTube** tabs in the header.

## Develop

Requires Node.js 22 or later.

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # unit tests (Vitest)
npx playwright install chromium
npm run test:e2e     # browser + audio-output tests (Playwright)
npm run build        # production build in dist/
```

Set `BASE_PATH=/sub/path/` when building for a site that is not at the root of its domain (the GitHub Pages workflow uses `/opendeck/`). Optional settings go in `.env.local` (copy `.env.example`); see [docs/youtube-api-key.md](docs/youtube-api-key.md).

If you already have Chrome installed you can skip the Playwright browser download with `CHROME_PATH=/path/to/chrome npm run test:e2e`.

## How analysis works

All in-house TypeScript under `src/analysis/`, MIT licensed, no AGPL or GPL code:

- **Tempo:** spectral-flux onset envelope, autocorrelation for candidate tempos, then a fine search that scores how sharply onsets line up at each candidate period over the whole track. The beat phase is checked against low-frequency onsets so the grid locks to kicks rather than off-beat hi-hats.
- **Key:** chromagram from spectral peaks between 65 Hz and 2.1 kHz, matched against Krumhansl-Kessler major and minor profiles.
- Results are cached per file (by content hash) in IndexedDB.

## How audio is tested

`tests/e2e/audio-output.spec.ts` renders the real engine in an `OfflineAudioContext` inside Chromium and measures the samples: bit-exact playback through a neutral channel, sample-accurate seek, pause and resume continuity, crossfader isolation (below -60 dB), EQ kills and filters (at least 20 dB), trim and fader levels, and tempo timing. `tests/e2e/performance-audio.spec.ts` does the same for Milestone 4: loops repeat the exact samples, exiting a loop continues forward, the brake ramps the speed to zero and falls silent, echo repeats land on the beat and decay by the feedback amount, reverb leaves a tail only when on, the filter effect cuts 5 kHz by more than 12 dB, and the cue send reaches the headphone bus before the fader and crossfader. `tests/e2e/sync-audio.spec.ts` covers Milestone 5: key lock keeps a 440 Hz tone at 440 Hz at +8 % tempo, passes the track through unchanged at normal speed, keeps beats within 10 ms with no drift over 20 s, sync lines beats up to the sample (within 10 ms with key lock), and the brake still works with key lock on. `tests/e2e/automix-audio.spec.ts` covers Milestone 6: the automated crossfade is equal-power and exactly on schedule, and a beatmatched transition starts the new song on the beat (within 0.1 ms), keeps every beat together and swaps the bass half-way. `tests/e2e/library.spec.ts` runs Automix end to end in real time from the Smart Queue (beats within 3 ms during the mix), and checks that the library, favourites, playlists and history survive a reload. `tests/e2e/app.spec.ts` checks real-time output through the master meter. `tests/e2e/youtube.spec.ts` checks YouTube Mode in the browser with a stand-in for YouTube's player script and recorded-shape Data API answers (the test machine cannot reach youtube.com): the key only ever goes to `www.googleapis.com`, search words are sent as typed, non-embeddable videos are left out, players stay visible and at least 200 px on desktop and phone, errors are explained, the balance drives each player's own volume, and leaving the mode destroys both players. Live YouTube playback is checked by hand with a real key. `tests/e2e/pwa.spec.ts` runs against a production build: the manifest meets Chrome's install rules with real icons of the right sizes, the app reopens offline and still analyses, key-locks and plays a song, the offline cache holds only OpenDeck's own files (nothing from YouTube or Google), the Install button opens the browser's install dialog (or the iPhone steps), and adding songs asks the browser to keep them. `tests/e2e/iphone.spec.ts` runs at phone size with touch: every control is at least 44 px, text fields use 16 px text, nothing scrolls sideways, sound comes back after an interruption (by itself, or with one tap when the device requires it, continuing from the same place), and the screen is kept on only while a deck plays.

## Roadmap

1. Two-deck UI (done)
2. Local audio loading and playback (done)
3. Scrolling waveforms, BPM detection, beat grids, key estimation (done)
4. Hot cues, loops, effects (echo, reverb, filter), brake, headphone cue output (done)
5. Sync: tempo match, phase alignment, pitch bend, key lock (done)
6. Automix (basic, beatmatched, intelligent), Smart Queue, playlists, history, favourites (done)
7. YouTube search and compliant embedded playback (done)
8. PWA install and desktop packaging evaluation (done)
9. iPhone optimisation and testing (done)
10. Documentation, security review and open-source release (done)

See [CHANGELOG.md](CHANGELOG.md) for what changed in each release.

## Privacy and security

OpenDeck has no server, no accounts and no tracking. Your music, library and YouTube key stay in your browser. The only outside services are YouTube's player and Google's YouTube Data API, and only in YouTube Mode. See [SECURITY.md](SECURITY.md) for how this is enforced and how to report a problem. If you host your own copy, [docs/privacy-policy-template.md](docs/privacy-policy-template.md) is a starting point for your privacy policy.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

MIT. See [LICENSE](LICENSE). The app also includes a few open-source packages, listed with their licences in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
