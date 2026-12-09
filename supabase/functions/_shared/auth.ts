import type { Context, MiddlewareHandler } from 'hono'
import { sql } from './db.ts'
import { unauthorized } from './http.ts'
import { admin } from './supabase.ts'

export interface AuthUser {
  id: string
  email: string
  username: string
  name: string
  is_active: boolean
}

export type AppEnv = { Variables: { user: AuthUser | null } }

async function verifiedUserId(token: string): Promise<string | null> {
  try {
    const { data, error } = await admin.auth.getClaims(token)
    if (!error && typeof data?.claims?.sub === 'string') return data.claims.sub
  } catch {
    // fall through to the network check
  }
  const { data, error } = await admin.auth.getUser(token)
  return error || !data.user ? null : data.user.id
}

export async function loadUser(id: string): Promise<AuthUser | null> {
  const rows = await sql<AuthUser[]>`
    select u.id, u.email, u.username, u.name, u.is_active
    from public.users u
    where u.id = ${id}
  `
  const user = rows[0]
  return user && user.is_active ? user : null
}

export const authenticate: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('user', null)
  const header = c.req.header('authorization') ?? ''
  const token = header.replace(/^Bearer\s+/i, '').trim()
  if (token && token.split('.').length === 3) {
    const id = await verifiedUserId(token)
    if (id) c.set('user', await loadUser(id))
  }
  await next()
}

export function currentUser(c: Context<AppEnv>): AuthUser {
  const user = c.get('user')
  if (!user) throw unauthorized()
  return user
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  currentUser(c)
  await next()
}
