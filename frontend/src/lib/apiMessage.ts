import { isAxiosError } from 'axios'

/** The server's own explanation for a failed request, or a fallback when it gave none. */
export function apiMessage(error: unknown, fallback: string): string {
  return (isAxiosError(error) && error.response?.data?.message) || fallback
}
