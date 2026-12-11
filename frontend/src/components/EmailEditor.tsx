import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Eraser,
  FileText,
  Heading1,
  Heading2,
  Italic,
  Link2,
  List,
  ListOrdered,
  MousePointerClick,
  Pilcrow,
  Strikethrough,
  Underline,
  Undo2,
  type LucideIcon,
} from 'lucide-react'
import clsx from 'clsx'
import { Button, Segmented, Sheet, TextField } from './ui'
import CtaButtonModal from './CtaButtonModal'
import EmailEditorHelpBox from './EmailEditorHelpBox'
import { personalise } from '../api/templates'
import { useAuthStore } from '../store/auth'

interface EmailEditorProps {
  value: string
  onChange: (val: string) => void
  subject?: string
  placeholder?: string
}

type Tab = 'visual' | 'html' | 'preview'

interface Tool {
  label: string
  icon: LucideIcon
  run: () => void
}

const TABS: { value: Tab; label: string }[] = [
  { value: 'visual', label: 'Write' },
  { value: 'html', label: 'HTML' },
  { value: 'preview', label: 'Preview' },
]

const EMPTY_BODY = '<p><br></p>'

const SAMPLE_CONTACT = {
  name: 'Maya Fernandes',
  company: 'Northwind Retail',
  email: 'maya@northwind.example',
  phone: '+91 98200 41275',
}

const CONTENT_STYLES = [
  '[&_a]:text-primary [&_a]:underline',
  '[&_h1]:mb-2 [&_h1]:text-2xl [&_h1]:font-extrabold',
  '[&_h2]:mb-1.5 [&_h2]:text-xl [&_h2]:font-extrabold',
  '[&_p]:mb-3 [&_li]:mb-1',
  '[&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:mb-3 [&_ol]:list-decimal [&_ol]:pl-6',
].join(' ')

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch)
}

function normaliseUrl(url: string): string {
  return /^(https?:|mailto:|tel:)/i.test(url) ? url : `https://${url.replace(/^\/+/, '')}`
}

