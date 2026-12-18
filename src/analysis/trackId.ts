/**
 * Stable ID for a local file: SHA-256 of its size plus the first and last
 * 512 KB. Fast for large files, and the same file always gets the same ID.
 */
export async function trackIdFromBytes(bytes: ArrayBuffer): Promise<string> {
  const CHUNK = 512 * 1024
  const head = new Uint8Array(bytes, 0, Math.min(CHUNK, bytes.byteLength))
  const tailStart = Math.max(0, bytes.byteLength - CHUNK)
  const tail = new Uint8Array(bytes, tailStart, bytes.byteLength - tailStart)
  const size = new TextEncoder().encode(String(bytes.byteLength))
  const all = new Uint8Array(size.length + head.length + tail.length)
  all.set(size, 0)
  all.set(head, size.length)
  all.set(tail, size.length + head.length)
  const digest = await crypto.subtle.digest('SHA-256', all)
  return Array.from(new Uint8Array(digest).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('')
}
