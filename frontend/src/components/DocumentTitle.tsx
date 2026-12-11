import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

// Longest matching prefix wins, so /campaigns/new resolves to "New campaign" before "Campaigns".
const TITLES: Array<[string, string]> = [
  ['/login', 'Sign in'],
  ['/privacy', 'Privacy policy'],
  ['/terms', 'Terms of service'],
  ['/overview', 'Overview'],
  ['/campaigns', 'Campaigns'],
  ['/campaigns/new', 'New campaign'],
  ['/contacts', 'Contacts'],
  ['/contacts/new', 'Add contact'],
  ['/contacts/import', 'Import contacts'],
  ['/contacts/sharing', 'Sharing'],
  ['/contacts/share', 'Share contacts'],
  ['/contacts/shared', 'Shared contacts'],
  ['/templates', 'Templates'],
  ['/settings', 'Settings'],
  ['/settings/accounts', 'Email accounts'],
  ['/settings/people', 'People'],
  ['/settings/password', 'Change password'],
]

export default function DocumentTitle() {
  const { pathname } = useLocation()
  useEffect(() => {
    const match = TITLES.filter(([prefix]) => pathname === prefix || pathname.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`))
      .sort((a, b) => b[0].length - a[0].length)[0]
    if (pathname === '/') document.title = 'Konex · Stay in touch with the people you’ve met'
    else document.title = match ? `${match[1]} · Konex` : 'Konex'
  }, [pathname])
  return null
}
