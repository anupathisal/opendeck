# Desktop packaging: evaluation (Milestone 8)

**Recommendation: ship OpenDeck as an installable web app (PWA) and do not add a Tauri or Electron build for now.** Revisit Electron only if one of the triggers at the end becomes real.

## What the installable web app already gives

Since Milestone 8, OpenDeck can be installed from Chrome or Edge on Windows, macOS, Linux and ChromeOS (the **Install** button in the header, or the install icon in the address bar), from Chrome on Android, and from Safari on iPhone and iPad (**Share → Add to Home Screen**). Installed, it:

- opens in its own window, with its own icon in the Start menu, Dock, launcher or Home Screen;
- works with no internet after the first visit (the whole app, including the audio worklet and the analysis worker, is cached by a service worker);
- keeps the library in the browser's storage, and asks the browser to protect it from automatic clean-up;
- updates itself, but only reloads when the user taps **Reload**, so an update never cuts off a set;
- in Chrome and Edge, keeps every Full DJ feature, including a separate headphone cue output (`AudioContext.setSinkId`).

## Options compared

| | Installable web app | Tauri 2 (`@tauri-apps/cli` 2.13, MIT/Apache-2.0) | Electron 45 (MIT) |
|---|---|---|---|
| Engine | The user's browser | The OS web view: WebView2 (Chromium) on Windows, WKWebView (WebKit) on macOS, WebKitGTK on Linux | Chromium bundled in the app |
| Download size | Under 0.5 MB | Small (a few MB) | Large (Chromium is bundled; typically around 100 MB) |
| Headphone cue on a second output | Chrome / Edge: yes. Safari: no | Windows: yes. **macOS and Linux: no** (WebKit has no `setSinkId`, the same limit as Safari today) | Yes on every OS |
| Audio engine behaviour | Already tested (Chromium) | Three different engines to test; WebKitGTK audio is the least predictable | Same as Chrome, already tested |
| Updates | Automatic, with our reload prompt | Needs an updater and signed releases | Needs an updater and signed releases |
| Code signing | Not needed | Needed to avoid OS warnings: Apple Developer Program ($99 a year) for macOS, a certificate for Windows | Same as Tauri |
| Security upkeep | The browser vendor patches the engine | Mostly the OS patches the web view | We must ship every Chromium security update |
| YouTube Mode | Works (official embedded player) | The embedded player in a desktop web view needs checking against YouTube's rules on where it may be embedded | Same question as Tauri |
| Project cost | Done | New Rust toolchain, per-OS CI, signing, release work | Per-OS CI, signing, release work |

## Why not now

- **Tauri** would *lose* the headphone cue on macOS and Linux, because their web views are WebKit. That is a step back from installing from Chrome.
- **Electron** keeps every feature, but adds a ~100 MB download, code-signing costs and the duty to ship Chromium security fixes quickly, for no feature the installed web app lacks in Chrome or Edge.
- Neither changes iPhone, where Safari's Home Screen app is the only route without the App Store.

## When to revisit (Electron first)

- Mac users need a headphone cue output but will not use Chrome or Edge.
- We need something browsers do not allow, such as low-latency ASIO audio drivers, or DJ controllers whose drivers do not work with Web MIDI.
- We want a listing in the Microsoft Store or Mac App Store. (Microsoft's store also accepts installable web apps.)

If one of these happens, an Electron shell can load the same build (`dist/`) with no changes to the app code.
