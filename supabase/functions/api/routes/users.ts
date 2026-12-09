import { Hono } from 'hono'
import { type AppEnv, currentUser, requireAuth } from '../../_shared/auth.ts'
import { isUniqueViolation, isUUID, sql } from '../../_shared/db.ts'
import { ApiError, badRequest, internal, notFound, readJSON } from '../../_shared/http.ts'
import { admin } from '../../_shared/supabase.ts'
import { freeUsername, usernameBase } from '../../_shared/username.ts'

interface UserBody {
  name?: unknown
  email?: unknown
  is_active?: unknown
  password?: unknown
}

interface UserValues {
  name?: string
  email?: string
  is_active?: boolean
  password?: string
}

type FieldErrors = Record<string, { code: string; message: string }>

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const BANNED_FOREVER = '876000h'
const USERNAME_ATTEMPTS = 5

const REQUIRED = { code: 'validation_required', message: 'Cannot be blank.' }
const NOT_UNIQUE = { code: 'validation_not_unique', message: 'Value must be unique.' }

const USER_COLUMNS = sql`id, username, name, email, is_active, created, updated`

function validate(body: UserBody, creating: boolean) {
  const errors: FieldErrors = {}
  const values: UserValues = {}

  if (creating || body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (name === '') errors.name = REQUIRED
    else if (name.length > 255) errors.name = { code: 'validation_length_out_of_range', message: 'Must be no more than 255 characters.' }
    else values.name = name
  }
  if (creating || body.email !== undefined) {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (email === '') errors.email = REQUIRED
    else if (!EMAIL.test(email)) errors.email = { code: 'validation_is_email', message: 'Must be a valid email address.' }
    else values.email = email
  }
  if (body.is_active !== undefined) {
    if (typeof body.is_active !== 'boolean') errors.is_active = { code: 'validation_invalid_value', message: 'Must be true or false.' }
    else values.is_active = body.is_active
  }
  if (creating || (typeof body.password === 'string' && body.password !== '')) {
    const password = typeof body.password === 'string' ? body.password : ''
    if (password.length < 8 || password.length > 71) {
      errors.password = { code: 'validation_length_out_of_range', message: 'Must be between 8 and 71 characters.' }
    } else values.password = password
  }
  return { errors, values }
}

function failed(action: 'create' | 'update', errors: FieldErrors): ApiError {
  return badRequest(`Failed to ${action} record.`, errors)
}

async function assertEmailFree(email: string | undefined, exceptId: string | null, action: 'create' | 'update') {
  if (!email) return
  const rows = await sql`select 1 from public.users where lower(email) = ${email} and id is distinct from ${exceptId}`
  if (rows.length) throw failed(action, { email: NOT_UNIQUE })
}

async function insertUser(id: string, values: UserValues) {
  const base = usernameBase(values.email!)
  for (let attempt = 1;; attempt++) {
    const taken = await sql<{ username: string }[]>`
      select username from public.users where username = ${base} or starts_with(username, ${base + '-'})
    `
    const username = freeUsername(base, taken.map((row) => row.username))
    try {
      const [row] = await sql`
        insert into public.users (id, email, username, name, is_active)
        values (${id}, ${values.email!}, ${username}, ${values.name!}, ${values.is_active ?? true})
        returning ${USER_COLUMNS}
      `
      return row
    } catch (err) {
      const usernameTaken = isUniqueViolation(err) && (err as { constraint_name?: string }).constraint_name === 'idx_users_username'
      if (usernameTaken && attempt < USERNAME_ATTEMPTS) continue
      throw err
    }
  }
}

export const users = new Hono<AppEnv>({ strict: false })

users.post('/api/users', requireAuth, async (c) => {
  const { errors, values } = validate(await readJSON<UserBody>(c), true)
  if (Object.keys(errors).length) throw failed('create', errors)
  await assertEmailFree(values.email, null, 'create')

  const { data, error } = await admin.auth.admin.createUser({
    email: values.email!,
    password: values.password!,
    email_confirm: true,
    ban_duration: values.is_active === false ? BANNED_FOREVER : undefined,
  })
  if (error || !data.user) {
    if (/already been registered|already exists/i.test(error?.message ?? '')) throw failed('create', { email: NOT_UNIQUE })
    throw internal('Failed to create record.', error)
  }
  try {
    return c.json(await insertUser(data.user.id, values))
  } catch (err) {
    await admin.auth.admin.deleteUser(data.user.id)
    if (isUniqueViolation(err)) throw failed('create', { email: NOT_UNIQUE })
    throw internal('Failed to create record.', err)
  }
})

users.patch('/api/users/:id', requireAuth, async (c) => {
  const me = currentUser(c)
  const id = c.req.param('id')
  if (!isUUID(id)) throw notFound()
  const [existing] = await sql`select id, email, is_active from public.users where id = ${id}`
  if (!existing) throw notFound()

  const { errors, values } = validate(await readJSON<UserBody>(c), false)
  if (Object.keys(errors).length) throw failed('update', errors)
  if (id === me.id && values.is_active === false) throw badRequest("You can't deactivate your own account.")
  await assertEmailFree(values.email, id, 'update')

  const authChanges: Record<string, unknown> = {}
  if (values.email && values.email !== existing.email) {
    authChanges.email = values.email
    authChanges.email_confirm = true
  }
  if (values.password) authChanges.password = values.password
  if (values.is_active !== undefined && values.is_active !== existing.is_active) {
    authChanges.ban_duration = values.is_active ? 'none' : BANNED_FOREVER
  }
  if (Object.keys(authChanges).length) {
    const { error } = await admin.auth.admin.updateUserById(id, authChanges)
    if (error) {
      if (/already been registered|already exists/i.test(error.message)) throw failed('update', { email: NOT_UNIQUE })
      throw internal('Failed to update record.', error)
    }
  }

  const changes: Record<string, unknown> = {}
  for (const key of ['name', 'email', 'is_active'] as const) {
    if (values[key] !== undefined) changes[key] = values[key]
  }
  const [row] = Object.keys(changes).length
    ? await sql`update public.users set ${sql(changes)} where id = ${id} returning ${USER_COLUMNS}`
    : await sql`select ${USER_COLUMNS} from public.users where id = ${id}`
  return c.json(row)
})

users.delete('/api/users/:id', requireAuth, async (c) => {
  const me = currentUser(c)
  const id = c.req.param('id')
  if (!isUUID(id)) throw notFound()
  if (id === me.id) throw badRequest("You can't delete your own account.")
  const [existing] = await sql<{ id: string; name: string; owns_data: boolean }[]>`
    select u.id, u."name",
      exists (select 1 from public.leads where owner = u.id)
        or exists (select 1 from public.email_templates where owner = u.id)
        or exists (select 1 from public.email_blasts where owner = u.id)
        or exists (select 1 from public.sender_accounts where owner = u.id)
        or exists (select 1 from public.contact_shares where sender = u.id or recipient = u.id) as owns_data
    from public.users u where u.id = ${id}
  `
  if (!existing) throw notFound()
  if (existing.owns_data) {
    throw badRequest(`${existing.name || 'This person'} has their own contacts, templates or campaigns, so they can only be deactivated.`)
  }
  const { error } = await admin.auth.admin.deleteUser(id)
  if (error) throw internal('Failed to delete record.', error)
  await sql`delete from public.users where id = ${id}`
  return c.body(null, 204)
})
