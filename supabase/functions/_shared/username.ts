const MAX_BASE_LENGTH = 40

export function usernameBase(email: string): string {
  const address = email.trim().toLowerCase()
  const at = address.lastIndexOf('@')
  const local = at >= 0 ? address.slice(0, at) : address
  const cleaned = local
    .replace(/[^a-z0-9._-]+/g, '-')
    .slice(0, MAX_BASE_LENGTH)
    .replace(/^[-._]+|[-._]+$/g, '')
  return cleaned || 'user'
}

export function freeUsername(base: string, taken: Iterable<string>): string {
  const used = new Set(taken)
  if (!used.has(base)) return base
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`
    if (!used.has(candidate)) return candidate
  }
}
