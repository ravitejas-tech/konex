import { Hono } from 'hono'
import type { AppEnv } from '../../_shared/auth.ts'

export const signatures = new Hono<AppEnv>({ strict: false })
