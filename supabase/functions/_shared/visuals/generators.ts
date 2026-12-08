import { truncate } from './text.ts'

export interface VisualOptions {
  generator: string
  tier: string
  duration: number
  resolution: string
  audio: boolean
  use_brand_references: boolean
  use_current_visual: boolean
  instruction: string
}

export interface GeneratorInput {
  prompt: string
  images: string[]
  videos: string[]
  startImage: string
  aspect: string
  audience: string
  options: VisualOptions
}

export type RequestBody = Record<string, unknown>

export interface VisualGenerator {
  key: string
  label: string
  description: string
  kind: 'image' | 'video'
  formats: string[]
  tiers: boolean
  durations: number[]
  resolutions: string[]
  audio: boolean
  startImage: boolean
  needsRefs: boolean
  maxImages: number
  maxVideos: number
  endpoint: string
  build: (input: GeneratorInput) => RequestBody
}

export const POST_FORMATS = ['post', 'carousel', 'article', 'blog', 'thread', 'story', 'reel']

const VIDEO_FORMATS = ['story', 'reel']

const IMAGE_TIERS: Record<string, [string, string]> = { draft: ['medium', '1k'], final: ['high', '2k'] }

const BASE: Omit<VisualGenerator, 'key' | 'label' | 'description' | 'kind' | 'endpoint' | 'build'> = {
  formats: [],
  tiers: false,
  durations: [],
  resolutions: [],
  audio: false,
  startImage: false,
  needsRefs: false,
  maxImages: 0,
  maxVideos: 0,
}

function marketingStudioImage(key: string, label: string, description: string, endpoint: string): VisualGenerator {
  return {
    ...BASE,
    key,
    label,
    description,
    kind: 'image',
    tiers: true,
    maxImages: 8,
    endpoint,
    build: (input) => {
      const tier = Object.hasOwn(IMAGE_TIERS, input.options.tier) ? IMAGE_TIERS[input.options.tier] : ['', '']
      const body: RequestBody = { prompt: input.prompt, aspect_ratio: input.aspect, quality: tier[0], resolution: tier[1] }
      if (input.images.length > 0) body.image_urls = input.images
      return body
    },
  }
}

export const VISUAL_GENERATORS: VisualGenerator[] = [
  marketingStudioImage(
    'ms-flare',
    'Marketing Studio 2.5 Flare',
    'Newest Marketing Studio image model. Campaign and product images.',
    '/marketing-studio/image/flare',
  ),
  marketingStudioImage(
    'ms-sunburst',
    'Marketing Studio 2.5 Sunburst',
    'Alternative 2.5 look for campaign images. Try it when Flare misses the mood.',
    '/marketing-studio/image/sunburst',
  ),
  marketingStudioImage(
    'ms-alpha',
    'Marketing Studio 2.0 Alpha',
    'Earlier Marketing Studio model. Good at editing from reference images.',
    '/marketing-studio/image',
  ),
  {
    ...BASE,
    key: 'ads-studio',
    label: 'Ads Studio',
    description: 'Turns the brief into a finished ad concept. Fixed 2k, high quality.',
    kind: 'image',
    maxImages: 8,
    endpoint: '/higgsfield/ads-studio/v1.0',
    build: (input) => {
      const body: RequestBody = { prompt: input.prompt, aspect_ratio: input.aspect, batch_size: 1, language: 'en' }
      if (input.audience !== '') body.target_audience = truncate(input.audience, 2_000)
      if (input.images.length > 0) body.image_urls = input.images
      return body
    },
  },
  {
    ...BASE,
    key: 'seedance-i2v',
    label: 'Seedance 2.0 · image to video',
    description: 'Animates a start frame (the current visual or a reference image) into a short clip.',
    kind: 'video',
    formats: VIDEO_FORMATS,
    durations: [5, 8, 10, 15],
    resolutions: ['480p', '720p', '1080p'],
    audio: true,
    startImage: true,
    endpoint: '/bytedance/seedance-2.0/image-to-video',
    build: (input) => ({
      image_url: input.startImage,
      prompt: input.prompt,
      duration: input.options.duration,
      resolution: input.options.resolution,
      generate_audio: input.options.audio,
    }),
  },
  {
    ...BASE,
    key: 'seedance-ref',
    label: 'Seedance 2.0 · from references',
    description: 'Builds a clip from your reference images and videos.',
    kind: 'video',
    formats: VIDEO_FORMATS,
    durations: [5, 8, 10, 15],
    resolutions: ['480p', '720p', '1080p'],
    audio: true,
    needsRefs: true,
    maxImages: 9,
    maxVideos: 3,
    endpoint: '/bytedance/seedance-2.0/reference-to-video',
    build: (input) => {
      const body: RequestBody = {
        prompt: input.prompt,
        duration: input.options.duration,
        resolution: input.options.resolution,
        aspect_ratio: input.aspect,
        generate_audio: input.options.audio,
      }
      if (input.images.length > 0) body.image_urls = input.images
      if (input.videos.length > 0) body.video_urls = input.videos
      return body
    },
  },
  {
    ...BASE,
    key: 'kling-turbo-i2v',
    label: 'Kling 2.5 Turbo · image to video',
    description: 'Fast, simple animation of a start frame. 5 or 10 seconds.',
    kind: 'video',
    formats: VIDEO_FORMATS,
    durations: [5, 10],
    startImage: true,
    endpoint: '/kling-video/v2.5-turbo/standard/image-to-video',
    build: (input) => ({ prompt: input.prompt, image_url: input.startImage, duration: input.options.duration }),
  },
]

