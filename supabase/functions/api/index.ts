import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { authenticate, type AppEnv } from '../_shared/auth.ts'
import { env, frontendURL } from '../_shared/env.ts'
import { errorResponse, notFound } from '../_shared/http.ts'
import { emailBlasts } from './routes/email-blasts.ts'
import { senders } from './routes/senders.ts'
import { users } from './routes/users.ts'

const allowedOrigins = new Set(
  [frontendURL(), ...env('CORS_ORIGINS').split(',')].map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean),
)

const app = new Hono<AppEnv>({ strict: false })

app.use(
  '*',
  cors({
    origin: (origin) => (allowedOrigins.has(origin) ? origin : null),
    allowHeaders: ['authorization', 'x-client-info', 'apikey', 'content-type'],
    allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    maxAge: 86400,
  }),
)
app.use('*', authenticate)

app.get('/api/health', (c) => c.json({ code: 200, message: 'API is healthy.' }))

for (const routes of [users, emailBlasts, senders]) {
  app.route('/', routes)
}

app.notFound((c) => errorResponse(notFound(), c))
app.onError(errorResponse)

Deno.serve(app.fetch)
