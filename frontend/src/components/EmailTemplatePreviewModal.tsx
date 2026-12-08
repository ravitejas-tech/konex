import { X, FileText } from 'lucide-react'
import type { EmailTemplate } from '../types'
import { useAuthStore } from '../store/auth'

interface EmailTemplatePreviewModalProps {
  template: EmailTemplate | null
  onClose: () => void
}

const previewHtml = (html: string, sender: { name: string; email: string }) => {
  if (!html) return ''
  return html
    .replace(/\{\s*name\s*\}/gi, 'John Doe')
    .replace(/\{\s*email\s*\}/gi, 'john.doe@example.com')
    .replace(/\{\s*company\s*\}/gi, 'Acme Industries')
    .replace(/\{\s*title\s*\}/gi, 'VP of Growth')
    .replace(/\{\s*city\s*\}/gi, 'San Francisco')
    .replace(/\{\s*state\s*\}/gi, 'California')
    .replace(/\{\s*country\s*\}/gi, 'United States')
    .replace(/\{\s*industry\s*\}/gi, 'Software & Tech')
    .replace(/\{\s*website\s*\}/gi, 'www.acme-corp.com')
    .replace(/\{\s*category\s*\}/gi, 'B2B Enterprise')
    .replace(/\{\s*sender_name\s*\}/gi, sender.name)
    .replace(/\{\s*sender_email\s*\}/gi, sender.email)
}

export default function EmailTemplatePreviewModal({
  template,
  onClose,
}: EmailTemplatePreviewModalProps) {
  const user = useAuthStore((state) => state.user)
  const sender = { name: user?.name || user?.username || '', email: user?.email || '' }
  if (!template) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop">
      <div className="bg-card w-full max-w-2xl rounded-xl border border-border shadow-2xl flex flex-col max-h-[85vh] overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between bg-muted/30">
          <div>
            <h3 className="font-bold text-sm text-foreground flex items-center gap-2">
              <FileText size={16} className="text-primary" />
              {template.name}
            </h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Category: {template.category || 'Uncategorized'} · Created by: {template.created_by}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground p-1 hover:bg-muted rounded"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 border-b border-border bg-muted/20 text-xs">
          <div className="font-semibold">
            Subject Line:{' '}
            <span className="font-normal text-muted-foreground">
              {previewHtml(template.subject, sender)}
            </span>
          </div>
        </div>

        <div className="flex-1 min-h-[350px] bg-white">
          <iframe
            srcDoc={`
              <html>
                <head>
                  <style>
                    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #4A3B33; line-height: 1.5; padding: 20px; margin: 0; }
                    p { margin-top: 0; margin-bottom: 1em; }
                    strong { color: #B45309; }
                  </style>
                </head>
                <body>
                  ${previewHtml(template.body_html, sender)}
                </body>
              </html>
            `}
            className="w-full h-full border-none"
            sandbox="allow-same-origin allow-scripts"
            title="Email template detail preview"
          />
        </div>

        <div className="px-5 py-3.5 bg-muted/30 border-t border-border flex justify-end gap-2 shrink-0">
          <button
            onClick={onClose}
            className="button-primary px-4 py-1.5 rounded-lg text-xs font-semibold"
          >
            Close Preview
          </button>
        </div>
      </div>
    </div>
  )
}
