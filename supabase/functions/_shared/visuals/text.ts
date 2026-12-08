const encoder = new TextEncoder()

export function truncate(text: string, maxBytes: number): string {
  if (encoder.encode(text).length <= maxBytes) return text
  let out = ''
  let used = 0
  for (const char of text) {
    const size = encoder.encode(char).length
    if (used + size > maxBytes) break
    out += char
    used += size
  }
  return out
}

export function truncateChars(text: string, maxChars: number): string {
  const chars = Array.from(text)
  return chars.length > maxChars ? chars.slice(0, maxChars).join('') : text
}
