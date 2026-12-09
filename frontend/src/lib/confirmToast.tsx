import toast from 'react-hot-toast'

interface ConfirmToastOptions {
  message: string
  confirmText?: string
  cancelText?: string
  variant?: 'danger' | 'warning' | 'info'
  onConfirm: () => void
}

export function confirmToast({
  message,
  confirmText = 'Delete',
  cancelText = 'Cancel',
  variant = 'danger',
  onConfirm,
}: ConfirmToastOptions) {
  toast(
    (t) => (
      <div className="flex min-w-[240px] max-w-xs flex-col gap-3">
        <p className="text-sm font-bold leading-relaxed text-foreground">{message}</p>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => toast.dismiss(t.id)}
            className="h-10 rounded-[14px] bg-card px-3.5 text-[13px] font-extrabold text-foreground shadow-clay-sm transition hover:bg-secondary focus-ring"
          >
            {cancelText}
          </button>
          <button
            type="button"
            onClick={() => {
              toast.dismiss(t.id)
              onConfirm()
            }}
            className={
              variant === 'danger'
                ? 'h-10 rounded-[14px] bg-tone-rose px-3.5 text-[13px] font-extrabold text-tone-rose-ink shadow-tile transition hover:brightness-105 focus-ring'
                : 'h-10 rounded-[14px] bg-primary px-3.5 text-[13px] font-extrabold text-primary-foreground shadow-btn transition hover:brightness-105 focus-ring'
            }
          >
            {confirmText}
          </button>
        </div>
      </div>
    ),
    { duration: 10000 },
  )
}
