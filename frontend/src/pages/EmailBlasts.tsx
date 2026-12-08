import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { ListChecks, Plus } from 'lucide-react'
import { listRecords } from '../api/records'
import type { EmailBlast } from '../types'

const statusColors: Record<string, string> = {
  draft: 'bg-muted text-muted-foreground',
  sending: 'chip-primary',
  completed: 'chip-accent',
  failed: 'chip-destructive',
}

type PocketBaseEmailBlast = Omit<EmailBlast, 'id'> & { id: string }

export default function EmailBlasts() {
  const navigate = useNavigate()
  const { data: blasts, isLoading, isError } = useQuery<PocketBaseEmailBlast[]>({
    queryKey: ['email-blasts'],
    queryFn: () => listRecords<PocketBaseEmailBlast>('email_blasts', { sort: '-created' }),
  })

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Email Blasts</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{blasts?.length ?? 0} total</p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/email-blasts/lists"
            className="button-secondary flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors"
          >
            <ListChecks size={15} />
            Lists
          </Link>
          <Link
            to="/email-blasts/new"
            className="button-primary flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors"
          >
            <Plus size={15} />
            New blast
          </Link>
        </div>
      </div>

      <div className="surface overflow-hidden">
        {isLoading ? (
          <div className="py-16 text-center text-sm text-muted-foreground">Loading…</div>
        ) : isError ? (
          <div role="alert" className="py-16 text-center text-sm text-destructive">
            Unable to load email blasts from PocketBase.
          </div>
        ) : !blasts?.length ? (
          <div className="py-16 text-center text-sm text-muted-foreground">
            No email blasts yet.{' '}
            <Link to="/email-blasts/new" className="text-primary hover:underline">Create one</Link>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                <th className="px-6 py-3 font-medium">Name</th>
                <th className="px-6 py-3 font-medium">Subject</th>
                <th className="px-6 py-3 font-medium">Status</th>
                <th className="px-6 py-3 font-medium">Recipients</th>
                <th className="px-6 py-3 font-medium">Sent</th>
                <th className="px-6 py-3 font-medium">Created</th>
              </tr>
            </thead>
            <tbody>
              {blasts.map((b) => (
                <tr 
                  key={b.id} 
                  onClick={() => navigate(`/email-blasts/${b.id}`)}
                  className="border-b last:border-0 border-border table-row-hover cursor-pointer"
                >
                  <td className="px-6 py-3">
                    <Link to={`/email-blasts/${b.id}`} className="font-medium hover:text-primary" onClick={(e) => e.stopPropagation()}>
                      {b.name}
                    </Link>
                  </td>
                  <td className="px-6 py-3 text-muted-foreground max-w-xs truncate">{b.subject}</td>
                  <td className="px-6 py-3">
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${statusColors[b.status]}`}>
                      {b.status}
                    </span>
                  </td>
                  <td className="px-6 py-3 text-muted-foreground">{b.total_recipients}</td>
                  <td className="px-6 py-3 text-primary">{b.total_sent}</td>
                  <td className="px-6 py-3 text-muted-foreground">
                    {new Date(b.created).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
