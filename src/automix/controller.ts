/**
 * Automix: keeps the set going on its own. While a deck plays, the next song
 * from the queue is loaded on the other deck and analysed; at the planned
 * point the transition is scheduled on the audio clock (see execute.ts).
 * Afterwards the finished deck is stopped and gets the following song.
 */
import { create } from 'zustand'
import { peekEngine, type DeckId } from '../audio/engine'
import { syncTempo } from '../audio/sync'
import { deckBands, useApp } from '../state/store'
import { useLibrary } from '../state/library'
import { scheduleTransition, type ScheduledMix } from './execute'
import { planTransition, type MixTrack, type TransitionPlan } from './plan'

export interface AutomixStatus {
  text: string
  /** Seconds until the next mix starts, when known. */
  nextIn: number | null
  mixing: boolean
  plan: TransitionPlan | null
}

export const useAutomixStatus = create<AutomixStatus>(() => ({ text: 'Off', nextIn: null, mixing: false, plan: null }))

const other = (id: DeckId): DeckId => (id === 'A' ? 'B' : 'A')
const TICK_MS = 100
/** How early (real seconds) before the mix point the transition is scheduled. */
const LOOKAHEAD = 1.5

class AutomixController {
  private timer: number | null = null
  private mix: ScheduledMix | null = null
  private master: DeckId | null = null
  private loading: DeckId | null = null
  private played = new Set<string>()
  private glide: { deck: DeckId; from: number; start: number; duration: number } | null = null
  private planKey = ''
  private plan: TransitionPlan | null = null

  get running(): boolean {
    return this.timer !== null
  }

