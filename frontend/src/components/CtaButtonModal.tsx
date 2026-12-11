import { useId, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Button, Sheet, TextField } from './ui'

interface CtaButtonModalProps {
  show: boolean
  onClose: () => void
  onInsert: (ctaLabel: string, ctaUrl: string, ctaBg: string, ctaText: string) => void
  initialBg?: string
}

const HEX = /^#[0-9a-f]{6}$/i

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-bold">{label}</label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="color"
          value={HEX.test(value) ? value : '#000000'}
          onChange={(event) => onChange(event.target.value)}
          className="h-[52px] w-14 shrink-0 cursor-pointer rounded-control border-0 bg-muted p-1.5 shadow-well focus-ring"
        />
        <input
          aria-label={`${label} code`}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          spellCheck={false}
          className="field h-[52px] min-w-0 font-mono text-[13px]"
        />
      </div>
    </div>
  )
}

export default function CtaButtonModal({ show, onClose, onInsert, initialBg = '#13796F' }: CtaButtonModalProps) {
  const formId = useId()
  const [label, setLabel] = useState('')
  const [url, setUrl] = useState('')
  const [bg, setBg] = useState(initialBg)
  const [text, setText] = useState('#FFFFFF')
  const [errors, setErrors] = useState<{ label?: string; url?: string; colors?: string }>({})

  if (!show) return null

  const submit = (event: FormEvent) => {
    event.preventDefault()
    event.stopPropagation()
    const next: typeof errors = {}
    if (!label.trim()) next.label = 'Enter the button text'
    if (!url.trim() || /^https?:\/\/$/i.test(url.trim())) next.url = 'Enter the link the button opens'
    if (!HEX.test(bg) || !HEX.test(text)) next.colors = 'Colors need a code like #13796F'
    setErrors(next)
    if (next.label || next.url || next.colors) return
    onInsert(label.trim(), url.trim(), bg, text)
  }

  return createPortal(
    <Sheet
      open={show}
      onClose={onClose}
      title="Add a button"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} className="flex-1">Add button</Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="flex flex-col gap-4">
        <TextField
          label="Button text"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="Book a call"
          error={errors.label}
          autoComplete="off"
        />
        <TextField
          label="Link"
          type="url"
          inputMode="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://cal.com/you"
          error={errors.url}
          autoCapitalize="none"
          spellCheck={false}
        />
        <div className="grid grid-cols-2 gap-3">
          <ColorField label="Button color" value={bg} onChange={setBg} />
          <ColorField label="Text color" value={text} onChange={setText} />
        </div>
        {errors.colors && <span className="text-[13px] font-bold text-destructive">{errors.colors}</span>}
        <div className="flex flex-col items-start gap-2 rounded-tile bg-card p-4 shadow-clay-sm">
          <span className="text-xs font-bold text-muted-foreground">Preview</span>
          <span
            className="inline-flex max-w-full rounded-[10px] px-5 py-3 text-sm font-extrabold"
            style={{ backgroundColor: HEX.test(bg) ? bg : undefined, color: HEX.test(text) ? text : undefined }}
          >
            <span className="truncate">{label.trim() || 'Book a call'}</span>
          </span>
        </div>
      </form>
    </Sheet>,
    document.body,
  )
}
