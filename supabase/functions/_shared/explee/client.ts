const DEFAULT_BASE_URL = 'https://api.explee.com'
const REQUEST_TIMEOUT_MS = 30_000

export interface ExpleeHotLead {
  erased: boolean
  person_id: string
  campaign_id: number
  name: string
  email: string
  job_title: string
  company_name: string
  company_domain: string
  linkedin_url: string
  country: string
  phone: string
  why_hot: string
}

export interface ExpleeThreadMessage {
  id: string
  /** "sent" (ours) or "reply" (theirs) */
  type: string
  from_email: string
  to_email: string
  subject: string
  body_text: string
  intent: string
  ts: Date | null
}

export interface ExpleeThread {
  erased: boolean
  latest_intent: string
  messages: ExpleeThreadMessage[]
}

export class ExpleeStatusError extends Error {
  readonly status: number
  readonly body: string

  constructor(status: number, body: string) {
    super(`explee returned HTTP ${status}: ${body}`)
    this.status = status
    this.body = body
  }
}

type Json = Record<string, unknown>
type Fetch = (input: string, init?: RequestInit) => Promise<Response>

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const flag = (value: unknown): boolean => value === true
const object = (value: unknown): Json => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {})
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

function timestamp(value: unknown): Date | null {
  if (value === null || value === undefined) return null
  const date = typeof value === 'string' ? new Date(value) : new Date(NaN)
  if (Number.isNaN(date.getTime())) throw new Error(`invalid message timestamp ${JSON.stringify(value)}`)
  return date
}

function hotLead(raw: unknown): ExpleeHotLead {
  const lead = object(raw)
  return {
    erased: flag(lead.erased),
    person_id: text(lead.person_id),
    campaign_id: typeof lead.campaign_id === 'number' ? lead.campaign_id : 0,
    name: text(lead.name),
    email: text(lead.email),
    job_title: text(lead.job_title),
    company_name: text(lead.company_name),
    company_domain: text(lead.company_domain),
    linkedin_url: text(lead.linkedin_url),
    country: text(lead.country),
    phone: text(lead.phone),
    why_hot: text(lead.why_hot),
  }
}

function threadMessage(raw: unknown): ExpleeThreadMessage {
  const message = object(raw)
  return {
    id: text(message.id),
    type: text(message.type),
    from_email: text(message.from_email),
    to_email: text(message.to_email),
    subject: text(message.subject),
    body_text: text(message.body_text),
    intent: text(message.intent),
    ts: timestamp(message.ts),
  }
}

export function pathEscape(segment: string): string {
  return encodeURIComponent(segment)
    .replace(/[!'()*]/g, (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase())
    .replace(/%(24|26|2B|3A|3D|40)/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
}

/** Reads hot leads and their conversations from the Explee public API (https://api.explee.com/public/api/llms.txt). */
export class ExpleeClient {
  readonly baseURL: string
  readonly apiKey: string
  readonly fetcher: Fetch

  constructor(baseURL: string, apiKey: string, fetcher: Fetch = fetch) {
    this.baseURL = (baseURL.trim() === '' ? DEFAULT_BASE_URL : baseURL).replace(/\/+$/, '')
    this.apiKey = apiKey
    this.fetcher = fetcher
  }

  async hotLeads(): Promise<ExpleeHotLead[]> {
    const leads: ExpleeHotLead[] = []
    let offset = 0
    for (;;) {
      let page: Json
      try {
        page = object(await this.get(`/public/api/v1/autogtm/hot-leads?limit=200&offset=${offset}`))
      } catch (err) {
        throw new Error(`list hot leads: ${messageOf(err)}`, { cause: err })
      }
      leads.push(...list(page.leads).map(hotLead))
      const next = page.next_offset
      if (page.has_more !== true || typeof next !== 'number' || next <= offset) return leads
      offset = next
    }
  }

  async thread(campaignId: string, personId: string): Promise<ExpleeThread> {
    try {
      const thread = object(await this.get(`/public/api/v1/autogtm/campaigns/${pathEscape(campaignId)}/inbox/${pathEscape(personId)}`))
      return {
        erased: flag(thread.erased),
        latest_intent: text(thread.latest_intent),
        messages: list(thread.messages).map(threadMessage),
      }
    } catch (err) {
      throw new Error(`read thread ${campaignId}/${personId}: ${messageOf(err)}`, { cause: err })
    }
  }

  private async get(path: string): Promise<unknown> {
    const response = await this.fetcher(this.baseURL + path, {
      headers: { 'X-API-Key': this.apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (response.status < 200 || response.status >= 300) {
      const bytes = new Uint8Array(await response.arrayBuffer()).slice(0, 2048)
      throw new ExpleeStatusError(response.status, new TextDecoder().decode(bytes).trim())
    }
    return await response.json()
  }
}

export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function isExpleeNotFound(err: unknown): boolean {
  const status = err instanceof ExpleeStatusError ? err : err instanceof Error ? err.cause : null
  return status instanceof ExpleeStatusError && status.status === 404
}
