import type { Context } from 'hono'

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public data: Record<string, unknown> = {},
    public override cause?: unknown,
  ) {
    super(message)
  }
}

export const badRequest = (message = 'Something went wrong while processing your request.', data: Record<string, unknown> = {}) =>
  new ApiError(400, message, data)
export const unauthorized = (message = 'The request requires valid record authorization token.') => new ApiError(401, message)
export const forbidden = (message = 'The authorized record is not allowed to perform this action.') => new ApiError(403, message)
export const notFound = (message = "The requested resource wasn't found.") => new ApiError(404, message)
export const conflict = (message: string) => new ApiError(409, message)
export const internal = (message = 'Something went wrong while processing your request.', cause?: unknown) =>
  new ApiError(500, message, {}, cause)
export const unavailable = (message: string) => new ApiError(503, message)

export function errorResponse(err: unknown, c: Context): Response {
  if (err instanceof ApiError) {
    if (err.status >= 500) console.error(err.message, err.cause ?? '')
    return c.json({ status: err.status, message: err.message, data: err.data }, err.status as 400)
  }
  console.error('unhandled error', err)
  return c.json({ status: 500, message: 'Something went wrong while processing your request.', data: {} }, 500)
}

export async function readJSON<T = Record<string, unknown>>(c: Context, limitBytes = 1 << 20): Promise<T> {
  const length = Number(c.req.header('content-length') ?? '0')
  if (length > limitBytes) throw new ApiError(413, 'Request entity too large.')
  const text = await c.req.text()
  if (text.length > limitBytes) throw new ApiError(413, 'Request entity too large.')
  if (text.trim() === '') return {} as T
  try {
    return JSON.parse(text) as T
  } catch {
    throw badRequest('Failed to read the request body.')
  }
}

export async function readForm(c: Context, limitBytes: number): Promise<FormData> {
  const length = Number(c.req.header('content-length') ?? '0')
  if (length > limitBytes) throw new ApiError(413, 'Request entity too large.')
  try {
    return await c.req.raw.formData()
  } catch {
    throw badRequest('Failed to read the multipart form.')
  }
}
