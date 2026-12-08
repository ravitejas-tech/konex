#!/usr/bin/env node
// Usage: node supabase/scripts/create-user.mjs <email> <username> [role] [display name]
// Reads SUPABASE_URL and SUPABASE_SECRET_KEY from the repo's .env and asks for the password without echoing it.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const env = Object.fromEntries(
  readFileSync(resolve(root, '.env'), 'utf8')
    .split('\n')
    .map((line) => line.match(/^([A-Z0-9_]+)=(.*)$/))
    .filter(Boolean)
    .map(([, key, value]) => [key, value.trim()]),
)

const [email, username, roleName = 'admin', ...nameParts] = process.argv.slice(2)
if (!email || !username) {
  console.error('Usage: node supabase/scripts/create-user.mjs <email> <username> [role] [display name]')
  process.exit(1)
}
const url = env.SUPABASE_URL?.replace(/\/+$/, '')
const key = env.SUPABASE_SECRET_KEY
if (!url || !key) {
  console.error('SUPABASE_URL and SUPABASE_SECRET_KEY must be set in .env')
  process.exit(1)
}

function askHidden(prompt) {
  return new Promise((resolvePassword) => {
    const stdin = process.stdin
    process.stdout.write(prompt)
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')
    let value = ''
    const onData = (ch) => {
      if (ch === '\r' || ch === '\n' || ch === '\u0004') {
        stdin.setRawMode(false)
        stdin.pause()
        stdin.off('data', onData)
        process.stdout.write('\n')
        resolvePassword(value)
      } else if (ch === '\u0003') {
        process.exit(130)
      } else if (ch === '\u007f') {
        value = value.slice(0, -1)
      } else {
        value += ch
      }
    }
    stdin.on('data', onData)
  })
}

const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }

async function request(path, init = {}) {
  const response = await fetch(`${url}${path}`, { ...init, headers: { ...headers, ...init.headers } })
  const text = await response.text()
  const body = text ? JSON.parse(text) : null
  if (!response.ok) throw new Error(body?.msg || body?.message || body?.error_description || `HTTP ${response.status}`)
  return body
}

const roles = await request(`/rest/v1/roles?select=id,name&name=eq.${encodeURIComponent(roleName)}`)
if (!roles.length) {
  console.error(`Role "${roleName}" does not exist. Seeded roles: admin, sales_executive, accounts, project_manager.`)
  process.exit(1)
}

const password = await askHidden(`Password for ${email} (8+ characters): `)
if (password.length < 8) {
  console.error('Password must be at least 8 characters.')
  process.exit(1)
}

const user = await request('/auth/v1/admin/users', {
  method: 'POST',
  body: JSON.stringify({ email, password, email_confirm: true }),
})
try {
  await request('/rest/v1/users', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ id: user.id, email: email.toLowerCase(), username, name: nameParts.join(' '), role: roles[0].id, is_active: true }),
  })
} catch (err) {
  await request(`/auth/v1/admin/users/${user.id}`, { method: 'DELETE' }).catch(() => undefined)
  throw err
}
console.log(`Created ${roleName} user ${username} <${email}>. Sign in with this email at the app's login page.`)
