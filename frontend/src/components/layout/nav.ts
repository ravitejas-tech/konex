import { BarChart3, Mail, Send, SlidersHorizontal, Users, type LucideIcon } from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/overview', label: 'Overview', icon: BarChart3 },
  { to: '/campaigns', label: 'Campaigns', icon: Send },
  { to: '/contacts', label: 'Contacts', icon: Users },
  { to: '/templates', label: 'Templates', icon: Mail },
  { to: '/settings', label: 'Settings', icon: SlidersHorizontal },
]

export const FLOW_ROUTES: RegExp[] = [
  /^\/campaigns\/new$/,
  /^\/contacts\/(new|import|share)$/,
  /^\/contacts\/shared\/[^/]+$/,
  /^\/contacts\/(?!sharing$)[^/]+$/,
  /^\/templates\/[^/]+$/,
  /^\/settings\/password$/,
]

export function isFlowRoute(pathname: string): boolean {
  return FLOW_ROUTES.some((pattern) => pattern.test(pathname))
}

export function isActive(pathname: string, to: string): boolean {
  return pathname === to || pathname.startsWith(`${to}/`)
}
