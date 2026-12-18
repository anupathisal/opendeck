import { describe, expect, it } from 'vitest'
import { AudioLoadError, decodeAudio, looksLikeAudio } from '../../src/audio/decode'
import { FakeContext } from './fakeAudio'

const bytes = (n: number) => new Uint8Array(n).buffer

describe('decodeAudio failures', () => {
  it('rejects empty files', async () => {
    const ctx = new FakeContext() as unknown as BaseAudioContext
    await expect(decodeAudio(ctx, bytes(0), 'a.mp3')).rejects.toMatchObject({ code: 'empty' })
  })
  it('rejects files that are not audio', async () => {
    const ctx = new FakeContext() as unknown as BaseAudioContext
    await expect(decodeAudio(ctx, bytes(10), 'notes.pdf', 'application/pdf')).rejects.toMatchObject({ code: 'unsupported' })
  })
  it('maps decoder errors to a friendly message', async () => {
    const fake = new FakeContext()
    fake.decodeAudioData = async () => { throw new DOMException('Unable to decode', 'EncodingError') }
    const err = await decodeAudio(fake as unknown as BaseAudioContext, bytes(10), 'broken.flac').catch((e) => e)
    expect(err).toBeInstanceOf(AudioLoadError)
    expect(err.code).toBe('decode-failed')
    expect(err.message).toContain('FLAC')
  })
  it('rejects audio with no samples', async () => {
    const fake = new FakeContext()
    fake.decodeAudioData = async () => ({ duration: 0, length: 0 })
    await expect(decodeAudio(fake as unknown as BaseAudioContext, bytes(10), 'x.wav')).rejects.toMatchObject({ code: 'decode-failed' })
  })
  it('passes a copy to the decoder so the caller keeps its bytes', async () => {
    const fake = new FakeContext()
    let got: ArrayBuffer | null = null
    fake.decodeAudioData = async (b) => { got = b; return { duration: 1, length: 1 } }
    const src = bytes(8)
    await decodeAudio(fake as unknown as BaseAudioContext, src, 'x.wav')
    expect(got).not.toBe(src)
  })
})

describe('looksLikeAudio', () => {
  it('accepts audio MIME types and known extensions', () => {
    expect(looksLikeAudio('x.bin', 'audio/mpeg')).toBe(true)
    expect(looksLikeAudio('Track.FLAC', '')).toBe(true)
    expect(looksLikeAudio('song.m4a', '')).toBe(true)
    expect(looksLikeAudio('photo.jpg', 'image/jpeg')).toBe(false)
  })
})
