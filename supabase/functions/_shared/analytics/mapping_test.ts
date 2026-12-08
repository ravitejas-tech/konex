import { assertEquals } from '@std/assert'
import type { InstagramMedia } from './instagram.ts'
import { mapInstagramMedia, mapYouTubeVideo, parseISODuration } from './mapping.ts'
import type { YouTubeVideo } from './youtube.ts'

const media = (fields: Partial<InstagramMedia>): InstagramMedia => ({
  id: '',
  caption: '',
  mediaType: '',
  mediaProductType: '',
  permalink: '',
  thumbnailURL: '',
  mediaURL: '',
  timestamp: null,
  likeCount: null,
  commentsCount: null,
  ...fields,
})

Deno.test('instagram media types map to content types', () => {
  const cases: [string, string, string][] = [
    ['REELS', 'VIDEO', 'reel'],
    ['FEED', 'IMAGE', 'image'],
    ['FEED', 'CAROUSEL_ALBUM', 'carousel'],
    ['FEED', 'VIDEO', 'video'],
  ]
  for (const [product, mediaType, want] of cases) {
    const post = mapInstagramMedia(media({ mediaProductType: product, mediaType }))
    assertEquals([post.contentType, post.platform], [want, 'instagram'])
  }
})

Deno.test('the instagram title is the first caption line, at most 120 characters', () => {
  const long = 'é'.repeat(300)
  assertEquals(mapInstagramMedia(media({ caption: 'Line one\nLine two' })).title, 'Line one')
  assertEquals(mapInstagramMedia(media({ caption: long + '\nrest' })).title, 'é'.repeat(120))
  assertEquals(mapInstagramMedia(media({ caption: '' })).title, '')
})

Deno.test('instagram metrics keep only the counts Meta reported', () => {
  const ts = new Date(Date.UTC(2024, 0, 2, 3, 4, 5))
  const post = mapInstagramMedia(media({ id: '1', permalink: 'p', mediaURL: 'media', timestamp: ts, likeCount: 830, commentsCount: 41 }))
  assertEquals(post.metrics, { likes: 830, comments: 41 })
  assertEquals([post.thumbnailURL, post.externalID, post.permalink, post.postedAt?.getTime()], ['media', '1', 'p', ts.getTime()])
  const bare = mapInstagramMedia(media({ thumbnailURL: 'thumb', mediaURL: 'media' }))
  assertEquals(bare.metrics, {})
  assertEquals(bare.thumbnailURL, 'thumb')
})

Deno.test('youtube videos map, and only public finished uploads are kept', () => {
  const base: YouTubeVideo = {
    id: 'abc',
    title: 'T',
    description: 'D',
    publishedAt: '2024-01-02T03:04:05Z',
    duration: 'PT45S',
    privacyStatus: 'public',
    liveBroadcastContent: 'none',
    thumbnailURL: 'th',
    viewCount: 10,
    likeCount: null,
    commentCount: 2,
  }
  const post = mapYouTubeVideo(base)!
  assertEquals([post.contentType, post.platform, post.externalID, post.caption, post.title, post.thumbnailURL], [
    'short',
    'youtube',
    'abc',
    'D',
    'T',
    'th',
  ])
  assertEquals(post.permalink, 'https://www.youtube.com/watch?v=abc')
  assertEquals(post.postedAt?.toISOString(), '2024-01-02T03:04:05.000Z')
  assertEquals(post.metrics, { views: 10, comments: 2 })

  for (const [duration, want] of [['PT3M1S', 'video'], ['PT3M', 'short'], ['P0D', 'video']]) {
    assertEquals(mapYouTubeVideo({ ...base, duration })?.contentType, want)
  }
  for (
    const change of [{ privacyStatus: 'unlisted' }, { privacyStatus: 'private' }, { liveBroadcastContent: 'upcoming' }, {
      liveBroadcastContent: 'live',
    }]
  ) {
    assertEquals(mapYouTubeVideo({ ...base, ...change }), null)
  }
  assertEquals(mapYouTubeVideo({ ...base, publishedAt: 'yesterday' })?.postedAt, null)
})

Deno.test('ISO 8601 durations read their time part only', () => {
  const cases: [string, number | null][] = [['PT5M30S', 330], ['PT1H', 3600], ['PT59S', 59], ['P0D', null], ['', null], ['PT', null]]
  for (const [input, want] of cases) assertEquals(parseISODuration(input), want)
})
