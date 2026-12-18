# Contributing to OpenDeck

Thanks for helping! OpenDeck is an MIT-licensed, local-first DJ studio that runs in the browser.

## Getting started

```bash
npm install
npm run dev            # http://localhost:5173
npm test               # unit tests (Vitest)
npm run test:e2e       # browser and audio tests (Playwright)
npm run typecheck && npm run lint
```

Node.js 22 or later. For browser tests run `npx playwright install chromium` once, or point `CHROME_PATH` at an installed Chrome.

## Ground rules

- **Real features, real tests.** Don't add mock functionality in place of a working feature. Audio features need a test that measures the audio itself (see `tests/e2e/*-audio.spec.ts`, which render the engine in an `OfflineAudioContext`), not just button clicks.
- **Local-first and private.** Never upload users' audio or library data, and never add analytics or tracking. New network destinations must be added to the Content Security Policy in `vite.config.ts` and explained in `SECURITY.md`.
- **YouTube rules.** YouTube Mode only uses the official IFrame Player API and the Data API. Never download, extract, proxy, record, separate or process YouTube audio or video. Never hide the players (keep them visible and at least 200 × 200 px) or keep them playing in the background. Keep YouTube Mode clearly separate from Full DJ Mode.
- **Licences.** Only permissive licences (MIT, ISC, BSD, Apache-2.0) for anything that ships in the app. No GPL, LGPL or AGPL code. If you add a runtime dependency, add it to `scripts/third-party-licenses.mjs` and run `npm run licenses`.
- **Phones count.** Check changes at phone size (390 × 844) as well. Touch targets are at least 44 px (`tests/e2e/iphone.spec.ts` checks this).

## Pull requests

1. Branch from `main`, keep each PR to one change.
2. Add or update tests, and run the checks above.
3. Describe what changed and how you tested it. Add a line to `CHANGELOG.md` under *Unreleased*.

CI runs typecheck, lint, unit and browser tests on every PR. Merges to `main` are published to GitHub Pages automatically.

## Reporting bugs and security issues

Open an issue with steps to reproduce, the browser and device. For security problems, follow `SECURITY.md` instead.
