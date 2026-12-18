/** Formats seconds as m:ss.t (tenths). Negative values get a leading minus. */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return '--:--.-'
  const sign = seconds < 0 ? '-' : ''
  const totalTenths = Math.floor(Math.abs(seconds) * 10 + 1e-6)
  const m = Math.floor(totalTenths / 600)
  const s = Math.floor((totalTenths % 600) / 10)
  const t = totalTenths % 10
  return `${sign}${m}:${String(s).padStart(2, '0')}.${t}`
}