  start(): void {
    if (this.timer !== null) return
    this.played.clear()
    this.timer = window.setInterval(() => this.tick(), TICK_MS)
    this.tick()
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer)
    this.timer = null
    if (this.mix) this.finish(this.mix)
    this.glide = null
    this.master = null
    useAutomixStatus.setState({ text: 'Off', nextIn: null, mixing: false, plan: null })
  }

  private status(text: string, nextIn: number | null = null): void {
    useAutomixStatus.setState({ text, nextIn, mixing: !!this.mix, plan: this.plan })
  }

  private tick(): void {
    const e = peekEngine()
    if (!e) return
    const app = useApp.getState()
    const now = e.ctx.currentTime

    if (this.mix) {
      const m = this.mix
      const p = Math.min(1, Math.max(0, (now - m.start) / (m.end - m.start)))
      const from = m.outId === 'A' ? 0 : 1
      app.showCrossfader(from + (1 - 2 * from) * p)
      if (now >= m.end + 0.03) this.finish(m)
      else this.status(`Mixing into ${app.decks[m.inId].title}`)
      return
    }

    this.stepGlide(now)

    const playing = (['A', 'B'] as DeckId[]).filter((id) => e.decks[id].playing)
    if (playing.length === 0) {
      // Nothing playing: start a deck holding a song not yet played, or the next song in the queue.
      const order: DeckId[] = this.master ? [other(this.master), this.master] : ['A', 'B']
      const ready = order.find((id) => this.isFresh(id))
      if (ready) {
        this.startDeck(ready)
        return
      }
      void this.startFromQueue()
      return
    }
    const master = playing.length === 1 ? playing[0] : app.mixer.crossfader <= 0.5 ? 'A' : 'B'
    this.master = master
    const md = app.decks[master]
    if (md.fileId) this.played.add(md.fileId)
    const next = other(master)

    if (!this.isFresh(next)) {
      void this.prepare(next)
      this.status(this.loading ? 'Loading the next song…' : 'Waiting for the queue…')
      return
    }
    const nd = app.decks[next]
    if (nd.status !== 'ready' || nd.analysis === 'analysing' || md.analysis === 'analysing') {
      this.status(`Analysing ${nd.title}…`)
      return
    }

    const out = e.decks[master]
    const plan = this.getPlan(master, next, out.rate)
    const untilMix = (plan.outStart - out.position) / out.rate
    if (untilMix > LOOKAHEAD) {
      this.status(`Next: ${nd.title}`, untilMix)
      return
    }
    this.begin(master, next, plan)
  }

  /** The other deck holds a song we have not played in this Automix run. */
  private isFresh(id: DeckId): boolean {
    const d = useApp.getState().decks[id]
    if (this.loading === id) return false
    if (d.status === 'loading') return false
    if (d.status !== 'ready' || !d.fileId) return false
    return !this.played.has(d.fileId) && d.fileId !== useApp.getState().decks[other(id)].fileId
  }

  private async prepare(id: DeckId): Promise<void> {
    if (this.loading) return
    const lib = useLibrary.getState()
    const nextId = lib.takeNext()
    if (!nextId) return
    this.loading = id
    try {
      await useApp.getState().loadTrack(id, nextId)
    } finally {
      this.loading = null
    }
  }

  private async startFromQueue(): Promise<void> {
    if (this.loading) return
    const lib = useLibrary.getState()
    if (!lib.queue.length) lib.refill()
    const id = useLibrary.getState().takeNext()
    if (!id) {
      this.status('The queue is empty. Add songs to the library or the queue.')
      return
    }
    const deck: DeckId = this.master ? other(this.master) : 'A'
    this.loading = deck
    this.status('Loading the first song…')
    try {
      await useApp.getState().loadTrack(deck, id)
    } finally {
      this.loading = null
    }
    if (this.running && useApp.getState().decks[deck].status === 'ready') this.startDeck(deck)
  }

  private startDeck(id: DeckId): void {
    const app = useApp.getState()
    if (app.mixer.channels[id].volume < 0.05) app.setChannel(id, { volume: 0.8 })
    app.setCrossfader(id === 'A' ? 0 : 1)
    if (!app.decks[id].playing) app.togglePlay(id)
    this.master = id
  }

  private getPlan(outId: DeckId, inId: DeckId, rate: number): TransitionPlan {
    const app = useApp.getState()
    const o = app.decks[outId]
    const i = app.decks[inId]
    const s = useLibrary.getState().automix
    const key = [o.fileId, i.fileId, o.bpm, o.firstBeat, i.bpm, i.firstBeat, s.mode, s.seconds, s.bars, rate.toFixed(4)].join('|')
    if (key !== this.planKey || !this.plan) {
      const mt = (d: typeof o, id: DeckId): MixTrack => ({ duration: d.duration, bpm: d.bpm, firstBeat: d.firstBeat, bands: deckBands[id] })
      this.plan = planTransition(mt(o, outId), mt(i, inId), rate, s)
      this.planKey = key
    }
    return this.plan
  }

  private begin(outId: DeckId, inId: DeckId, plan: TransitionPlan): void {
    const e = peekEngine()!
    const app = useApp.getState()
    const o = app.decks[outId]
    const i = app.decks[inId]
    if (plan.matchTempo) {
      const playingBpm = o.bpm * (1 + o.tempoPct / 100)
      app.setTempoWide(inId, syncTempo(i.bpm, playingBpm).pct)
    }
    if (app.mixer.channels[inId].volume < app.mixer.channels[outId].volume) app.setChannel(inId, { volume: app.mixer.channels[outId].volume })
    this.mix = scheduleTransition(e, outId, inId, plan, {
      outGrid: o.bpm > 0 ? { bpm: o.bpm, firstBeat: o.firstBeat } : undefined,
      userLow: { A: app.mixer.channels.A.low, B: app.mixer.channels.B.low },
    })
    // The incoming deck is now scheduled to play; reflect it in the UI and the play history.
    useApp.setState((s) => ({ decks: { ...s.decks, [inId]: { ...s.decks[inId], playing: true } } }))
    if (i.fileId) useLibrary.getState().notePlayback(inId, { id: i.fileId, name: i.title, duration: i.duration }, true)
    this.status(`Mixing into ${i.title}`)
  }

  private finish(m: ScheduledMix): void {
    this.mix = null
    const e = peekEngine()
    const app = useApp.getState()
    const lib = useLibrary.getState()
    app.stop(m.outId)
    lib.endSession(m.outId, true)
    if (e) {
      e.channels[m.outId].setEq('low', app.mixer.channels[m.outId].low, true)
      e.channels[m.inId].setEq('low', app.mixer.channels[m.inId].low, true)
    }
    app.setCrossfader(m.inId === 'A' ? 0 : 1)
    this.master = m.inId
    this.plan = null
    this.planKey = ''
    const d = useApp.getState().decks[m.inId]
    if (m.plan.glideBeats > 0 && Math.abs(d.tempoPct) > 0.05 && d.bpm > 0 && e) {
      const bpm = d.bpm * (1 + d.tempoPct / 100)
      this.glide = { deck: m.inId, from: d.tempoPct, start: e.ctx.currentTime, duration: (m.plan.glideBeats * 60) / bpm }
    }
  }

  /** Intelligent mode: ease the new song back to its own tempo after the mix. */
  private stepGlide(now: number): void {
    const g = this.glide
    if (!g) return
    const app = useApp.getState()
    if (!app.decks[g.deck].playing) {
      this.glide = null
      return
    }
    const p = Math.min(1, (now - g.start) / g.duration)
    app.setTempo(g.deck, g.from * (1 - p))
    if (p >= 1) this.glide = null
  }
}

export const automix = new AutomixController()

/** Starts or stops the controller when the setting changes. */
useLibrary.subscribe((s, prev) => {
  if (s.automix.on === prev.automix.on) return
  if (s.automix.on) automix.start()
  else automix.stop()
})
