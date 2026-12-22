# Changelog

All notable changes to OpenDeck. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

- The public site moved to <https://opendeck-pro.pages.dev/>. The old address sends visitors there.

## [1.0.0] - 2026-12-18

First public release.

### Full DJ Mode (your own music files)
- Two decks with play, pause, cue, stop, seeking, and elapsed, remaining and length timers. Loads MP3, WAV, OGG, AAC/M4A and FLAC (where the browser can decode them).
- Analysis in a background worker: BPM, beat grid and musical key (Camelot), with manual grid fixes saved per track.
- Scrolling three-band waveform with beat and bar markers, plus an overview for seeking.
- Mixer: gain, 3-band EQ with kills, filter, channel faders, crossfader with three curves, master level and meter.
- Hot cues (8 per deck), beat loops and manual loops, pitch bend, brake, and beat-synced echo, reverb and filter effects.
- Headphone cue on a separate output device (Chrome and Edge).
- SYNC (tempo and phase, including half and double time) and key lock (our own WSOLA time-stretcher in an AudioWorklet).
- Library stored in the browser, with favourites, playlists and play history.
- Smart Queue: lines up songs from your library by tempo, key, energy and your taste.
- Automix in three modes: basic crossfade, beatmatched with bass swap, and intelligent (phrase-aware).

### YouTube Mode
- Two official, always-visible YouTube players with play/pause, volume and a volume balance fade.
- Link paste without a key; search with your own YouTube Data API key (kept in your browser).
- Saved videos are refreshed or removed after 30 days, as YouTube requires.

### App
- Installable app (PWA) that works offline after the first visit, with an Install button and iPhone Add to Home Screen steps. Updates wait for you to tap Reload.
- iPhone support: finger-sized controls, no zoom when typing, recovery after calls and other interruptions, screen kept on while playing, notch and Home bar spacing.
- Published to GitHub Pages from `main`.

### Security and docs
- Content Security Policy, a security review (`SECURITY.md`), a privacy policy template, third-party licences, a contributing guide, and guides for the YouTube API key, iPhone use and desktop packaging.
