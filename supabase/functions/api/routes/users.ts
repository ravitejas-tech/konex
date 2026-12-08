import { Hono } from 'hono'
import { type AppEnv, requireModule } from '../../_shared/auth.ts'
import { isUniqueViolation, isUUID, sql } from '../../_shared/db.ts'
import { ApiError, badRequest, internal, notFound, readJSON } from '../../_shared/http.ts'
import { admin } from '../../_shared/supabase.ts'

interface UserBody {
  username?: unknown
  name?: unknown
  email?: unknown
  role?: unknown
  is_active?: unknown
  password?: unknown
}

type FieldErrors = Record<string, { code: string; message: string }>

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const BANNED_FOREVER = '876000h'

const USER_COLUMNS = sql`id, username, name, email, role, is_active, created, updated`

function validate(body: UserBody, creating: boolean) {
  const errors: FieldErrors = {}
  const values: { username?: string; name?: string; email?: string; role?: string; is_active?: boolean; password?: string } = {}
  const text = (key: keyof UserBody) => (typeof body[key] === 'string' ? (body[key] as string).trim() : undefined)

  if (creating || body.username !== undefined) {
    const username = text('username') ?? ''
    if (username === '') errors.username = { code: 'validation_required', message: 'Cannot be blank.' }
    else values.username = username
  }
  if (body.name !== undefined) {
    const name = text('name') ?? ''
    if (name.length > 255) errors.name = { code: 'validation_length_out_of_range', message: 'Must be no more than 255 characters.' }
    else values.name = name
  }
  if (creating || body.email !== undefined) {
    const email = (text('email') ?? '').toLowerCase()
    if (!EMAIL.test(email)) errors.email = { code: 'validation_is_email', message: 'Must be a valid email address.' }
    else values.email = email
  }
  if (creating || body.role !== undefined) {
    if (!isUUID(body.role)) errors.role = { code: 'validation_required', message: 'Cannot be blank.' }
    else values.role = body.role
  }
  if (body.is_active !== undefined) values.is_active = body.is_active === true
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

async function assertRoleExists(role: string | undefined) {
  if (!role) return
  const rows = await sql`select 1 from public.roles where id = ${role}`
  if (rows.length === 0) throw failed('update', { role: { code: 'validation_missing_rel_records', message: 'Failed to find all relation records with the provided ids.' } })
}

async function assertUnique(values: { username?: string; email?: string }, exceptId: string | null) {
  const errors: FieldErrors = {}
  if (values.username) {
    const rows = await sql`select 1 from public.users where username = ${values.username} and id is distinct from ${exceptId}`
    if (rows.length) errors.username = { code: 'validation_not_unique', message: 'Value must be unique.' }
  }
  if (values.email) {
    const rows = await sql`select 1 from public.users where lower(email) = ${values.email} and id is distinct from ${exceptId}`
    if (rows.length) errors.email = { code: 'validation_not_unique', message: 'Value must be unique.' }
  }
  if (Object.keys(errors).length) throw failed(exceptId ? 'update' : 'create', errors)
}

export const users = new Hono<AppEnv>({ strict: false })

users.post('/api/users', requireModule('users'), async (c) => {
  const { errors, values } = validate(await readJSON<UserBody>(c), true)
  if (Object.keys(errors).length) throw failed('create', errors)
  await assertRoleExists(values.role)
  await assertUnique(values, null)

  const { data, error } = await admin.auth.admin.createUser({
    email: values.email!,
    password: values.password!,
    email_confirm: true,
    ban_duration: values.is_active === false ? BANNED_FOREVER : undefined,
  })
  if (error || !data.user) {
    if (/already been registered|already exists/i.test(error?.message ?? '')) {
      throw failed('create', { email: { code: 'validation_not_unique', message: 'Value must be unique.' } })
    }
    throw internal('Failed to create record.', error)
  }
  try {
    const [row] = await sql`
      insert into public.users (id, email, username, name, role, is_active)
      values (${data.user.id}, ${values.email!}, ${values.username!}, ${values.name ?? ''}, ${values.role!}, ${values.is_active ?? true})
      returning ${USER_COLUMNS}
    `
    return c.json(row)
  } catch (err) {
    await admin.auth.admin.deleteUser(data.user.id)
    if (isUniqueViolation(err)) throw failed('create', { username: { code: 'validation_not_unique', message: 'Value must be unique.' } })
    throw internal('Failed to create record.', err)
  }
})

users.patch('/api/users/:id', requireModule('users'), async (c) => {
  const id = c.req.param('id')
  if (!isUUID(id)) throw notFound()
  const [existing] = await sql`select id, email, is_active from public.users where id = ${id}`
  if (!existing) throw notFound()

  const { errors, values } = validate(await readJSON<UserBody>(c), false)
  if (Object.keys(errors).length) throw failed('update', errors)
  await assertRoleExists(values.role)
  await assertUnique(values, id)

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
      if (/already been registered|already exists/i.test(error.message)) {
        throw failed('update', { email: { code: 'validation_not_unique', message: 'Value must be unique.' } })
      }
      throw internal('Failed to update record.', error)
    }
  }

  const changes: Record<string, unknown> = {}
  for (const key of ['username', 'name', 'email', 'role', 'is_active'] as const) {
    if (values[key] !== undefined) changes[key] = values[key]
  }
  const [row] = Object.keys(changes).length
    ? await sql`update public.users set ${sql(changes)} where id = ${id} returning ${USER_COLUMNS}`
    : await sql`select ${USER_COLUMNS} from public.users where id = ${id}`
  return c.json(row)
})

users.delete('/api/users/:id', requireModule('users'), async (c) => {
  const id = c.req.param('id')
  if (!isUUID(id)) throw notFound()
  const [existing] = await sql`select id from public.users where id = ${id}`
  if (!existing) throw notFound()
  const { error } = await admin.auth.admin.deleteUser(id)
  if (error) throw internal('Failed to delete record.', error)
  await sql`delete from public.users where id = ${id}`
  return c.body(null, 204)
})
