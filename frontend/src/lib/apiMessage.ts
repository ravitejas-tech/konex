import { isAxiosError } from 'axios'

export class UserError extends Error {}

/** The server's own explanation for a failed request, or a fallback when it gave none. */
export function apiMessage(error: unknown, fallback: string): string {
  if (error instanceof UserError) return error.message
  return (isAxiosError(error) && error.response?.data?.message) || fallback
}
