import { useQuery } from '@tanstack/react-query'
import api from '../api/client'
import type { EmailTemplate } from '../types'

/** Every email template the user can pick (system presets and their own); empty when loading fails. */
export const useEmailTemplates = () =>
  useQuery<EmailTemplate[]>({
    queryKey: ['email-templates'],
    queryFn: () => api.get('/email-templates/').then((r) => r.data).catch(() => []),
  })
