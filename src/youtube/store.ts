/**
 * YouTube Mode state. The API key is the user's own and stays in this
 * browser (localStorage). Saved videos keep only an ID, title, channel,
 * thumbnail link and length, and are refreshed or dropped after 30 days as
 * YouTube's developer policies require.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { getVideos, isExpired, MAX_METADATA_AGE_MS, type YouTubeVideo } from './api'

export type AppMode = 'dj' | 'youtube'
export type YTDeckId = 'A' | 'B'

export interface YTDeck {
  video: YouTubeVideo | null
  /** Deck volume 0..1 (the player's own volume control). */
  volume: number
}

interface YouTubeState {
  mode: AppMode
  apiKey: string
  saved: YouTubeVideo[]
  decks: Record<YTDeckId, YTDeck>
  /** 0 = only player A audible, 1 = only player B. */
  balance: number

  setMode: (m: AppMode) => void
  setApiKey: (k: string) => void
  save: (v: YouTubeVideo) => void
  unsave: (id: string) => void
  load: (deck: YTDeckId, v: YouTubeVideo) => void
  setVolume: (deck: YTDeckId, v: number) => void
  setBalance: (b: number) => void
  /** Drops saved metadata older than 30 days, refreshing it first when a key is set. */
  refreshSaved: () => Promise<void>
}

/** Optional default key for self-hosted builds (VITE_YOUTUBE_API_KEY). Browser keys are public: restrict them. */
const ENV_KEY = (import.meta.env.VITE_YOUTUBE_API_KEY as string | undefined) ?? ''

export const useYouTube = create<YouTubeState>()(
  persist(
    (set, get) => ({
      mode: 'dj',
      apiKey: ENV_KEY,
      saved: [],
      decks: { A: { video: null, volume: 1 }, B: { video: null, volume: 1 } },
      balance: 0.5,

      setMode: (mode) => set({ mode }),
      setApiKey: (k) => set({ apiKey: k.trim() }),
      save: (v) => set((s) => ({ saved: [v, ...s.saved.filter((x) => x.id !== v.id)] })),
      unsave: (id) => set((s) => ({ saved: s.saved.filter((x) => x.id !== id) })),
      load: (deck, v) => set((s) => ({ decks: { ...s.decks, [deck]: { ...s.decks[deck], video: v } } })),
      setVolume: (deck, v) => set((s) => ({ decks: { ...s.decks, [deck]: { ...s.decks[deck], volume: Math.min(1, Math.max(0, v)) } } })),
      setBalance: (b) => set({ balance: Math.min(1, Math.max(0, b)) }),

      async refreshSaved() {
        const { saved, apiKey } = get()
        const now = Date.now()
        // Refresh entries in their last 5 days, so they rarely expire while a key is set.
        const stale = saved.filter((v) => now - v.fetchedAt > MAX_METADATA_AGE_MS - 5 * 24 * 3600 * 1000)
        let fresh: YouTubeVideo[] = []
        if (stale.length && apiKey) {
          try {
            fresh = await getVideos(apiKey, stale.map((v) => v.id))
          } catch {
            fresh = []
          }
        }
        const byId = new Map(fresh.map((v) => [v.id, v]))
        set((s) => ({ saved: s.saved.map((v) => byId.get(v.id) ?? v).filter((v) => !isExpired(v, now)) }))
      },
    }),
    {
      name: 'opendeck.youtube.v1',
      version: 1,
      // Loaded videos are not kept between visits; saved ones are (with the 30-day limit).
      partialize: (s) => ({ mode: s.mode, apiKey: s.apiKey, saved: s.saved, balance: s.balance }),
      merge: (p, current) => {
        const v = (p ?? {}) as Partial<YouTubeState>
        const now = Date.now()
        return {
          ...current,
          mode: v.mode === 'youtube' ? 'youtube' : 'dj',
          apiKey: v.apiKey ?? current.apiKey,
          saved: (v.saved ?? []).filter((x) => !isExpired(x, now)),
          balance: typeof v.balance === 'number' ? v.balance : current.balance,
        }
      },
    },
  ),
)
