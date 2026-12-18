/**
 * Install support. Chrome, Edge and Android fire `beforeinstallprompt`, which
 * we keep so an "Install" button can open the browser's own install dialog.
 * Safari on iPhone and iPad has no such event: users add the app from the
 * Share menu, so we show those steps instead.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: BeforeInstallPromptEvent | null = null
let installed = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as BeforeInstallPromptEvent
    emit()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    installed = true
    emit()
  })
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

/** iPhone, iPad (which reports itself as a Mac with touch) and iPod. */
export function isIOS(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)
}

export type InstallKind = 'prompt' | 'ios' | null

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const snapshot = () => (deferred ? 1 : 0) + (installed ? 2 : 0)

/** What kind of install the browser offers right now, or null when already installed or unsupported. */
export function useInstall(): { kind: InstallKind; install: () => Promise<boolean> } {
  useSyncExternalStore(subscribe, snapshot, snapshot)
  const [standalone, setStandalone] = useState(isStandalone)
  useEffect(() => {
    const mq = window.matchMedia?.('(display-mode: standalone)')
    const on = () => setStandalone(isStandalone())
    mq?.addEventListener?.('change', on)
    return () => mq?.removeEventListener?.('change', on)
  }, [])
  const kind: InstallKind = standalone || installed ? null : deferred ? 'prompt' : isIOS() ? 'ios' : null
  const install = async () => {
    if (!deferred) return false
    const e = deferred
    deferred = null
    emit()
    await e.prompt()
    const { outcome } = await e.userChoice
    return outcome === 'accepted'
  }
  return { kind, install }
}

/**
 * Asks the browser to keep this site's storage (the library's audio in
 * IndexedDB) instead of clearing it when the device runs low on space.
 * Browsers decide on their own; installed apps are usually allowed.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return false
  }
}
