# OpenDeck

An open-source, local-first two-deck DJ studio that runs in your browser.

> **Status: early development (Milestones 1 to 5 of 10).** Local-file playback, the mixer, waveforms, BPM, beat grids, key estimation, hot cues, loops, effects, brake, headphone cueing, beat sync and key lock work today.
> Automix, Smart Queue, playlists and YouTube Mode are on the roadmap below and are **not** built yet.

## What works now

- Two independent decks: load audio files (MP3, WAV, OGG, AAC/M4A, FLAC where the browser can decode them), play, pause, stop, cue, seek by clicking the waveform overview, elapsed / remaining / length timers.
- Analysis in a background worker: BPM (70 to 180 by default), beat grid, and musical key with Camelot code. Keys are hidden when a track has no clear key (for example drums only). All values are estimates.
- Scrolling three-band waveform (low, mid, high) with beat and bar markers, cue point and zoom; drag it to scrub. Overview waveform below it for seeking.
- Fix the grid by hand: type a BPM, halve or double it, nudge the grid 10 ms, or put a beat at the playhead. Edits and cue points are saved per track on this device (IndexedDB) and come back when you load the same file again.
- Tempo slider per deck (±4, 8, 16 or 50 %).
- **Key lock** per deck: tempo changes keep the original pitch (our own WSOLA time-stretcher in an AudioWorklet). Remembered on this device. Brake still drops the pitch like a turntable.
- **SYNC**: matches a deck's tempo to the other deck (half and double time too, widening the tempo range if needed) and jumps it by under half a beat so the beats line up. While synced it follows the master deck's tempo and pitch bend, and hot cue jumps and play starts land on the beat. Moving the synced deck's own tempo releases sync. Sync uses the beat grids, so fix a grid first if it is off.
- Mixer: gain, 3-band EQ with full kill, one-knob low-pass / high-pass filter, channel volume faders, crossfader with smooth (constant-power), linear and sharp curves, master volume and level meter.
- Library list for local files with filter, drag-and-drop onto decks.
- Keyboard shortcuts: `Q`/`W` deck A play/cue, `P`/`O` deck B play/cue, arrow keys for the crossfader.
- Responsive layout: decks either side of the mixer on desktop, tabbed panels on phones.
- Hot cues: 8 per deck. Click an empty pad to set it at the playhead, click again to jump; right-click, Ctrl-click or hold to delete. Saved per track on this device. Keys `1`-`4` (deck A) and `7`-`0` (deck B).
- Loops: beat loops from 1/4 to 32 beats (start on the last beat of the grid), loop in / out snapped to the grid, exit and reloop, halve and double. Loops are sample-accurate. `A` / `L` toggle the loop on deck A / B.
- Pitch bend: hold the `-` / `+` buttons next to the tempo range to nudge a deck 4 % slower or faster.
- Brake: the deck slows to a stop like a turntable losing power (Shift-click for a short brake).
- Effects per deck: echo (time in beats, follows the track's BPM), reverb (size) and a filter sweep synced to the beat, each with mix and on/off.
- Headphone cue: open **Audio** in the header to pick a master output device and a separate headphone device, with a cue/master mix and volume. Choosing devices works in Chrome and Edge on desktop; Firefox can send headphone audio only. Safari and iPhone always use one output, and the dialog says so.
- Mixer settings persist on the device (localStorage). Nothing is uploaded anywhere.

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

## How analysis works

All in-house TypeScript under `src/analysis/`, MIT licensed, no AGPL or GPL code:

- **Tempo:** spectral-flux onset envelope, autocorrelation for candidate tempos, then a fine search that scores how sharply onsets line up at each candidate period over the whole track. The beat phase is checked against low-frequency onsets so the grid locks to kicks rather than off-beat hi-hats.
- **Key:** chromagram from spectral peaks between 65 Hz and 2.1 kHz, matched against Krumhansl-Kessler major and minor profiles.
- Results are cached per file (by content hash) in IndexedDB.

## How audio is tested

`tests/e2e/audio-output.spec.ts` renders the real engine in an `OfflineAudioContext` inside Chromium and measures the samples: bit-exact playback through a neutral channel, sample-accurate seek, pause and resume continuity, crossfader isolation (below -60 dB), EQ kills and filters (at least 20 dB), trim and fader levels, and tempo timing. `tests/e2e/performance-audio.spec.ts` does the same for Milestone 4: loops repeat the exact samples, exiting a loop continues forward, the brake ramps the speed to zero and falls silent, echo repeats land on the beat and decay by the feedback amount, reverb leaves a tail only when on, the filter effect cuts 5 kHz by more than 12 dB, and the cue send reaches the headphone bus before the fader and crossfader. `tests/e2e/sync-audio.spec.ts` covers Milestone 5: key lock keeps a 440 Hz tone at 440 Hz at +8 % tempo, passes the track through unchanged at normal speed, keeps beats within 10 ms with no drift over 20 s, sync lines beats up to the sample (within 10 ms with key lock), and the brake still works with key lock on. `tests/e2e/app.spec.ts` checks real-time output through the master meter.

## Roadmap

1. Two-deck UI (done)
2. Local audio loading and playback (done)
3. Scrolling waveforms, BPM detection, beat grids, key estimation (done)
4. Hot cues, loops, effects (echo, reverb, filter), brake, headphone cue output (done)
5. Sync: tempo match, phase alignment, pitch bend, key lock (done)
6. Automix (basic, beatmatched, intelligent), Smart Queue, playlists, history, favourites
7. YouTube search and compliant embedded playback
8. PWA install and desktop packaging evaluation
9. iPhone optimisation and testing
10. Documentation, security review and open-source release

## Licence

MIT. See [LICENSE](LICENSE).
