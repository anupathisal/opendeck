# Getting a YouTube API key for OpenDeck

YouTube Mode can play a pasted YouTube link without any key. **Searching** YouTube needs your own free YouTube Data API key. OpenDeck has no server: the key is saved only in your browser (localStorage) and is sent only to Google's API (`www.googleapis.com`). You can remove it at any time with **Remove key** in YouTube Mode.

## Create the key

1. Go to <https://console.cloud.google.com/> and sign in with a Google account.
2. Create a project (the project picker at the top, then **New project**). Any name works, for example `OpenDeck`.
3. Open **APIs & Services → Library**, search for **YouTube Data API v3**, open it and press **Enable**.
4. Open **APIs & Services → Credentials**, press **Create credentials → API key** and copy the key.
5. In OpenDeck, switch to **YouTube Mode**, paste the key into **Paste your API key** and press **Save key**.

## Restrict the key (strongly recommended)

A key used in a browser can be seen by anyone who inspects the page's network traffic, so limit what it can do. In **Credentials**, open the key and set:

- **Application restrictions → Websites** (HTTP referrers), and add the address you use OpenDeck from, for example:
  - `https://opendeck-pro.pages.dev/*` for the public OpenDeck site (if your key still lists `https://anupathisal.github.io/*`, change it to this)
  - `http://localhost:5173/*` for development
  - `https://your-domain.example/*` for your own deployment
- **API restrictions → Restrict key → YouTube Data API v3** only.

Save. Changes can take a few minutes to apply. If search then says YouTube refused the request, check that the website address in the restriction exactly matches the one in your browser's address bar.

## Quota

New keys get 10,000 quota units a day. A search costs 100 units plus 1 unit for the video details, so that is about **99 searches a day**. The quota resets at midnight Pacific Time. Pasting links does not use the quota.

## Self-hosting with a default key

If you deploy OpenDeck for yourself, you can build it with a default key so you do not have to paste it on each device:

```bash
cp .env.example .env.local
# edit .env.local and set VITE_YOUTUBE_API_KEY=...
npm run build
```

`VITE_` variables are **built into the public JavaScript files**, so anyone who can open your site can read this key. Only do this with a key restricted to your site's address as above, and never commit `.env.local` (it is ignored by git). Users can still replace or remove the key in the app.

## What OpenDeck does with YouTube

- Plays videos only in YouTube's official embedded player (IFrame Player API), always visible and at least 200 × 200 pixels.
- Never downloads, records, separates or processes the audio or video. The volume balance moves each player's own volume control, nothing more. There is no EQ, effects, beat sync or Automix in YouTube Mode.
- Leaving YouTube Mode removes the players, so nothing keeps playing hidden in the background.
- Keeps saved search results (video ID, title, channel, thumbnail link, length) for at most 30 days. They are refreshed with your key before then, or deleted.
- Sends your search words to YouTube exactly as typed.

By using YouTube Mode you agree to the [YouTube Terms of Service](https://www.youtube.com/t/terms); see also the [Google Privacy Policy](https://policies.google.com/privacy).
