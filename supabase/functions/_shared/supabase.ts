import { createClient } from '@supabase/supabase-js'
import { secretKey, supabaseURL } from './env.ts'

export const admin = createClient(supabaseURL(), secretKey(), {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
})
