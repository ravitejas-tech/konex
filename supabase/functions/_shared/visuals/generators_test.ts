import { assert, assertEquals, assertFalse } from '@std/assert'
import {
  defaultGenerator,
  findGenerator,
  generatorCatalog,
  normalizeOptions,
  offeredFor,
  parseVisualOptions,
  type VisualOptions,
} from './generators.ts'

const blank: VisualOptions = {
  generator: '',
  tier: '',
  duration: 0,
  resolution: '',
  audio: false,
  use_brand_references: false,
  use_current_visual: false,
  instruction: '',
}

Deno.test('options are clamped to what each generator allows', () => {
  const flare = findGenerator('ms-flare')!
  const image = normalizeOptions(flare, { ...blank, tier: 'ultra', duration: 99, audio: true })
  assertEquals([image.tier, image.duration, image.audio], ['draft', 0, false])

  const kling = findGenerator('kling-turbo-i2v')!
  const klingOptions = normalizeOptions(kling, { ...blank, duration: 7, audio: true })
  assertEquals([klingOptions.duration, klingOptions.audio], [5, false])

  const seedance = findGenerator('seedance-ref')!
  assertEquals(normalizeOptions(seedance, { ...blank, resolution: '4k' }).resolution, '720p')
  assertEquals(normalizeOptions(seedance, { ...blank, audio: true, duration: 10 }).audio, true)
})

Deno.test('video generators are for reels and stories only', () => {
  assertFalse(offeredFor(findGenerator('seedance-ref')!, 'post'))
  assert(offeredFor(findGenerator('seedance-ref')!, 'reel'))
  assert(offeredFor(findGenerator('ms-flare')!, 'story'))
  assertEquals(defaultGenerator('reel'), 'seedance-i2v')
  assertEquals(defaultGenerator('carousel'), 'ms-flare')
})

Deno.test('draft is the cheap default tier', () => {
  const flare = findGenerator('ms-flare')!
  const body = flare.build({
    prompt: 'p',
    images: [],
    videos: [],
    startImage: '',
    aspect: '3:4',
    audience: '',
    options: normalizeOptions(flare, blank),
  })
  assertEquals(body, { prompt: 'p', aspect_ratio: '3:4', quality: 'medium', resolution: '1k' })
})

Deno.test('instructions are trimmed and capped', () => {
  const options = normalizeOptions(findGenerator('ms-flare')!, { ...blank, instruction: `  ${'a'.repeat(1_500)}  ` })
  assertEquals(options.instruction.length, 1_000)
})

Deno.test('ads studio sends the audience and references but no fixed niche', () => {
  const ads = findGenerator('ads-studio')!
  const body = ads.build({
    prompt: 'p',
    images: ['https://r/1'],
    videos: [],
    startImage: '',
    aspect: '1:1',
    audience: 'buyers',
    options: blank,
  })
  assertEquals(body, {
    prompt: 'p',
    aspect_ratio: '1:1',
    batch_size: 1,
    language: 'en',
    target_audience: 'buyers',
    image_urls: ['https://r/1'],
  })
})

Deno.test('catalog lists offered formats and defaults per format', () => {
  const catalog = generatorCatalog()
  const flare = catalog.generators.find((g) => g.key === 'ms-flare')!
  assertEquals(flare.formats, ['post', 'carousel', 'article', 'blog', 'thread', 'story', 'reel'])
  assertFalse('durations' in flare)
  const seedance = catalog.generators.find((g) => g.key === 'seedance-i2v')!
  assertEquals(seedance.formats, ['story', 'reel'])
  assertEquals(seedance.durations, [5, 8, 10, 15])
  assertEquals(seedance.needs_start_image, true)
  assertEquals(catalog.defaults.reel, 'seedance-i2v')
  assertEquals(catalog.defaults.post, 'ms-flare')
})

Deno.test('visual options reject wrong types like a strict JSON bind', () => {
  assertEquals(parseVisualOptions({}), blank)
  assertEquals(parseVisualOptions({ generator: 'ms-flare', duration: 5, audio: true })?.duration, 5)
  assertEquals(parseVisualOptions({ duration: '5' }), null)
  assertEquals(parseVisualOptions({ duration: 5.5 }), null)
  assertEquals(parseVisualOptions({ audio: 'yes' }), null)
  assertEquals(parseVisualOptions([]), null)
  assertEquals(parseVisualOptions({ instruction: null })?.instruction, '')
})
