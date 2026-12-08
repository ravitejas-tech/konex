/** Compact count: 12400 -> "12.4k", 1250000 -> "1.3M". One decimal, trailing ".0" dropped. */
export function formatCount(n: number): string {
  if (n < 1000) return String(n)
  const thousands = parseFloat((n / 1000).toFixed(1))
  // Rounding can reach 1000k (999999 -> 1000.0), which must show as 1M.
  if (thousands < 1000) return `${thousands}k`
  return `${parseFloat((n / 1_000_000).toFixed(1))}M`
}
