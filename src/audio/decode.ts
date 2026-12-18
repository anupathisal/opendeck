export type AudioLoadErrorCode = 'empty' | 'unsupported' | 'decode-failed' | 'too-large'

export class AudioLoadError extends Error {
  readonly code: AudioLoadErrorCode
  constructor(code: AudioLoadErrorCode, message: string) {
    super(message)
    this.code = code
    this.name = 'AudioLoadError'
  }
}

export const SUPPORTED_EXTENSIONS = ['mp3', 'wav', 'wave', 'flac', 'ogg', 'oga', 'opus', 'm4a', 'aac', 'mp4', 'webm', 'aif', 'aiff']
const MAX_BYTES = 1024 * 1024 * 1024 // 1 GB

export function fileExtension(name: string): string {
  const i = name.lastIndexOf('.')
  return i < 0 ? '' : name.slice(i + 1).toLowerCase()
}

/** Cheap check before decoding. The browser decoder has the final word. */
export function looksLikeAudio(name: string, mime: string): boolean {
  if (mime.startsWith('audio/')) return true
  return SUPPORTED_EXTENSIONS.includes(fileExtension(name))
}

export function friendlyLoadError(err: unknown): string {
  if (err instanceof AudioLoadError) return err.message
  return 'Something went wrong while loading this file.'
}

/** Decodes encoded audio bytes, mapping every failure to an AudioLoadError. */
export async function decodeAudio(
  ctx: BaseAudioContext,
  bytes: ArrayBuffer,
  name: string,
  mime = '',
): Promise<AudioBuffer> {
  if (bytes.byteLength === 0) throw new AudioLoadError('empty', `"${name}" is empty.`)
  if (bytes.byteLength > MAX_BYTES) throw new AudioLoadError('too-large', `"${name}" is larger than 1 GB.`)
  if (!looksLikeAudio(name, mime)) {
    throw new AudioLoadError('unsupported', `"${name}" is not an audio file OpenDeck can read.`)
  }
  try {
    // decodeAudioData detaches the buffer, so give it a copy.
    const buffer = await ctx.decodeAudioData(bytes.slice(0))
    if (buffer.length === 0 || buffer.duration === 0) {
      throw new AudioLoadError('decode-failed', `"${name}" contains no audio.`)
    }
    return buffer
  } catch (e) {
    if (e instanceof AudioLoadError) throw e
    const ext = fileExtension(name).toUpperCase() || 'this'
    throw new AudioLoadError(
      'decode-failed',
      `This browser could not decode "${name}". The file may be damaged, or ${ext} audio may not be supported here.`,
    )
  }
}
