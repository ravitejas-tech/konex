import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

// Longest matching prefix wins, so /leads/:id/vpi resolves to "Lead VPI" before "Leads".
const TITLES: [string, string][] = [
  ['/login', 'Sign in'],
  ['/dashboard', 'Dashboard'],
  ['/contact-requests', 'Inquiries'],
  ['/leads/', 'Lead VPI'],
  ['/leads', 'Leads'],
  ['/pipeline', 'Pipeline'],
  ['/proposals', 'Proposals'],
  ['/campaigns', 'Campaigns'],
  ['/calendar', 'Calendar'],
  ['/posts', 'Post'],
  ['/knowledge', 'Knowledge Base'],
  ['/design', 'Design'],
  ['/email-blasts', 'Email Blasts'],
  ['/email-templates', 'Templates'],
  ['/senders', 'Senders'],
  ['/domains', 'Domains'],
  ['/users', 'Users'],
  ['/roles', 'Roles'],
  ['/vpi', 'VPI Config'],
]

export default function DocumentTitle() {
  const { pathname } = useLocation()
  useEffect(() => {
    const match = TITLES.filter(([prefix]) => pathname === prefix || pathname.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`))
      .sort((a, b) => b[0].length - a[0].length)[0]
    document.title = match ? `${match[1]} · Scoutr` : 'Scoutr'
  }, [pathname])
  return null
}
