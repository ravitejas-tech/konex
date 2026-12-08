import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { authenticate, type AppEnv } from '../_shared/auth.ts'
import { env, frontendURL } from '../_shared/env.ts'
import { errorResponse, notFound } from '../_shared/http.ts'
import { analytics } from './routes/analytics.ts'
import { domains } from './routes/domains.ts'
import { emailBlasts } from './routes/email-blasts.ts'
import { emailLists } from './routes/email-lists.ts'
import { explee } from './routes/explee.ts'
import { maintenance } from './routes/maintenance.ts'
import { marketing } from './routes/marketing.ts'
import { pipeline } from './routes/pipeline.ts'
import { proposals } from './routes/proposals.ts'
import { senders } from './routes/senders.ts'
import { signatures } from './routes/signatures.ts'
import { users } from './routes/users.ts'
import { visuals } from './routes/visuals.ts'
import { vpi } from './routes/vpi.ts'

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
    exposeHeaders: ['content-disposition', 'x-proposal-id'],
    maxAge: 86400,
  }),
)
app.use('*', authenticate)

app.get('/api/health', (c) => c.json({ code: 200, message: 'API is healthy.' }))

for (const routes of [
  users,
  pipeline,
  vpi,
  explee,
  proposals,
  signatures,
  emailBlasts,
  emailLists,
  senders,
  domains,
  marketing,
  visuals,
  analytics,
  maintenance,
]) {
  app.route('/', routes)
}

app.notFound((c) => errorResponse(notFound(), c))
app.onError(errorResponse)

Deno.serve(app.fetch)
