import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'

export const PAGE_SIZE = 10

export function usePageParam(param = 'page'): [number, (page: number) => void] {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get(param)) || 1)
  const setPage = useCallback(
    (next: number) => {
      setParams(
        (current) => {
          const updated = new URLSearchParams(current)
          if (next <= 1) updated.delete(param)
          else updated.set(param, String(next))
          return updated
        },
        { replace: false },
      )
    },
    [param, setParams],
  )
  return [page, setPage]
}

export function pageRange(page: number, pageSize: number, total: number): { from: number; to: number } {
  if (total === 0) return { from: 0, to: 0 }
  const from = (page - 1) * pageSize + 1
  return { from, to: Math.min(total, page * pageSize) }
}

export function pageWindow(page: number, pages: number): Array<number | 'gap'> {
  const numbers = [...new Set([1, page - 1, page, page + 1, pages])]
    .filter((n) => n >= 1 && n <= pages)
    .sort((a, b) => a - b)
  const out: Array<number | 'gap'> = []
  numbers.forEach((n, i) => {
    if (i > 0 && n - numbers[i - 1] > 1) out.push('gap')
    out.push(n)
  })
  return out
}
