import { useEffect, useState } from 'react'
import { peekEngine } from '../audio/engine'
import {
  getHeadphones, listOutputDevices, peekHeadphones, setMasterDevice, supportsHeadphoneOutput,
  supportsMasterDevice, unlockDeviceLabels, type OutputDevice,
} from '../audio/outputs'
import { useApp } from '../state/store'

/** Output device choice and the headphone (cue) mix. Every capability is detected, not assumed. */
export function AudioSettings({ onClose }: { onClose: () => void }) {
  const outputs = useApp((s) => s.outputs)
  const setOutputs = useApp((s) => s.setOutputs)
  const toast = useApp((s) => s.toast)
  const [devices, setDevices] = useState<OutputDevice[]>([])
  const engine = peekEngine()
  const canMaster = !!engine && supportsMasterDevice(engine.ctx)
  const canPhones = !!engine && supportsHeadphoneOutput() && typeof (engine.ctx as AudioContext).createMediaStreamDestination === 'function'
  const named = devices.some((d) => d.label && !/^Output \d+$/.test(d.label) && d.label !== 'System default')

  useEffect(() => {
    let alive = true
    void listOutputDevices().then((d) => alive && setDevices(d))
    return () => { alive = false }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const refresh = async () => {
    const ok = await unlockDeviceLabels()
    if (!ok) toast('The browser did not allow access to device names. Devices are listed by number.', 'error')
    setDevices(await listOutputDevices())
  }

  const chooseMaster = async (id: string) => {
    if (!engine) return
    try {
      await setMasterDevice(engine, id)
      setOutputs({ masterDevice: id })
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not switch the output device.', 'error')
    }
  }

  const choosePhones = async (id: string) => {
    if (!engine) return
    if (!id) {
      peekHeadphones()?.stop()
      setOutputs({ headphoneDevice: null })
      return
    }
    try {
      const hp = getHeadphones(engine)
      hp.setMix(outputs.headphoneMix)
      hp.setVolume(outputs.headphoneVolume)
      await hp.start(id)
      setOutputs({ headphoneDevice: id })
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not start the headphone output.', 'error')
    }
  }

  const select = 'w-full rounded-md border border-ink-600 bg-ink-850 px-2 py-2 text-sm text-white disabled:opacity-40'
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Audio settings" data-testid="audio-settings"
        className="w-full max-w-md rounded-2xl border border-ink-700 bg-ink-900 p-5" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-bold text-white">Audio outputs</h2>

        <div className="mt-4 flex flex-col gap-1">
          <label className="text-sm text-ink-200" htmlFor="master-dev">Master output (speakers)</label>
          <select id="master-dev" className={select} disabled={!canMaster} value={outputs.masterDevice} onChange={(e) => void chooseMaster(e.target.value)}>
            <option value="default">System default</option>
            {devices.filter((d) => d.id !== 'default').map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
          {!canMaster && <p className="text-xs text-ink-400" data-testid="master-unsupported">This browser always uses the system output. Chrome and Edge on desktop can choose a device.</p>}
        </div>

        <div className="mt-4 flex flex-col gap-1">
          <label className="text-sm text-ink-200" htmlFor="phones-dev">Headphones (cue)</label>
          <select id="phones-dev" className={select} disabled={!canPhones} value={outputs.headphoneDevice ?? ''} onChange={(e) => void choosePhones(e.target.value)}>
            <option value="">Off</option>
            {devices.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
          {canPhones ? (
            <p className="text-xs text-ink-400">Press CUE on a channel to hear it here before the crowd does. Use a second sound card or a USB headset.</p>
          ) : (
            <p className="text-xs text-ink-400" data-testid="phones-unsupported">This browser cannot send audio to a second output (for example Safari and iPhone). The CUE buttons have no effect here.</p>
          )}
        </div>

        {canPhones && outputs.headphoneDevice && (
          <div className="mt-4 grid grid-cols-2 gap-4">
            <label className="flex flex-col gap-1 text-xs text-ink-400">
              Cue / master mix
              <input type="range" className="od-range" min={0} max={1} step={0.01} value={outputs.headphoneMix}
                onChange={(e) => { const v = Number(e.target.value); setOutputs({ headphoneMix: v }); peekHeadphones()?.setMix(v) }} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-400">
              Headphone volume
              <input type="range" className="od-range" min={0} max={1.5} step={0.01} value={outputs.headphoneVolume}
                onChange={(e) => { const v = Number(e.target.value); setOutputs({ headphoneVolume: v }); peekHeadphones()?.setVolume(v) }} />
            </label>
          </div>
        )}

        {(canMaster || canPhones) && !named && (
          <button onClick={() => void refresh()} className="mt-4 w-full rounded-lg border border-ink-600 py-2 text-sm text-ink-200 hover:bg-ink-700">
            Show device names
          </button>
        )}
        {(canMaster || canPhones) && !named && (
          <p className="mt-1 text-[11px] text-ink-400">Your browser asks for microphone access only to reveal device names. OpenDeck never records.</p>
        )}

        <button onClick={onClose} className="mt-5 w-full rounded-lg bg-ink-700 py-2 text-sm text-white">Done</button>
      </div>
    </div>
  )
}
