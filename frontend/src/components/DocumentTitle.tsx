import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { HOME_TITLE } from '../constants/site'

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

export function titleFor(pathname: string): string {
  if (pathname === '/') return HOME_TITLE
  const match = TITLES.filter(([prefix]) => pathname === prefix || pathname.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`))
    .sort((a, b) => b[0].length - a[0].length)[0]
  return match ? `${match[1]} · Konex` : 'Konex'
}

export default function DocumentTitle() {
  const { pathname } = useLocation()
  useEffect(() => {
    document.title = titleFor(pathname)
  }, [pathname])
  return null
}
