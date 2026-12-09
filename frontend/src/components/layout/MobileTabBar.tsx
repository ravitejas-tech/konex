import { NavLink, useLocation } from 'react-router-dom'
import clsx from 'clsx'
import { NAV_ITEMS, isActive } from './nav'

export default function MobileTabBar() {
  const { pathname } = useLocation()
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-40 grid h-20 grid-cols-5 gap-1 rounded-[28px] bg-secondary p-2 shadow-[10px_14px_28px_rgba(30,42,59,.14),-8px_-8px_18px_rgba(255,255,255,.9),inset_-4px_-5px_10px_rgba(30,42,59,.05),inset_4px_5px_10px_rgba(255,255,255,.95)] md:hidden"
    >
      {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
        const active = isActive(pathname, to)
        return (
          <NavLink
            key={to}
            to={to}
            aria-current={active ? 'page' : undefined}
            className={clsx(
              'flex flex-col items-center justify-center gap-[3px] rounded-[20px] text-[10px] tracking-tight transition focus-ring',
              active ? 'bg-primary font-extrabold text-primary-foreground shadow-btn' : 'font-bold text-muted-foreground',
            )}
          >
            <Icon size={22} strokeWidth={2.2} aria-hidden="true" />
            {label}
          </NavLink>
        )
      })}
    </nav>
  )
}