export function findGenerator(key: string): VisualGenerator | undefined {
  return VISUAL_GENERATORS.find((generator) => generator.key === key)
}

export function offeredFor(generator: VisualGenerator, format: string): boolean {
  return generator.formats.length === 0 || generator.formats.includes(format)
}

export function defaultGenerator(format: string): string {
  return format === 'reel' ? 'seedance-i2v' : 'ms-flare'
}

export function normalizeOptions(generator: VisualGenerator, options: VisualOptions): VisualOptions {
  const out = { ...options }
  if (generator.tiers) {
    if (!Object.hasOwn(IMAGE_TIERS, out.tier)) out.tier = 'draft'
  } else {
    out.tier = ''
  }
  if (generator.durations.length > 0) {
    if (!generator.durations.includes(out.duration)) out.duration = generator.durations[0]
  } else {
    out.duration = 0
  }
  if (generator.resolutions.length > 0) {
    if (!generator.resolutions.includes(out.resolution)) out.resolution = '720p'
  } else {
    out.resolution = ''
  }
  out.audio = generator.audio && out.audio
  out.instruction = truncate(out.instruction.trim(), 1_000)
  return out
}

export function generatorJSON(generator: VisualGenerator): Record<string, unknown> {
  const json: Record<string, unknown> = {
    key: generator.key,
    label: generator.label,
    description: generator.description,
    kind: generator.kind,
    tiers: generator.tiers,
  }
  if (generator.durations.length > 0) json.durations = generator.durations
  if (generator.resolutions.length > 0) json.resolutions = generator.resolutions
  Object.assign(json, {
    audio: generator.audio,
    needs_start_image: generator.startImage,
    needs_reference: generator.needsRefs,
    max_images: generator.maxImages,
    max_videos: generator.maxVideos,
    formats: POST_FORMATS.filter((format) => offeredFor(generator, format)),
  })
  return json
}

export function generatorCatalog(): { generators: Record<string, unknown>[]; defaults: Record<string, string> } {
  const defaults: Record<string, string> = {}
  for (const format of POST_FORMATS) defaults[format] = defaultGenerator(format)
  return { generators: VISUAL_GENERATORS.map(generatorJSON), defaults }
}

const OPTION_FIELDS: Record<keyof VisualOptions, (value: unknown) => boolean> = {
  generator: (value) => typeof value === 'string',
  tier: (value) => typeof value === 'string',
  duration: (value) => typeof value === 'number' && Number.isSafeInteger(value),
  resolution: (value) => typeof value === 'string',
  audio: (value) => typeof value === 'boolean',
  use_brand_references: (value) => typeof value === 'boolean',
  use_current_visual: (value) => typeof value === 'boolean',
  instruction: (value) => typeof value === 'string',
}

export function parseVisualOptions(raw: unknown): VisualOptions | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const input = raw as Record<string, unknown>
  const options: Record<string, unknown> = {
    generator: '',
    tier: '',
    duration: 0,
    resolution: '',
    audio: false,
    use_brand_references: false,
    use_current_visual: false,
    instruction: '',
  }
  for (const [field, valid] of Object.entries(OPTION_FIELDS)) {
    const value = input[field]
    if (value === undefined || value === null) continue
    if (!valid(value)) return null
    options[field] = value
  }
  return options as unknown as VisualOptions
}
