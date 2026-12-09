import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Download, Lock, LogOut, Mail, MonitorSmartphone, Users, type LucideIcon } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { listEmailAccounts } from '../../api/accounts'
import { listPeople } from '../../api/people'
import { Avatar, Button, Card, IconBlob, PageHeader } from '../../components/ui'
import { plural } from '../../lib/format'
import { useInstallApp } from '../../lib/install'
import type { Tone } from '../../lib/tones'
import { useAuthStore } from '../../store/auth'

interface SettingsLink {
  to: string
  icon: LucideIcon
  tone: Tone
  title: string
  description: string
}

export default function Settings() {
  const navigate = useNavigate()
  const user = useAuthStore((state) => state.user)
  const accountsQuery = useQuery({ queryKey: ['accounts'], queryFn: listEmailAccounts })
  const peopleQuery = useQuery({ queryKey: ['people'], queryFn: listPeople })

  const signOut = () => {
    useAuthStore.getState().logout()
    navigate('/login', { replace: true })
  }

  const accounts = accountsQuery.data
  const reconnect = accounts?.filter((account) => account.needs_reconnect).length ?? 0
  const accountsText = accounts
    ? accounts.length === 0
      ? 'Connect Gmail to start sending'
      : [plural(accounts.length, 'Gmail account'), reconnect > 0 ? `${reconnect} ${reconnect === 1 ? 'needs' : 'need'} attention` : ''].filter(Boolean).join(' · ')
    : 'Gmail accounts campaigns send from'
  const activePeople = peopleQuery.data?.filter((person) => person.is_active).length
  const peopleText = activePeople !== undefined
    ? `${plural(activePeople, 'person', 'people')} can use Konex`
    : 'Who can sign in to Konex'

  const links: SettingsLink[] = [
    { to: '/settings/accounts', icon: Mail, tone: 'mint', title: 'Email accounts', description: accountsText },
    { to: '/settings/people', icon: Users, tone: 'peach', title: 'People', description: peopleText },
    { to: '/settings/password', icon: Lock, tone: 'butter', title: 'Change password', description: 'For signing in to Konex' },
  ]

  return (
    <>
      <PageHeader title="Settings" subtitle={<span className="hidden md:inline">Your account, email accounts and people</span>} />

      <Card className="flex items-center gap-3 md:gap-4">
        <Avatar name={user?.name || user?.email || '?'} size={54} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-base font-extrabold">{user?.name || 'Signed in'}</span>
          <span className="truncate text-[13px] text-muted-foreground">{user?.email}</span>
        </div>
        <Button variant="danger" size="sm" icon={LogOut} onClick={signOut}>Sign out</Button>
      </Card>

      <nav
        aria-label="Settings"
        className="flex flex-col rounded-[26px] bg-secondary px-4 py-0.5 shadow-clay md:grid md:grid-cols-2 md:gap-4 md:bg-transparent md:p-0 md:shadow-none lg:grid-cols-3"
      >
        {links.map((link, index) => (
          <Link
            key={link.to}
            to={link.to}
            className={clsx(
              'flex items-center gap-3.5 py-3.5 text-foreground transition focus-ring md:rounded-card md:bg-card md:p-5 md:shadow-clay md:hover:bg-secondary',
              index > 0 && 'border-t-2 border-muted md:border-t-0',
            )}
          >
            <IconBlob icon={link.icon} tone={link.tone} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[15px] font-extrabold">{link.title}</span>
              <span className="text-[13px] text-muted-foreground">{link.description}</span>
            </span>
            <ChevronRight size={18} strokeWidth={2.4} aria-hidden="true" className="shrink-0 text-muted-foreground" />
          </Link>
        ))}
      </nav>

      <InstallCard />

      <p className="mt-2 text-center text-[13px] text-muted-foreground">Konex · Keeper of Network Email Execution</p>
    </>
  )
}

function InstallCard() {
  const { canInstall, installed, showAppleSteps, install } = useInstallApp()
  if (installed || (!canInstall && !showAppleSteps)) return null

  const onInstall = async () => {
    if (await install()) toast.success('Konex installed')
  }

  return (
    <Card className="flex items-center gap-3.5 md:p-5">
      <IconBlob icon={MonitorSmartphone} tone="sky" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-extrabold">Install Konex</span>
        <span className="text-[13px] text-muted-foreground">
          {canInstall
            ? 'Open it from your home screen or dock, like any other app.'
            : 'In Safari, tap Share, then Add to Home Screen.'}
        </span>
      </div>
      {canInstall && (
        <Button size="sm" icon={Download} onClick={onInstall}>
          Install
        </Button>
      )}
    </Card>
  )
}
