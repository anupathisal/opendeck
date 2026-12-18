# Using OpenDeck on iPhone and iPad

OpenDeck runs in Safari on iPhone and iPad. Install it for the best results:
open the site in Safari, tap **Install** at the top of OpenDeck, and follow
the steps (Share → Add to Home Screen → keep *Open as Web App* on → Add).

## What OpenDeck does for phones

- **Finger-sized controls.** On touch screens every button, menu and knob is at least 44 points (Apple's guideline), and sliders have larger handles.
- **No surprise zooming.** Text fields use 16-point text, so Safari does not zoom in when you type. Double-tapping a button does not zoom either; pinch-zoom still works.
- **Plays through the silent switch.** On iOS 17 and later, OpenDeck tells Safari it is a music player, so it is not muted by the ring/silent switch.
- **Keeps the screen on while a deck plays.** iPhone stops web audio when the screen locks, so OpenDeck asks the screen to stay on while music is playing, and lets it sleep again when you stop. (Low Power Mode can refuse this.)
- **Recovers from interruptions.** A call, Siri, an alarm or another app can pause the sound. OpenDeck restarts it by itself when it can; otherwise a *Sound is paused* bar appears and one tap continues from the same place.
- **Fits around the notch and Home bar** when installed, in portrait and landscape.

## Limits of iPhone and iPad (Safari)

These come from iOS itself, not from OpenDeck:

- **The screen must stay on.** Locking the phone or switching to another app pauses the music. Keep OpenDeck on screen during a set, and keep the phone charging.
- **One audio output.** iOS sends all sound to one place, so there is no separate headphone cue output. The Audio dialog explains this.
- **Your library can be cleared if you don't install.** Safari may delete a website's stored data after about a week without a visit. Installed Home Screen apps keep it. OpenDeck also asks the browser to keep the library when you add songs.
- **Apple Music songs can't be used.** Songs bought or downloaded in the Music app are copy-protected. Add audio files from the Files app (iCloud Drive, On My iPhone, or a USB drive) instead.
- **Memory.** Each song on a deck is decoded into memory. Very long mixes (over an hour) may be too large for older iPhones.

## Still checked by hand

The automated tests run in a phone-sized Chromium browser (Playwright). They check control sizes, text size, sideways scrolling, interruption recovery and the screen staying on. Real-device checks on an iPhone remain: install, play through the silent switch, a call during playback, and YouTube Mode.
