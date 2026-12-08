import { supabase } from '../lib/supabase'
import type { User } from '../types'

interface UserRow {
  id: string
  username: string
  name: string
  email: string
  role: string
  is_active: boolean
  role_record: { name: string; modules: string[] } | null
}

export class AuthFailure extends Error {}

async function loadUser(id: string): Promise<User> {
  const { data, error } = await supabase
    .from('users')
    .select('id, username, name, email, role, is_active, role_record:roles(name, modules)')
    .eq('id', id)
    .maybeSingle<UserRow>()
  if (error) throw new AuthFailure('Could not load your profile. Please try again.')
  if (!data) throw new AuthFailure('This account has no profile yet. Please contact an administrator.')
  if (!data.is_active) throw new AuthFailure('This account is inactive. Please contact an administrator.')
  if (!data.role_record) throw new AuthFailure('Could not load your assigned role. Please contact an administrator.')
  return {
    id: data.id,
    username: data.username,
    name: data.name,
    email: data.email,
    role: data.role_record.name,
    is_active: data.is_active,
    modules: data.role_record.modules,
  }
}

export async function authenticateUser(email: string, password: string): Promise<{ token: string; user: User }> {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
  if (error || !data.session) {
    const banned = /banned/i.test(error?.message ?? '')
    throw new AuthFailure(
      banned ? 'This account is inactive. Please contact an administrator.' : 'Invalid email or password',
    )
  }
  try {
    return { token: data.session.access_token, user: await loadUser(data.session.user.id) }
  } catch (err) {
    await supabase.auth.signOut()
    throw err
  }
}

export async function refreshAuthenticatedUser(): Promise<{ token: string; user: User }> {
  const { data } = await supabase.auth.getSession()
  if (!data.session) throw new AuthFailure('Your session has expired. Please sign in again.')
  return { token: data.session.access_token, user: await loadUser(data.session.user.id) }
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut()
}
