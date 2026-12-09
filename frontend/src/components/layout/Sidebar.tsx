import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import clsx from 'clsx'
import { useAuthStore } from '../../store/auth'
import { Avatar } from '../ui'
import { NAV_ITEMS, isActive } from './nav'

export default function Sidebar() {
  const { user, logout } = useAuthStore()
  const navigate = useNavigate()
  const { pathname } = useLocation()

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  return (
    <aside className="hidden w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex">
      <div className="flex h-20 items-center gap-3 px-5">
        <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-[15px] bg-primary font-display text-[22px] font-semibold text-primary-foreground shadow-blob">
          K
        </span>
        <span className="flex flex-col">
          <span className="font-display text-[22px] font-semibold leading-none">Konex</span>
          <span className="mt-1 text-[11px] font-bold text-muted-foreground">Email execution</span>
        </span>
      </div>

      <nav aria-label="Main" className="flex flex-1 flex-col gap-1.5 overflow-y-auto px-3 py-4">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
          const active = isActive(pathname, to)
          return (
            <NavLink
              key={to}
              to={to}
              aria-current={active ? 'page' : undefined}
              className={clsx(
                'flex h-11 items-center gap-3 rounded-[14px] px-3.5 text-sm transition focus-ring',
                active ? 'bg-primary font-extrabold text-primary-foreground shadow-btn' : 'font-bold text-muted-foreground hover:bg-card hover:text-foreground hover:shadow-clay-sm',
              )}
            >
              <Icon size={18} strokeWidth={2.3} aria-hidden="true" />
              {label}
            </NavLink>
          )
        })}
      </nav>

      <div className="m-3 flex items-center gap-3 rounded-tile bg-card p-3 shadow-clay-sm">
        <Avatar name={user?.name || user?.email || '?'} size={38} />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-extrabold">{user?.name || 'Signed in'}</span>
          <span className="truncate text-xs text-muted-foreground">{user?.email}</span>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          aria-label="Sign out"
          title="Sign out"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] text-muted-foreground transition hover:bg-secondary hover:text-destructive focus-ring"
        >
          <LogOut size={17} strokeWidth={2.3} aria-hidden="true" />
        </button>
      </div>
    </aside>
  )
}
