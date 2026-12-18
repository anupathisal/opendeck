# OpenDeck

An open-source, local-first two-deck DJ studio that runs in your browser.

> **Status: early development (Milestones 1 and 2 of 10).** Local-file playback and the mixer work today.
> Beat detection, sync, effects, Automix, Smart Queue, playlists and YouTube Mode are on the roadmap below and are **not** built yet.

## What works now

- Two independent decks: load audio files (MP3, WAV, OGG, AAC/M4A, FLAC where the browser can decode them), play, pause, stop, cue, seek by clicking the waveform overview, elapsed / remaining / length timers.
- Tempo slider per deck (±4, 8, 16 or 50 %). Speed and pitch change together; key lock comes later.
- Mixer: gain, 3-band EQ with full kill, one-knob low-pass / high-pass filter, channel volume faders, crossfader with smooth (constant-power), linear and sharp curves, master volume and level meter.
- Library list for local files with filter, drag-and-drop onto decks.
- Keyboard shortcuts: `Q`/`W` deck A play/cue, `P`/`O` deck B play/cue, arrow keys for the crossfader.
- Responsive layout: decks either side of the mixer on desktop, tabbed panels on phones.
- Mixer settings persist on the device (localStorage). Nothing is uploaded anywhere.

The channel cue buttons are wired into the audio graph, but a separate headphone output needs audio-device selection, which is planned for Milestone 4.

## Two modes

- **Full DJ Mode** uses your own audio files and the Web Audio API. All mixing features live here.
- **YouTube Mode** (Milestone 7) will drive official, visible YouTube embedded players only. YouTube's policies forbid modifying or separating video audio, so YouTube Mode has no EQ, effects, sync or crossfade mixing.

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

If you already have Chrome installed you can skip the Playwright browser download with `CHROME_PATH=/path/to/chrome npm run test:e2e`.

## How audio is tested

`tests/e2e/audio-output.spec.ts` renders the real engine in an `OfflineAudioContext` inside Chromium and measures the samples: bit-exact playback through a neutral channel, sample-accurate seek, pause and resume continuity, crossfader isolation (below -60 dB), EQ kills and filters (at least 20 dB), trim and fader levels, and tempo timing. `tests/e2e/app.spec.ts` checks real-time output through the master meter.

## Roadmap

1. Two-deck UI (done)
2. Local audio loading and playback (done)
3. Scrolling waveforms, BPM detection, beat grids, key estimation
4. Hot cues, loops, effects (echo, reverb, filter), brake, headphone cue output
5. Sync: tempo match, phase alignment, pitch bend, key lock
6. Automix (basic, beatmatched, intelligent), Smart Queue, playlists, history, favourites
7. YouTube search and compliant embedded playback
8. PWA install and desktop packaging evaluation
9. iPhone optimisation and testing
10. Documentation, security review and open-source release

## Licence

MIT. See [LICENSE](LICENSE).
