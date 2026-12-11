import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { FileText, LoaderCircle, Paperclip, X } from 'lucide-react'
import { Button, IconButton } from './ui'
import {
  attachmentsSize,
  blockedByGmail,
  formatBytes,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
  uploadAttachment,
} from '../api/attachments'
import { TONES, type Tone } from '../lib/tones'
import type { Attachment } from '../types'

interface Pending {
  key: string
  name: string
  size: number
}

interface AttachmentsFieldProps {
  value: Attachment[]
  onChange: (next: Attachment[]) => void
  onUploadingChange?: (uploading: boolean) => void
  tone?: Tone
  disabled?: boolean
}

function FileRow({ name, size, tone, uploading, onRemove, disabled }: {
  name: string
  size: number
  tone: Tone
  uploading?: boolean
  onRemove?: () => void
  disabled?: boolean
}) {
  const colours = TONES[tone]
  return (
    <li className="flex items-center gap-3 rounded-tile bg-card py-2 pl-2.5 pr-2 shadow-clay-sm">
      <span
        aria-hidden="true"
        className={clsx('flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] shadow-tile', colours.tile, colours.ink)}
      >
        {uploading ? <LoaderCircle size={18} strokeWidth={2.2} className="animate-spin" /> : <FileText size={18} strokeWidth={2.2} />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-bold" title={name}>{name}</span>
        <span className="text-[12px] font-semibold text-muted-foreground">{uploading ? 'Uploading…' : formatBytes(size)}</span>
      </span>
      {onRemove && <IconButton icon={X} label={`Remove ${name}`} onClick={onRemove} disabled={disabled} />}
    </li>
  )
}

export default function AttachmentsField({ value, onChange, onUploadingChange, tone = 'muted', disabled }: AttachmentsFieldProps) {
  const labelId = useId()
  const input = useRef<HTMLInputElement>(null)
  const latest = useRef(value)
  latest.current = value
  const [pending, setPending] = useState<Pending[]>([])

  useEffect(() => {
    onUploadingChange?.(pending.length > 0)
  }, [pending.length, onUploadingChange])

  const total = attachmentsSize(value) + attachmentsSize(pending)
  const full = value.length + pending.length >= MAX_ATTACHMENTS

  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    let count = value.length + pending.length
    let size = total
    const accepted: { file: File; key: string }[] = []
    for (const file of files) {
      if (blockedByGmail(file.name)) {
        toast.error(`Gmail doesn't allow files like "${file.name}".`)
      } else if (file.size === 0) {
        toast.error(`"${file.name}" is empty.`)
      } else if (count >= MAX_ATTACHMENTS) {
        toast.error(`You can attach up to ${MAX_ATTACHMENTS} files.`)
        break
      } else if (size + file.size > MAX_ATTACHMENT_BYTES) {
        toast.error(`"${file.name}" would take the files past ${formatBytes(MAX_ATTACHMENT_BYTES)}.`)
      } else {
        count++
        size += file.size
        accepted.push({ file, key: crypto.randomUUID() })
      }
    }
    if (accepted.length === 0) return

    setPending((current) => [...current, ...accepted.map(({ file, key }) => ({ key, name: file.name, size: file.size }))])
    const results = await Promise.allSettled(accepted.map(({ file }) => uploadAttachment(file)))
    const keys = new Set(accepted.map(({ key }) => key))
    setPending((current) => current.filter((item) => !keys.has(item.key)))

    const uploaded = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
    if (uploaded.length) onChange([...latest.current, ...uploaded])
    for (const result of results) {
      if (result.status === 'rejected') {
        toast.error(result.reason instanceof Error ? result.reason.message : "Couldn't upload a file.")
      }
    }
  }

  const remove = (path: string) => onChange(value.filter((file) => file.path !== path))

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <span id={labelId} className="text-sm font-bold">
          Attachments
          <span className="ml-1.5 font-semibold text-muted-foreground">optional</span>
        </span>
        <Button
          variant="secondary"
          size="sm"
          icon={Paperclip}
          onClick={() => input.current?.click()}
          disabled={disabled || full}
        >
          Attach files
        </Button>
        <input ref={input} type="file" multiple className="hidden" onChange={pick} tabIndex={-1} aria-hidden="true" />
      </div>
      {(value.length > 0 || pending.length > 0) && (
        <ul aria-labelledby={labelId} className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {value.map((file) => (
            <FileRow
              key={file.path}
              name={file.name}
              size={file.size}
              tone={tone}
              onRemove={() => remove(file.path)}
              disabled={disabled}
            />
          ))}
          {pending.map((item) => (
            <FileRow key={item.key} name={item.name} size={item.size} tone={tone} uploading />
          ))}
        </ul>
      )}
      <span className="text-[13px] text-muted-foreground">
        Every contact gets the same files. Up to {MAX_ATTACHMENTS} files, {formatBytes(MAX_ATTACHMENT_BYTES)} in total
        {value.length > 0 ? ` (${formatBytes(attachmentsSize(value))} used)` : ''}.
      </span>
    </div>
  )
}
