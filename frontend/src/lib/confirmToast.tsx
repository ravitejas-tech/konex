import toast from 'react-hot-toast'

interface ConfirmToastOptions {
  message: string
  confirmText?: string
  cancelText?: string
  variant?: 'danger' | 'warning' | 'info'
  onConfirm: () => void
}

/**
 * Replace native window.confirm() dialogs with modern hot toast confirmation notifications.
 */
export function confirmToast({
  message,
  confirmText = 'Delete',
  cancelText = 'Cancel',
  variant = 'danger',
  onConfirm,
}: ConfirmToastOptions) {
  toast(
    (t) => (
      <div className="flex flex-col gap-2 min-w-[240px] max-w-xs text-xs font-medium">
        <p className="text-[#F5F5F4] leading-relaxed font-semibold">{message}</p>
        <div className="flex items-center justify-end gap-2 pt-1 border-t border-[#44403C]/60">
          <button
            onClick={() => toast.dismiss(t.id)}
            className="px-2.5 py-1 bg-[#1C1917] hover:bg-stone-800 text-stone-300 rounded-md border border-[#44403C] transition-colors"
          >
            {cancelText}
          </button>
          <button
            onClick={() => {
              toast.dismiss(t.id)
              onConfirm()
            }}
            className={`px-2.5 py-1 text-white font-semibold rounded-md transition-colors shadow-sm ${
              variant === 'danger'
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-amber-600 hover:bg-amber-700'
            }`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    ),
    {
      duration: 8000,
      style: {
        background: '#292524',
        color: '#F5F5F4',
        border: '1px solid #44403C',
        borderRadius: '10px',
        padding: '12px 14px',
        boxShadow: '0 10px 25px -5px rgba(0,0,0,0.5)',
      },
    }
  )
}
