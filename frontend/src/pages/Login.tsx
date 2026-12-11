import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowRight } from 'lucide-react'
import { authenticateUser } from '../api/auth'
import { EMAIL_PATTERN } from '../api/contacts'
import { Button, PasswordField, TextField } from '../components/ui'
import { apiMessage } from '../lib/apiMessage'
import { useAuthStore } from '../store/auth'

type FromState = { from?: string | { pathname?: string; search?: string; hash?: string } } | null

function redirectTarget(state: unknown): string {
  const from = (state as FromState)?.from
  const path = typeof from === 'string' ? from : from?.pathname ? `${from.pathname}${from.search ?? ''}${from.hash ?? ''}` : ''
  return path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/login') ? path : '/overview'
}

export default function Login() {
  const location = useLocation()
  const navigate = useNavigate()
  const signedIn = useAuthStore((state) => state.isAuthenticated())
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({})
  const [failure, setFailure] = useState('')
  const [saving, setSaving] = useState(false)
  const target = redirectTarget(location.state)

  if (signedIn) return <Navigate to={target} replace />

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const next: typeof errors = {}
    if (!email.trim()) next.email = 'Enter your email'
    else if (!EMAIL_PATTERN.test(email.trim())) next.email = "That doesn't look like an email"
    if (!password) next.password = 'Enter your password'
    setErrors(next)
    setFailure('')
    if (next.email || next.password) return

    setSaving(true)
    try {
      const { token, user } = await authenticateUser(email, password)
      useAuthStore.getState().setAuth(token, user)
      navigate(target, { replace: true })
    } catch (error) {
      setFailure(apiMessage(error, "Couldn't sign in. Try again."))
      setSaving(false)
    }
  }

  return (
    <div className="bg-background px-6">
      <div className="mx-auto flex min-h-screen w-full max-w-sm flex-col pb-8 md:justify-center md:py-10">
        <div aria-hidden="true" className="relative h-[300px] shrink-0 md:h-[260px]">
          <span className="absolute left-[30px] top-[70px] h-16 w-16 rounded-full bg-accent shadow-blob md:top-10" />
          <span className="absolute right-[26px] top-[52px] h-10 w-[92px] rounded-full bg-tone-mint shadow-blob md:top-6" />
          <span className="absolute right-[54px] top-[190px] h-[38px] w-[38px] rotate-[18deg] rounded-[12px] bg-tone-butter-strong shadow-blob md:top-[170px]" />
          <span className="absolute left-[50px] top-[210px] h-6 w-[46px] rounded-full bg-tone-sky shadow-blob md:top-[190px]" />
          <img
            src="/konex-logo.png"
            alt=""
            width={132}
            height={132}
            className="absolute left-1/2 top-[104px] h-[132px] w-[132px] -translate-x-1/2 drop-shadow-[0_16px_24px_rgba(30,42,59,0.28)] md:top-[70px]"
          />
        </div>

        <div className="mb-[26px] flex flex-col gap-2 text-center">
          <h1 className="font-display text-[32px] font-semibold leading-tight">Konex</h1>
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            Keeper of Network Email Execution. Sign in with your work email.
          </p>
        </div>

        <form
          noValidate
          onSubmit={handleSubmit}
          className="flex flex-col gap-4 rounded-[32px] bg-secondary px-5 py-6 shadow-clay"
        >
          <TextField
            label="Email"
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="you@company.com"
            autoFocus
            value={email}
            error={errors.email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <PasswordField
            label="Password"
            autoComplete="current-password"
            value={password}
            error={errors.password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {failure && (
            <p role="alert" className="flex items-start gap-2 rounded-control bg-tone-rose px-3.5 py-3 text-sm font-bold text-tone-rose-ink shadow-tile">
              <AlertCircle size={18} strokeWidth={2.2} aria-hidden="true" className="mt-px shrink-0" />
              {failure}
            </p>
          )}
          <Button type="submit" size="lg" block iconRight={saving ? undefined : ArrowRight} disabled={saving} className="mt-1.5">
            {saving ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>

        <p className="mt-auto pt-8 text-center text-sm leading-relaxed text-muted-foreground md:mt-8 md:pt-0">
          No account yet? Ask someone on your team to add you.
          <span className="mt-2 flex justify-center gap-4">
            <Link to="/privacy" className="font-bold hover:text-foreground">Privacy</Link>
            <Link to="/terms" className="font-bold hover:text-foreground">Terms</Link>
          </span>
        </p>
      </div>
    </div>
  )
}
