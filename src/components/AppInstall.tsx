import { useEffect, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { useInstall } from '../pwa/install'

/** Header button: opens the browser's install dialog, or the iPhone steps. */
export function InstallButton() {
  const { kind, install } = useInstall()
  const [iosHelp, setIosHelp] = useState(false)
  if (!kind) return null
  return (
    <>
      <button data-testid="install-app" onClick={() => (kind === 'ios' ? setIosHelp(true) : void install())}
        className="rounded-md border border-ink-600 px-2.5 py-1 text-xs text-ink-200 hover:bg-ink-700" title="Install OpenDeck as an app">
        Install
      </button>
      {iosHelp && <IOSInstallHelp onClose={() => setIosHelp(false)} />}
    </>
  )
}

export function IOSInstallHelp({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Add OpenDeck to your Home Screen" data-testid="ios-install-help"
        className="w-full max-w-sm rounded-2xl border border-ink-700 bg-ink-900 p-5 text-sm text-ink-200" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-bold text-white">Add OpenDeck to your Home Screen</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5">
          <li>In Safari, tap the <strong className="text-white">Share</strong> button (a square with an arrow). If you don&rsquo;t see it, tap <strong className="text-white">&middot;&middot;&middot;</strong> next to the address bar, then <strong className="text-white">Share</strong>.</li>
          <li>Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.</li>
          <li>Leave <strong className="text-white">Open as Web App</strong> on, then tap <strong className="text-white">Add</strong>.</li>
        </ol>
        <p className="mt-3 text-xs text-ink-400">OpenDeck then opens full screen from its icon and works without internet. Your music stays on this iPhone or iPad.</p>
        <button onClick={onClose} className="mt-5 w-full rounded-lg bg-ink-700 py-2 text-sm text-white">Close</button>
      </div>
    </div>
  )
}

/** Tells the user when the app works offline, and when a new version is ready (they choose when to reload). */
export function UpdateNotice() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW()
  useEffect(() => {
    if (!offlineReady) return
    const t = setTimeout(() => setOfflineReady(false), 6000)
    return () => clearTimeout(t)
  }, [offlineReady, setOfflineReady])
  if (!needRefresh && !offlineReady) return null
  return (
    <div role="status" data-testid={needRefresh ? 'update-ready' : 'offline-ready'}
      className="fixed left-1/2 top-14 z-50 flex w-[min(92vw,28rem)] -translate-x-1/2 items-center gap-3 rounded-lg border border-ink-600 bg-ink-800 px-3 py-2 text-sm text-white shadow-lg">
      <span className="flex-1">
        {needRefresh ? 'A new version of OpenDeck is ready. Reload when you are between songs.' : 'OpenDeck is ready to work offline.'}
      </span>
      {needRefresh && (
        <button data-testid="update-reload" onClick={() => void updateServiceWorker(true)} className="rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-ink-950">Reload</button>
      )}
      <button onClick={() => { setNeedRefresh(false); setOfflineReady(false) }} className="text-xs opacity-70 hover:opacity-100" aria-label="Dismiss">Close</button>
    </div>
  )
}
