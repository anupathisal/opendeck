import { describe, expect, it } from 'vitest'
import { isValidVideoId, parseYouTubeUrl } from '../../src/lib/youtube/parseUrl'

const ID = 'dQw4w9WgXcQ'

describe('parseYouTubeUrl', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${ID}`],
    [`https://youtube.com/watch?v=${ID}&list=PL123&index=2`],
    [`http://m.youtube.com/watch?v=${ID}`],
    [`https://music.youtube.com/watch?v=${ID}&feature=share`],
    [`https://youtu.be/${ID}`],
    [`https://youtu.be/${ID}?si=abcdef`],
    [`https://www.youtube.com/shorts/${ID}`],
    [`https://www.youtube.com/embed/${ID}?rel=0`],
    [`https://www.youtube-nocookie.com/embed/${ID}`],
    [`https://www.youtube.com/live/${ID}?feature=shared`],
    [`https://www.youtube.com/v/${ID}`],
    [`www.youtube.com/watch?v=${ID}`],
    [`youtu.be/${ID}`],
    [`  ${ID}  `],
  ])('extracts the ID from %s', (url) => {
    expect(parseYouTubeUrl(url)).toMatchObject({ ok: true, videoId: ID })
  })

  it('reads start times', () => {
    expect(parseYouTubeUrl(`https://youtu.be/${ID}?t=95`)).toEqual({ ok: true, videoId: ID, startSeconds: 95 })
    expect(parseYouTubeUrl(`https://www.youtube.com/watch?v=${ID}&t=1m30s`)).toEqual({ ok: true, videoId: ID, startSeconds: 90 })
    expect(parseYouTubeUrl(`https://www.youtube.com/watch?v=${ID}&t=1h2m3s`)).toMatchObject({ startSeconds: 3723 })
  })

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['https://vimeo.com/123456', 'not-youtube'],
    ['https://evil.com/watch?v=dQw4w9WgXcQ', 'not-youtube'],
    ['https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ', 'not-youtube'],
    ['javascript:alert(1)', 'not-youtube'],
    ['https://www.youtube.com/watch', 'no-video-id'],
    ['https://www.youtube.com/@somechannel', 'no-video-id'],
    ['https://www.youtube.com/watch?v=short', 'invalid-id'],
    ['https://youtu.be/dQw4w9WgXcQextra', 'invalid-id'],
    ['https://www.youtube.com/watch?v=dQw4w9W<Xc>', 'invalid-id'],
    ['http://[bad', 'malformed'],
  ])('rejects %j as %s', (input, reason) => {
    expect(parseYouTubeUrl(input)).toEqual({ ok: false, reason })
  })
})

describe('isValidVideoId', () => {
  it('accepts exactly 11 URL-safe characters', () => {
    expect(isValidVideoId(ID)).toBe(true)
    expect(isValidVideoId('a-b_c-d_e-f')).toBe(true)
    expect(isValidVideoId('abc')).toBe(false)
    expect(isValidVideoId('abcdefghij!')).toBe(false)
  })
})
