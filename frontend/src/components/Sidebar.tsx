import { useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Users, Send, LogOut, Settings, UserCog, ShieldCheck, CalendarDays, Megaphone,
  FileText, FileSignature, BarChart3, Inbox, Briefcase, ChevronDown, Handshake, KeyRound, Sparkles, Mail, BookOpen, Palette,
  type LucideIcon,
} from 'lucide-react'
import { useAuthStore } from '../store/auth'
import clsx from 'clsx'

interface NavLeaf {
  to: string
  label: string
  icon: LucideIcon
  module: string
  // Only users whose role name matches see this link.
  role?: string
}

interface NavGroup {
  id: string
  label: string
  icon: LucideIcon
  // Children are either links or one more level of labelled sub-groups.
  children: (NavLeaf | NavSubGroup)[]
}

interface NavSubGroup {
  label: string
  items: NavLeaf[]
}

const DASHBOARD: NavLeaf = { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, module: 'dashboard' }

const GROUPS: NavGroup[] = [
  {
    id: 'sales',
    label: 'Sales CRM',
    icon: Handshake,
    children: [
      { to: '/contact-requests', label: 'Inquiries', icon: Inbox, module: 'contact_requests' },
      { to: '/leads', label: 'Leads', icon: Users, module: 'leads' },
      { to: '/pipeline', label: 'Pipeline', icon: Briefcase, module: 'pipeline' },
      { to: '/proposals', label: 'Proposals', icon: FileSignature, module: 'proposals' },
    ],
  },
  {
    id: 'marketing',
    label: 'Marketing Studio',
    icon: Sparkles,
    children: [
      { to: '/campaigns', label: 'Campaigns', icon: Megaphone, module: 'campaigns' },
      { to: '/calendar', label: 'Calendar', icon: CalendarDays, module: 'calendar' },
      { to: '/analytics', label: 'Analytics', icon: BarChart3, module: 'analytics' },
      { to: '/email-blasts', label: 'Email Blasts', icon: Send, module: 'email_blasts' },
      { to: '/email-templates', label: 'Templates', icon: FileText, module: 'email_templates' },
    ],
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: Settings,
    children: [
      {
        label: 'Email Delivery',
        items: [
          { to: '/senders', label: 'Senders', icon: Mail, module: 'senders' },
          { to: '/domains', label: 'Domains', icon: ShieldCheck, module: 'domains' },
        ],
      },
      {
        label: 'Administration',
        items: [
          { to: '/users', label: 'Users', icon: UserCog, module: 'users' },
          { to: '/roles', label: 'Roles', icon: KeyRound, module: 'dashboard', role: 'admin' },
          { to: '/knowledge', label: 'Knowledge Base', icon: BookOpen, module: 'dashboard', role: 'admin' },
          { to: '/design', label: 'Design', icon: Palette, module: 'dashboard', role: 'admin' },
          { to: '/vpi', label: 'VPI Config', icon: BarChart3, module: 'users' },
        ],
      },
    ],
  },
]

const isSubGroup = (c: NavLeaf | NavSubGroup): c is NavSubGroup => 'items' in c

const leavesOf = (g: NavGroup): NavLeaf[] => g.children.flatMap((c) => (isSubGroup(c) ? c.items : [c]))

const matches = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`)

function NavItem({ to, label, icon: Icon, nested }: NavLeaf & { nested?: boolean }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        clsx(
          'flex items-center gap-2.5 py-1.5 rounded-md text-sm font-medium transition-colors border border-transparent',
          nested ? 'pl-3 pr-2' : 'px-3 py-2',
          isActive
            ? 'nav-item-active'
            : 'text-muted-foreground hover:bg-muted hover:text-sidebar-foreground',
        )
      }
    >
      <Icon size={15} />
      {label}
    </NavLink>
  )
}

function Section({ group, links, pathname }: { group: NavGroup; links: Set<string>; pathname: string }) {
  const leaves = leavesOf(group).filter((l) => links.has(l.to))
  const hasActive = leaves.some((l) => matches(pathname, l.to))
  const [open, setOpen] = useState(hasActive)
  // Re-open when navigating into the section from elsewhere (e.g. a deep link).
  const [lastActive, setLastActive] = useState(hasActive)
  if (hasActive !== lastActive) {
    setLastActive(hasActive)
    if (hasActive) setOpen(true)
  }

  if (leaves.length === 0) return null
  const Icon = group.icon

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={clsx(
          'w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-semibold transition-colors',
          hasActive ? 'text-sidebar-foreground' : 'text-muted-foreground hover:bg-muted hover:text-sidebar-foreground',
        )}
      >
        <Icon size={15} />
        <span className="flex-1 text-left">{group.label}</span>
        <ChevronDown size={14} className={clsx('transition-transform', !open && '-rotate-90')} />
      </button>

      {open && (
        <div className="ml-[1.1rem] mt-0.5 pl-2 border-l border-sidebar-border space-y-0.5">
          {group.children.map((child) => {
            if (!isSubGroup(child)) {
              return links.has(child.to) ? <NavItem key={child.to} {...child} nested /> : null
            }
            const items = child.items.filter((i) => links.has(i.to))
            if (items.length === 0) return null
            return (
              <div key={child.label} className="pt-1.5">
                <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                  {child.label}
                </div>
                <div className="space-y-0.5">
                  {items.map((item) => <NavItem key={item.to} {...item} nested />)}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default function Sidebar() {
  const { user, logout } = useAuthStore()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const userModules = user?.modules ?? []
  const allowed = new Set(
    [DASHBOARD, ...GROUPS.flatMap(leavesOf)].filter((l) => userModules.includes(l.module) && (!l.role || l.role === user?.role)).map((l) => l.to),
  )

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  return (
    <aside className="w-56 bg-sidebar border-r border-sidebar-border flex flex-col">
      {/* Logo */}
      <div className="h-14 flex items-center px-5 border-b border-sidebar-border">
        <span className="text-[1.75rem] font-extrabold tracking-tight leading-none">
          Sco<span className="text-primary">u</span>tr
        </span>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-2.5 py-4 space-y-1 overflow-y-auto">
        {allowed.has(DASHBOARD.to) && <NavItem {...DASHBOARD} />}
        {GROUPS.map((group) => (
          <Section key={group.id} group={group} links={allowed} pathname={pathname} />
        ))}
      </nav>

      {/* User */}
      <div className="px-4 py-3 border-t border-sidebar-border">
        <div className="text-xs text-muted-foreground mb-0.5 truncate">{user?.name}</div>
        <div className="text-xs text-muted-foreground capitalize mb-3">{user?.role?.replace('_', ' ')}</div>
        <button
          onClick={handleLogout}
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-destructive transition-colors"
        >
          <LogOut size={13} />
          Sign out
        </button>
      </div>
    </aside>
  )
}
