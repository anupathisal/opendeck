# Security

## Reporting a problem

Please report security problems privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue for them. We aim to reply within 7 days.

Supported version: the latest release on `main` (OpenDeck 1.0, which you can run yourself; the app at https://opendeck-pro.pages.dev/ is a separate version).

## How OpenDeck is built to be safe

OpenDeck has **no server** and no accounts. It is a static web app that runs entirely in your browser.

- **Your music never leaves your device.** Audio files are read in the browser, decoded with the Web Audio API and kept in the browser's own storage (IndexedDB). Nothing is uploaded.
- **What goes over the network:**
  - the app's own files, from the site you opened it on (cached for offline use);
  - in YouTube Mode only: YouTube's official player (`www.youtube.com`), video thumbnails (`i.ytimg.com`) and, if you added a key, YouTube Data API searches (`www.googleapis.com`) sent with your key.
  No analytics, no tracking, no other servers.
- **Content Security Policy.** The built app allows scripts only from itself and `www.youtube.com`, network requests only to itself and `www.googleapis.com`, frames only from YouTube, and no plugins (`object-src 'none'`). A browser test checks that every feature works under it and that an outside script is refused.
- **YouTube API key.** Stored only in your browser's localStorage, shown masked (last 4 characters), sent only to `www.googleapis.com`, removable at any time. Because any key used in a browser can be seen in its network traffic, restrict it to your site's address and to the YouTube Data API v3 (see `docs/youtube-api-key.md`). Never commit a key: `.env*` files are ignored by git, and a build-time key (`VITE_YOUTUBE_API_KEY`) ends up in the public JavaScript.
- **No HTML injection.** The interface is React; text from files and YouTube (titles, names) is always shown as text. The code uses no `innerHTML`, `eval` or `new Function`.
- **The service worker** caches only OpenDeck's own files. YouTube and Google requests are never cached.
- **Dependencies.** The shipped app uses only React, Zustand, idb and Workbox (all MIT/ISC; see `THIRD_PARTY_LICENSES.md`). The audio engine, analysis and time-stretching are our own code.

## Review notes (Milestone 10, December 2026)

- `npm audit --omit=dev`: **0 vulnerabilities** in shipped code.
- `npm audit` (including build tools): 4 moderate advisories in `glob` and `minimatch`, pulled in by `workbox-build` through `vite-plugin-pwa`. They are only used at build time to list OpenDeck's own output files and never run in the browser, so they do not affect users. The only automatic fix downgrades `vite-plugin-pwa` to a version without Vite 8 support. Revisit when `workbox-build` updates `glob`.
- GitHub Pages cannot send HTTP headers, so the CSP is a `<meta>` tag: `frame-ancestors` (clickjacking protection) cannot be set this way. OpenDeck has no logged-in actions to protect, so the impact is low. Hosts that support headers should add `Content-Security-Policy: frame-ancestors 'self'`.
