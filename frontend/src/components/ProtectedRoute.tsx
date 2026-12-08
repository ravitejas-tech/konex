import { Navigate, Outlet } from 'react-router-dom'
import { useAuthStore } from '../store/auth'

interface Props {
  requiredModule?: string
  requiredRole?: string
}

export default function ProtectedRoute({ requiredModule, requiredRole }: Props) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated())
  const user = useAuthStore((s) => s.user)

  if (!isAuthenticated) return <Navigate to="/login" replace />
  if (requiredModule && !user?.modules?.includes(requiredModule)) {
    return <Navigate to="/dashboard" replace />
  }
  if (requiredRole && user?.role !== requiredRole) {
    return <Navigate to="/dashboard" replace />
  }
  return <Outlet />
}
