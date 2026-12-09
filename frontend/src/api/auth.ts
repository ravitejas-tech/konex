import { supabase } from '../lib/supabase'
import type { User } from '../types'
import { UserError } from '../lib/apiMessage'

interface UserRow {
  id: string
  username: string
  name: string
  email: string
  is_active: boolean
}

export class AuthFailure extends UserError {}

async function loadUser(id: string): Promise<User> {
  const { data, error } = await supabase
    .from('users')
    .select('id, username, name, email, is_active')
    .eq('id', id)
    .maybeSingle<UserRow>()
  if (error) throw new AuthFailure('Could not load your profile. Please try again.')
  if (!data) throw new AuthFailure('This account has no profile yet. Ask someone on your team for help.')
  if (!data.is_active) throw new AuthFailure('This account is inactive. Ask someone on your team for help.')
  return {
    id: data.id,
    username: data.username,
    name: data.name,
    email: data.email,
    is_active: data.is_active,
  }
}

export async function authenticateUser(email: string, password: string): Promise<{ token: string; user: User }> {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
  if (error || !data.session) {
    const banned = /banned/i.test(error?.message ?? '')
    throw new AuthFailure(
      banned ? 'This account is inactive. Ask someone on your team for help.' : 'Invalid email or password',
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

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const { data } = await supabase.auth.getUser()
  const email = data.user?.email
  if (!email) throw new AuthFailure('Your session has expired. Please sign in again.')
  const check = await supabase.auth.signInWithPassword({ email, password: currentPassword })
  if (check.error) throw new AuthFailure('Your current password is not right.')
  const { error } = await supabase.auth.updateUser({ password: newPassword })
  if (error) throw new AuthFailure(error.message || 'Could not change your password. Try again.')
}
