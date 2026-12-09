import { MERGE_FIELDS } from '../api/templates'

interface EmailEditorHelpBoxProps {
  onInsert: (tag: string) => void
}

const FIELDS = [...MERGE_FIELDS, 'sender_email']

export default function EmailEditorHelpBox({ onInsert }: EmailEditorHelpBoxProps) {
  return (
    <div
      role="group"
      aria-label="Insert a merge field"
      className="-mx-1 flex shrink-0 items-center gap-2 overflow-x-auto px-1 pb-2 pt-0.5 [scrollbar-width:none] md:flex-wrap md:overflow-visible"
    >
      <span className="shrink-0 text-xs font-bold text-muted-foreground">Insert</span>
      {FIELDS.map((field) => (
        <button
          key={field}
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onInsert(`{${field}}`)}
          className="h-9 shrink-0 rounded-full bg-card px-3 text-xs font-extrabold text-primary shadow-clay-sm transition hover:bg-secondary active:translate-y-px focus-ring"
        >
          {`{${field}}`}
        </button>
      ))}
    </div>
  )
}
