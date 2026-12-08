import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Users, Send, CheckCircle, Clock } from 'lucide-react'
import { getDashboardStats, getRecentEmailBlasts, type DashboardEmailBlast, type DashboardStats } from '../api/dashboard'


export default function Dashboard() {
  const { data: stats, isError: statsError } = useQuery<DashboardStats>({
    queryKey: ['lead-stats'],
    queryFn: getDashboardStats,
  })

  const { data: blasts, isError: blastsError } = useQuery<DashboardEmailBlast[]>({
    queryKey: ['email-blasts'],
    queryFn: getRecentEmailBlasts,
  })

  const recentBlasts = blasts?.slice(0, 5) ?? []
  const totalSent = blasts?.reduce((acc, b) => acc + b.total_sent, 0) ?? 0

  const statCards = [
    { label: 'Total Leads', value: stats?.total ?? 0, icon: Users, color: 'chip-accent text-accent-strong' },
    { label: 'Emails Sent', value: totalSent, icon: Send, color: 'chip-primary text-primary-strong' },
    { label: 'Contacted', value: stats?.by_status?.contacted ?? 0, icon: Clock, color: 'chip-secondary text-secondary-strong' },
    { label: 'Converted', value: stats?.by_status?.converted ?? 0, icon: CheckCircle, color: 'chip-primary text-primary-strong' },
  ]

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-[2rem] font-extrabold tracking-tight leading-tight">Dashboard</h1>
        <p className="text-muted-foreground text-sm mt-1">Overview of your leads and campaigns</p>
      </div>

      {(statsError || blastsError) && (
        <div role="alert" className="mb-6 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          Unable to load {statsError && blastsError ? 'dashboard data' : statsError ? 'lead statistics' : 'email blasts'} from PocketBase. Check your access and connection, then retry.
        </div>
      )}

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mb-6">
        {statCards.map(({ label, value, icon: Icon, color }) => (
          <div key={label} className="surface p-5">
            <div className={`w-8 h-8 rounded-md flex items-center justify-center mb-3 ${color}`}>
              <Icon size={15} strokeWidth={2.1} />
            </div>
            <div className="text-[2rem] font-extrabold leading-none tracking-tight">{value.toLocaleString()}</div>
            <div className="text-[0.95rem] text-muted-foreground mt-1">{label}</div>
          </div>
        ))}
      </div>

      {/* Recent email blasts */}
      <div className="surface overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border">
          <h2 className="font-semibold text-sm">Recent Email Blasts</h2>
          <Link to="/email-blasts" className="link-primary text-xs transition-colors">View all</Link>
        </div>
        {recentBlasts.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-muted-foreground">No email blasts yet</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground border-b border-border">
                <th className="px-5 py-3 font-semibold">Name</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold">Sent</th>
                <th className="px-5 py-3 font-semibold">Failed</th>
              </tr>
            </thead>
            <tbody>
              {recentBlasts.map((b) => (
                <tr key={b.id} className="border-b last:border-0 border-border table-row-hover">
                  <td className="px-5 py-3">
                    <Link to={`/email-blasts/${b.id}`} className="font-medium hover:text-primary">{b.name}</Link>
                  </td>
                  <td className="px-5 py-3">
                    <StatusBadge status={b.status} />
                  </td>
                  <td className="px-5 py-3 text-primary">{b.total_sent}</td>
                  <td className="px-5 py-3 text-destructive">{b.total_failed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    draft: 'chip-muted',
    sending: 'chip-primary',
    completed: 'chip-accent',
    failed: 'chip-destructive',
  }
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${styles[status] ?? styles.draft}`}>
      {status}
    </span>
  )
}
