import { Suspense } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import clsx from 'clsx'
import Sidebar from './Sidebar'
import MobileTabBar from './MobileTabBar'
import { isFlowRoute } from './nav'
import { Skeleton } from '../ui'

export default function AppShell() {
  const { pathname } = useLocation()
  const flow = isFlowRoute(pathname)
  return (
    <div className="min-h-screen bg-background md:flex md:h-screen md:overflow-hidden">
      <Sidebar />
      <main className="min-w-0 flex-1 overflow-x-clip md:overflow-x-visible md:overflow-y-auto">
        <div className={clsx('mx-auto flex w-full max-w-[1600px] flex-col gap-4 px-5 pt-[max(22px,env(safe-area-inset-top))] md:gap-6 md:px-8 md:py-8 xl:px-12', flow ? 'pb-6' : 'pb-32 md:pb-8')}>
          <Suspense fallback={<Skeleton rows={4} />}>
            <Outlet />
          </Suspense>
        </div>
      </main>
      {!flow && <MobileTabBar />}
    </div>
  )
}
