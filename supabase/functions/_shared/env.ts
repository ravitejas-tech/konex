export function env(name: string, fallback = ''): string {
  const value = Deno.env.get(name)
  return value === undefined || value.trim() === '' ? fallback : value.trim()
}

export function frontendURL(): string {
  return env('FRONTEND_URL', 'http://localhost:5180').replace(/\/+$/, '')
}

export function supabaseURL(): string {
  return env('SUPABASE_URL').replace(/\/+$/, '')
}

export function functionsURL(): string {
  return `${supabaseURL()}/functions/v1`
}

export function secretKey(): string {
  return env('SB_SECRET_KEY') || env('SUPABASE_SERVICE_ROLE_KEY')
}
