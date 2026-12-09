import { useRef, useState, type DragEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { Download, FileText, FileUp, TriangleAlert } from 'lucide-react'
import { ActionBar, Button, Card, IconBlob, PageHeader, Pagination, Skeleton, StatTile } from '../../components/ui'
import { planCsvImport, runCsvImport, type CsvImportPlan, type CsvImportResult } from '../../api/contacts'
import { apiMessage } from '../../lib/apiMessage'
import { plural } from '../../lib/format'

const SKIPPED_PAGE_SIZE = 5
const HEADER_LINE = 'name,email,phone,company'
const SAMPLE_CSV = [
  HEADER_LINE,
  'Maya Fernandes,maya@northwind.example,+91 98200 41275,Northwind Retail',
  'Rohan Kapoor,rohan@bluebird.example,,Bluebird Foods',
  'Priya Shah,priya@harbor.example,,',
].join('\n')

function downloadSample() {
  const link = document.createElement('a')
  link.href = `data:text/csv;charset=utf-8,${encodeURIComponent(`${SAMPLE_CSV}\n`)}`
  link.download = 'contacts-sample.csv'
  document.body.append(link)
  link.click()
  link.remove()
}

function importSummary({ created, updated, failed }: CsvImportResult): string {
  const done = [created && `imported ${created}`, updated && `updated ${updated}`].filter(Boolean).join(', ')
  const text = done.charAt(0).toUpperCase() + done.slice(1)
  return failed ? `${text}. ${plural(failed, 'row')} couldn't be saved.` : text
}

function FormatHelp() {
  return (
    <Card variant="row" className="flex flex-col gap-2.5 p-4">
      <span className="text-[13px] font-bold text-muted-foreground">The first line of the file names the columns:</span>
      <code className="overflow-x-auto whitespace-nowrap rounded-[12px] bg-muted px-3 py-2.5 font-mono text-[13px] font-semibold shadow-well">
        {HEADER_LINE}
      </code>
      <span className="text-[13px] text-muted-foreground">
        Name and email are required. Contacts whose email you already have are updated, not added twice.
      </span>
      <Button variant="ghost" size="sm" icon={Download} onClick={downloadSample} className="self-start">
        Download sample CSV
      </Button>
    </Card>
  )
}

function Problem({ title, children }: { title: string; children: string }) {
  return (
    <Card variant="tone" tone="rose" className="flex gap-3" role="alert">
      <TriangleAlert size={20} strokeWidth={2.2} className="mt-0.5 shrink-0 text-tone-rose-ink" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-1 text-tone-rose-ink">
        <h2 className="text-[15px] font-extrabold">{title}</h2>
        <p className="text-sm leading-relaxed">{children}</p>
      </div>
    </Card>
  )
}

function PlanSummary({
  plan, onChange, disabled,
}: { plan: CsvImportPlan; onChange: () => void; disabled: boolean }) {
  const [skippedPage, setSkippedPage] = useState(1)
  const ready = plan.missingColumns.length === 0
  const skipped = plan.skipped.slice((skippedPage - 1) * SKIPPED_PAGE_SIZE, skippedPage * SKIPPED_PAGE_SIZE)

  return (
    <>
      <Card variant="soft" className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <IconBlob icon={FileText} tone="peach" size="lg" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-[15px] font-extrabold">{plan.fileName}</span>
            <span className="text-[13px] text-muted-foreground">{plural(plan.rowsChecked, 'row')} checked</span>
          </div>
          <Button variant="secondary" size="sm" onClick={onChange} disabled={disabled}>Change</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-muted-foreground">Columns found</span>
          {plan.columns.length ? (
            plan.columns.map((column) => (
              <span key={column} className="rounded-full bg-card px-3 py-1.5 text-xs font-extrabold shadow-clay-sm">{column}</span>
            ))
          ) : (
            <span className="text-xs font-extrabold">None we recognise</span>
          )}
        </div>
      </Card>

      {!ready && (
        <>
          <Problem title="This file needs name and email columns">
            {`Missing: ${plan.missingColumns.join(' and ')}. Add a header line like the one below, save the file and choose it again.`}
          </Problem>
          <FormatHelp />
        </>
      )}

      {ready && (
        <>
          <div className="grid grid-cols-3 gap-2.5">
            <StatTile tone="mint" value={plan.creates.length} label="New contacts" />
            <StatTile tone="sky" value={plan.updates.length} label="Updated" />
            <StatTile tone="rose" value={plan.skipped.length} label="Skipped" />
          </div>

          {plan.creates.length + plan.updates.length === 0 && (
            <Problem title="Nothing to import">
              Every row in this file was skipped. Fix the rows below, or choose another file.
            </Problem>
          )}

          {plan.skipped.length > 0 && (
            <>
              <section aria-labelledby="skipped-rows" className="flex flex-col rounded-tile bg-card px-4 pb-1 pt-3 shadow-clay-sm">
                <h2 id="skipped-rows" className="mb-1 text-[15px] font-extrabold">Skipped rows</h2>
                <ul>
                  {skipped.map((row) => (
                    <li key={row.row} className="flex gap-2.5 border-b-2 border-muted py-2.5 text-sm last:border-b-0">
                      <span className="min-w-[58px] shrink-0 font-extrabold text-muted-foreground">Row {row.row}</span>
                      <span className="min-w-0 break-words">{row.reason}</span>
                    </li>
                  ))}
                </ul>
              </section>
              {plan.skipped.length > SKIPPED_PAGE_SIZE && (
                <Pagination
                  page={skippedPage}
                  pageSize={SKIPPED_PAGE_SIZE}
                  total={plan.skipped.length}
                  onPageChange={setSkippedPage}
                />
              )}
            </>
          )}
        </>
      )}
    </>
  )
}

export default function ImportContacts() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const [fileError, setFileError] = useState('')
  const [dragging, setDragging] = useState(false)

  const plan = useMutation({ mutationFn: planCsvImport })
  const run = useMutation({
    mutationFn: runCsvImport,
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['contacts'] })
      void queryClient.invalidateQueries({ queryKey: ['overview'] })
      if (result.created + result.updated === 0) {
        toast.error("None of the contacts could be saved. Try again in a moment.")
        return
      }
      const message = importSummary(result)
      if (result.failed) toast.error(message, { duration: 6000 })
      else toast.success(message)
      navigate('/contacts')
    },
    onError: (error) => toast.error(apiMessage(error, "Couldn't import these contacts")),
  })

  const choose = (file: File | undefined) => {
    if (!file) return
    if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv') {
      plan.reset()
      setFileError(`${file.name} isn't a CSV file. Save it as .csv and choose it again.`)
      return
    }
    setFileError('')
    plan.mutate(file)
  }

  const openPicker = () => fileInput.current?.click()

  const drop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    choose(event.dataTransfer.files[0])
  }

  const current = plan.data
  const ready = !!current && current.missingColumns.length === 0
  const count = ready ? current.creates.length + current.updates.length : 0
  const busy = plan.isPending || run.isPending

  let action
  if (run.isPending) {
    action = <Button size="lg" disabled className="w-full md:w-auto">Importing {plural(count, 'contact')}…</Button>
  } else if (ready && count > 0) {
    action = (
      <Button size="lg" onClick={() => run.mutate(current)} className="w-full md:w-auto">
        Import {plural(count, 'contact')}
      </Button>
    )
  } else {
    action = (
      <Button size="lg" onClick={openPicker} disabled={plan.isPending} className="w-full md:w-auto">
        {plan.isPending ? 'Checking file…' : current || plan.isError || fileError ? 'Choose another file' : 'Choose CSV file'}
      </Button>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 md:gap-6">
      <PageHeader title="Import from CSV" back="/contacts" />

      <input
        ref={fileInput}
        type="file"
        accept=".csv,text/csv"
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(event) => {
          choose(event.target.files?.[0])
          event.target.value = ''
        }}
      />

      {plan.isPending ? (
        <div aria-live="polite" className="flex flex-col gap-3">
          <p className="text-sm font-bold text-muted-foreground">Checking your file…</p>
          <Skeleton rows={3} height={88} />
        </div>
      ) : current ? (
        <PlanSummary key={`${current.fileName}-${plan.submittedAt}`} plan={current} onChange={openPicker} disabled={busy} />
      ) : (
        <>
          <button
            type="button"
            onClick={openPicker}
            onDragOver={(event) => {
              event.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={drop}
            className={clsx(
              'flex flex-col items-center gap-3 rounded-card bg-secondary px-6 py-10 text-center shadow-clay transition hover:bg-card focus-ring',
              dragging && 'ring-2 ring-primary',
            )}
          >
            <IconBlob icon={FileUp} tone="peach" size="lg" />
            <span className="font-display text-lg font-semibold">
              Choose a CSV file<span className="hidden md:inline"> or drop it here</span>
            </span>
            <span className="max-w-sm text-sm leading-relaxed text-muted-foreground">
              We check every row first and show you what will be added before anything is saved.
            </span>
          </button>
          {fileError && <Problem title="That file can't be used">{fileError}</Problem>}
          {plan.isError && (
            <Problem title="This file couldn't be read">{apiMessage(plan.error, 'Check that it is a CSV file and try again.')}</Problem>
          )}
          <FormatHelp />
        </>
      )}

      <ActionBar>{action}</ActionBar>
    </div>
  )
}