function previewDocument(html: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;padding:20px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1E2A3B;background:#FFFFFF;overflow-wrap:break-word}
p{margin:0 0 1em}ul,ol{margin:0 0 1em;padding-left:24px}li{margin-bottom:4px}a{color:#13796F}img{max-width:100%;height:auto}
</style></head><body>${html}</body></html>`
}

function ToolButton({ tool }: { tool: Tool }) {
  const Icon = tool.icon
  return (
    <button
      type="button"
      aria-label={tool.label}
      title={tool.label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={tool.run}
      className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[12px] bg-card text-foreground shadow-clay-sm transition hover:bg-secondary active:translate-y-px focus-ring"
    >
      <Icon size={17} strokeWidth={2.2} aria-hidden="true" />
    </button>
  )
}

function PreviewLine({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 gap-2">
      <dt className="w-[60px] shrink-0 font-bold text-muted-foreground">{term}</dt>
      <dd className="min-w-0 truncate font-semibold">{children}</dd>
    </div>
  )
}

function LinkSheet({
  selectedText, onClose, onInsert,
}: { selectedText: string; onClose: () => void; onInsert: (text: string, url: string) => void }) {
  const formId = useId()
  const [text, setText] = useState(selectedText)
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    event.stopPropagation()
    if (!url.trim() || /^https?:\/\/$/i.test(url.trim())) {
      setError('Enter the address to link to')
      return
    }
    onInsert(text.trim(), url.trim())
  }

  return createPortal(
    <Sheet
      open
      onClose={onClose}
      title="Add a link"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} className="flex-1">Add link</Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="flex flex-col gap-4">
        <TextField
          label="Text"
          optional
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Our pricing"
          hint="Leave empty to show the link itself."
          autoComplete="off"
        />
        <TextField
          label="Link"
          type="url"
          inputMode="url"
          value={url}
          onChange={(event) => {
            setUrl(event.target.value)
            setError('')
          }}
          placeholder="https://"
          error={error}
          autoCapitalize="none"
          spellCheck={false}
        />
      </form>
    </Sheet>,
    document.body,
  )
}

export default function EmailEditor({ value, onChange, subject = '', placeholder = 'Write your message…' }: EmailEditorProps) {
  const user = useAuthStore((state) => state.user)
  const [tab, setTab] = useState<Tab>('visual')
  const [dialog, setDialog] = useState<'cta' | 'link' | null>(null)
  const [linkText, setLinkText] = useState('')
  const editableRef = useRef<HTMLDivElement>(null)
  const htmlRef = useRef<HTMLTextAreaElement>(null)
  const savedRange = useRef<Range | null>(null)

  useEffect(() => {
    const remember = () => {
      const editor = editableRef.current
      const selection = window.getSelection()
      if (!editor || !selection?.rangeCount) return
      const range = selection.getRangeAt(0)
      if (editor.contains(range.commonAncestorContainer)) savedRange.current = range.cloneRange()
    }
    document.addEventListener('selectionchange', remember)
    return () => document.removeEventListener('selectionchange', remember)
  }, [])

  useEffect(() => {
    const editor = editableRef.current
    if (tab !== 'visual' || !editor) return
    document.execCommand('defaultParagraphSeparator', false, 'p')
    editor.innerHTML = value || EMPTY_BODY
  }, [tab])

  useEffect(() => {
    const editor = editableRef.current
    if (tab !== 'visual' || !editor || editor.innerHTML === value) return
    if (!value && document.activeElement === editor) return
    editor.innerHTML = value || EMPTY_BODY
  }, [value])

  const handleInput = () => {
    const editor = editableRef.current
    if (!editor) return
    const blank = !editor.textContent?.trim() && !editor.querySelector('img, a, hr')
    onChange(blank ? '' : editor.innerHTML)
  }

  const focusEditor = () => {
    const editor = editableRef.current
    const selection = window.getSelection()
    if (!editor || !selection) return
    const current = selection.rangeCount ? selection.getRangeAt(0) : null
    let range = current && editor.contains(current.commonAncestorContainer) ? current.cloneRange() : savedRange.current
    if (!range || !editor.contains(range.commonAncestorContainer)) {
      range = document.createRange()
      range.selectNodeContents(editor.lastElementChild ?? editor)
      range.collapse(false)
    }
    editor.focus()
    selection.removeAllRanges()
    selection.addRange(range)
  }

  const format = (command: string, arg?: string) => {
    focusEditor()
    document.execCommand(command, false, arg)
    handleInput()
  }

  const clearFormatting = () => {
    focusEditor()
    document.execCommand('removeFormat', false)
    document.execCommand('formatBlock', false, '<p>')
    handleInput()
  }

  const insertIntoHtml = (snippet: string) => {
    const area = htmlRef.current
    if (!area) return
    const start = area.selectionStart
    const end = area.selectionEnd
    onChange(area.value.slice(0, start) + snippet + area.value.slice(end))
    const caret = start + snippet.length
    requestAnimationFrame(() => {
      area.focus()
      area.setSelectionRange(caret, caret)
    })
  }

  const insert = (command: 'insertText' | 'insertHTML', content: string) => {
    if (tab === 'html') {
      insertIntoHtml(content)
      return
    }
    if (tab !== 'visual') return
    focusEditor()
    document.execCommand(command, false, content)
    handleInput()
  }

  const openLink = () => {
    const area = htmlRef.current
    if (tab === 'html' && area) setLinkText(area.value.slice(area.selectionStart, area.selectionEnd))
    else setLinkText(savedRange.current?.toString() ?? '')
    setDialog('link')
  }

  const insertLink = (text: string, rawUrl: string) => {
    const url = normaliseUrl(rawUrl)
    setDialog(null)
    if (tab === 'visual' && linkText && text === linkText.trim()) {
      format('createLink', url)
      return
    }
    insert('insertHTML', `<a href="${escapeHtml(url)}">${escapeHtml(text || url)}</a>`)
  }

  const insertCta = (label: string, rawUrl: string, background: string, color: string) => {
    const url = normaliseUrl(rawUrl)
    const button = `<a href="${escapeHtml(url)}" target="_blank" style="display:inline-block;background-color:${background};color:${color};padding:12px 22px;font-weight:bold;text-decoration:none;border-radius:10px">${escapeHtml(label)}</a>`
    setDialog(null)
    insert('insertHTML', tab === 'html' ? `\n<p>${button}</p>\n` : `<p>${button}</p><p><br></p>`)
  }

  const linkTools: Tool[] = [
    { label: 'Link', icon: Link2, run: openLink },
    { label: 'Add button', icon: MousePointerClick, run: () => setDialog('cta') },
  ]

  const visualTools: Tool[][] = [
    [
      { label: 'Bold', icon: Bold, run: () => format('bold') },
      { label: 'Italic', icon: Italic, run: () => format('italic') },
      linkTools[0],
      { label: 'Bulleted list', icon: List, run: () => format('insertUnorderedList') },
      { label: 'Numbered list', icon: ListOrdered, run: () => format('insertOrderedList') },
    ],
    [
      { label: 'Underline', icon: Underline, run: () => format('underline') },
      { label: 'Strikethrough', icon: Strikethrough, run: () => format('strikeThrough') },
      { label: 'Heading', icon: Heading1, run: () => format('formatBlock', '<h1>') },
      { label: 'Subheading', icon: Heading2, run: () => format('formatBlock', '<h2>') },
      { label: 'Paragraph', icon: Pilcrow, run: () => format('formatBlock', '<p>') },
    ],
    [
      { label: 'Align left', icon: AlignLeft, run: () => format('justifyLeft') },
      { label: 'Align center', icon: AlignCenter, run: () => format('justifyCenter') },
      { label: 'Align right', icon: AlignRight, run: () => format('justifyRight') },
    ],
    [
      linkTools[1],
      { label: 'Undo', icon: Undo2, run: () => format('undo') },
      { label: 'Clear formatting', icon: Eraser, run: clearFormatting },
    ],
  ]

  const toolGroups = tab === 'html' ? [linkTools] : visualTools

  const sample: Record<string, string> = {
    ...SAMPLE_CONTACT,
    sender_name: user?.name || user?.username || 'You',
    sender_email: user?.email || 'you@example.com',
  }
  const sampleHtml = Object.fromEntries(Object.entries(sample).map(([key, text]) => [key, escapeHtml(text)]))

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <Segmented options={TABS} value={tab} onChange={setTab} label="Message view" className="shrink-0" />

      {tab === 'preview' ? (
        <div className="flex min-h-[280px] flex-1 flex-col overflow-hidden rounded-tile bg-card shadow-clay-sm">
          <dl className="flex shrink-0 flex-col gap-1 border-b-2 border-muted px-4 py-3 text-[13px]">
            <PreviewLine term="Subject">
              {subject.trim() ? personalise(subject, sample) : <span className="text-muted-foreground">No subject yet</span>}
            </PreviewLine>
            <PreviewLine term="From">{sample.sender_name} &lt;{sample.sender_email}&gt;</PreviewLine>
            <PreviewLine term="To">{sample.name} &lt;{sample.email}&gt;</PreviewLine>
          </dl>
          {value ? (
            <iframe
              title="Email preview"
              sandbox=""
              srcDoc={previewDocument(personalise(value, sampleHtml))}
              className="min-h-0 w-full flex-1 border-0 bg-card"
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
              <FileText size={28} strokeWidth={2.2} className="text-muted-foreground" aria-hidden="true" />
              <p className="text-sm font-extrabold">Nothing to preview yet</p>
              <p className="text-[13px] text-muted-foreground">Write your message, then come back here.</p>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="flex min-h-0 flex-1 flex-col gap-2 rounded-tile bg-muted p-2.5 shadow-well focus-within:ring-2 focus-within:ring-primary">
            <div
              role="toolbar"
              aria-label="Formatting"
              className="-mx-1 flex shrink-0 items-center gap-1.5 overflow-x-auto px-1 pb-2 pt-1 [scrollbar-width:none] md:flex-wrap md:overflow-visible"
            >
              {toolGroups.map((group, index) => (
                <div key={index} className="flex shrink-0 items-center gap-1.5">
                  {index > 0 && <span aria-hidden="true" className="mx-0.5 h-6 w-0.5 shrink-0 rounded-full bg-border" />}
                  {group.map((tool) => (
                    <ToolButton key={tool.label} tool={tool} />
                  ))}
                </div>
              ))}
            </div>

            {tab === 'visual' ? (
              <div className="relative flex min-h-[160px] flex-1 flex-col">
                <div
                  ref={editableRef}
                  contentEditable
                  role="textbox"
                  aria-multiline="true"
                  aria-label="Message"
                  aria-placeholder={placeholder}
                  onInput={handleInput}
                  className={clsx(
                    'min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5 text-[15px] font-normal leading-relaxed text-foreground outline-none',
                    CONTENT_STYLES,
                  )}
                />
                {!value && (
                  <span aria-hidden="true" className="pointer-events-none absolute left-1.5 top-0 text-[15px] leading-relaxed text-muted-foreground">
                    {placeholder}
                  </span>
                )}
              </div>
            ) : (
              <textarea
                ref={htmlRef}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                aria-label="Message HTML"
                placeholder="<p>Hi {name},</p>"
                spellCheck={false}
                autoCapitalize="none"
                className="min-h-[160px] w-full flex-1 resize-none bg-transparent px-1.5 py-1 font-mono text-[13px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground"
              />
            )}
          </div>

          <EmailEditorHelpBox onInsert={(tag) => insert('insertText', tag)} />
        </>
      )}

      {dialog === 'cta' && <CtaButtonModal show onClose={() => setDialog(null)} onInsert={insertCta} />}
      {dialog === 'link' && <LinkSheet selectedText={linkText.trim()} onClose={() => setDialog(null)} onInsert={insertLink} />}
    </div>
  )
}
