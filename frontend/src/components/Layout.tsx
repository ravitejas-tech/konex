import { Outlet } from 'react-router-dom'
import Sidebar from './Sidebar'
import NotificationBell from './NotificationBell'
import TaskNotificationListener from './TaskNotificationListener'

export default function Layout() {
  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <Sidebar />
      <main className="flex-1 overflow-y-auto relative flex flex-col">
        {/* Top bar for global actions like notifications */}
        <div className="w-full flex justify-end p-4 md:px-8 pb-0">
          <NotificationBell />
        </div>
        <TaskNotificationListener />
        <div className="px-6 md:px-8 pb-8 pt-4 flex-1">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
