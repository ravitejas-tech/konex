import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { AlertCircle } from 'lucide-react'
import { changePassword } from '../../api/auth'
import { ActionBar, Button, Card, PageHeader, PasswordField } from '../../components/ui'
import { apiMessage } from '../../lib/apiMessage'

type Field = 'current' | 'next' | 'confirm'

export default function ChangePassword() {
  const navigate = useNavigate()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  const [failure, setFailure] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const found: Partial<Record<Field, string>> = {}
    if (!current) found.current = 'Enter your current password'
    if (next.length < 8) found.next = 'Use at least 8 characters'
    else if (next.length > 71) found.next = 'Use 71 characters or fewer'
    else if (next === current) found.next = 'Pick a password different from your current one'
    if (!found.next && confirm !== next) found.confirm = "The passwords don't match"
    setErrors(found)
    setFailure('')
    if (Object.keys(found).length) return

    setSaving(true)
    try {
      await changePassword(current, next)
      toast.success('Password changed')
      navigate('/settings')
    } catch (error) {
      setFailure(apiMessage(error, "Couldn't change your password. Try again."))
      setSaving(false)
    }
  }

  return (
    <form noValidate onSubmit={submit} className="mx-auto flex w-full max-w-5xl flex-col gap-4 md:gap-6">
      <PageHeader title="Change password" subtitle="For signing in to Konex" back="/settings" />

      <Card className="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-x-6">
        <PasswordField
          label="Current password"
          autoComplete="current-password"
          value={current}
          error={errors.current}
          onChange={(event) => setCurrent(event.target.value)}
        />
        <PasswordField
          label="New password"
          autoComplete="new-password"
          hint="At least 8 characters"
          value={next}
          error={errors.next}
          onChange={(event) => setNext(event.target.value)}
        />
        <PasswordField
          label="Confirm new password"
          autoComplete="new-password"
          value={confirm}
          error={errors.confirm}
          onChange={(event) => setConfirm(event.target.value)}
        />
        {failure && (
          <p role="alert" className="flex items-start gap-2 md:col-span-3 rounded-control bg-tone-rose px-3.5 py-3 text-sm font-bold text-tone-rose-ink shadow-tile">
            <AlertCircle size={18} strokeWidth={2.2} aria-hidden="true" className="mt-px shrink-0" />
            {failure}
          </p>
        )}
      </Card>

      <ActionBar>
        <Button type="submit" size="lg" disabled={saving} className="flex-1 md:flex-none">
          {saving ? 'Saving…' : 'Save password'}
        </Button>
      </ActionBar>
    </form>
  )
}
