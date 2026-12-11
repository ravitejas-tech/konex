import { useCallback, useEffect, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Trash2 } from 'lucide-react'
import { IconButton, PageHeader, Skeleton, Stepper } from '../../components/ui'
import { deleteCampaign, getCampaignRecord, listRecipientLeadIds } from '../../api/campaigns'
import { apiMessage } from '../../lib/apiMessage'
import { confirmToast } from '../../lib/confirmToast'
import type { Campaign } from '../../types'
import { ErrorState } from './campaignUi'
import MessageStep, { type MessageValues } from './MessageStep'
import ContactsStep from './ContactsStep'
import ReviewStep from './ReviewStep'

type Step = 'message' | 'contacts' | 'review'

const STEPS: Step[] = ['message', 'contacts', 'review']
const STEP_LABELS = ['Message', 'Contacts', 'Review']
const TITLES: Record<Step, string> = {
  message: 'New campaign',
  contacts: 'Pick contacts',
  review: 'Review and send',
}

const EMPTY: MessageValues = { name: '', senderId: '', subject: '', body: '', attachments: [] }

function isStep(value: string | null): value is Step {
  return STEPS.includes(value as Step)
}

function stepPath(draftId: string, step: Step): string {
  return `/campaigns/new?draft=${encodeURIComponent(draftId)}&step=${step}`
}

export default function NewCampaign() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const draftId = params.get('draft')
  const stepParam = params.get('step')

  const [values, setValues] = useState<MessageValues>(EMPTY)
  const [formFor, setFormFor] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [selectionFor, setSelectionFor] = useState<string | null>(null)
  const [recipientCount, setRecipientCount] = useState<number | null>(null)

  const draftQuery = useQuery({
    queryKey: ['campaigns', 'draft', draftId],
    queryFn: () => getCampaignRecord(draftId!),
    enabled: !!draftId,
  })
  const draft = draftQuery.data && draftQuery.data.id === draftId ? draftQuery.data : undefined

  const pickedQuery = useQuery({
    queryKey: ['campaigns', 'recipient-ids', draftId],
    queryFn: () => listRecipientLeadIds(draftId!),
    enabled: !!draftId && selectionFor !== draftId,
  })

  useEffect(() => {
    if (!draft || formFor === draft.id) return
    setValues({
      name: draft.name,
      senderId: draft.sender_account ?? '',
      subject: draft.subject,
      body: draft.body_html,
      attachments: draft.attachments,
    })
    setFormFor(draft.id)
  }, [draft, formFor])

  useEffect(() => {
    if (!draftId || selectionFor === draftId || !pickedQuery.data) return
    setSelected(new Set(pickedQuery.data))
    setSelectionFor(draftId)
  }, [draftId, selectionFor, pickedQuery.data])

  const changeValues = useCallback((patch: Partial<MessageValues>) => {
    setValues((current) => ({ ...current, ...patch }))
  }, [])

  const goTo = (step: Step) => {
    setParams((current) => {
      const next = new URLSearchParams(current)
      next.set('step', step)
      next.delete('page')
      return next
    })
  }

  const handleSaved = (campaign: Campaign) => {
    if (!draftId) {
      setFormFor(campaign.id)
      setSelectionFor(campaign.id)
      navigate(stepPath(campaign.id, 'message'), { replace: true })
      navigate(stepPath(campaign.id, 'contacts'))
    } else {
      goTo('contacts')
    }
    void queryClient.invalidateQueries({ queryKey: ['campaigns'] })
  }

  const handleRecipients = (total: number) => {
    setRecipientCount(total)
    goTo('review')
    void queryClient.invalidateQueries({ queryKey: ['campaigns'] })
  }

  const remove = useMutation({
    mutationFn: () => deleteCampaign(draftId!),
    onSuccess: () => {
      toast.success('Draft deleted')
      navigate('/campaigns', { replace: true })
      queryClient.removeQueries({ queryKey: ['campaigns', 'draft', draftId] })
      void queryClient.invalidateQueries({ queryKey: ['campaigns'] })
    },
    onError: (error) => toast.error(apiMessage(error, "Couldn't delete the draft.")),
  })

  const confirmDelete = () =>
    confirmToast({
      message: 'Delete this draft? Its message and picked contacts will be lost.',
      confirmText: 'Delete draft',
      onConfirm: () => remove.mutate(),
    })

  if (draft && draft.status !== 'draft') return <Navigate to={`/campaigns/${draft.id}`} replace />

  const recipients = recipientCount ?? draft?.total_recipients ?? 0
  const step: Step = !draftId
    ? 'message'
    : isStep(stepParam)
      ? stepParam
      : draft
        ? draft.total_recipients > 0 ? 'review' : 'contacts'
        : 'message'
  const index = STEPS.indexOf(step)
  const waitingForDraft = !!draftId && formFor !== draftId

  let body
  if (draftId && draftQuery.isError && !draft) {
    body = (
      <ErrorState
        title="Couldn't open this draft"
        error={draftQuery.error}
        onRetry={() => draftQuery.refetch()}
        retrying={draftQuery.isFetching}
      />
    )
  } else if (waitingForDraft || (step === 'review' && !draft)) {
    body = <Skeleton rows={4} height={84} />
  } else if (step === 'message') {
    body = <MessageStep values={values} onChange={changeValues} draftId={draftId} onSaved={handleSaved} />
  } else if (step === 'contacts') {
    body = (
      <ContactsStep
        draftId={draftId!}
        selected={selected}
        onSelectedChange={setSelected}
        ready={selectionFor === draftId}
        backTo={stepPath(draftId!, 'message')}
        onDone={handleRecipients}
      />
    )
  } else {
    body = <ReviewStep draft={draft!} values={values} recipients={recipients} contactsPath={stepPath(draftId!, 'contacts')} />
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 md:gap-6">
      <PageHeader
        title={TITLES[step]}
        subtitle={`Step ${index + 1} of 3 · ${STEP_LABELS[index]}`}
        close={step === 'message' ? '/campaigns' : undefined}
        back={step !== 'message' && draftId ? stepPath(draftId, STEPS[index - 1]) : undefined}
        actions={
          draftId ? (
            <IconButton icon={Trash2} label="Delete draft" variant="danger" onClick={confirmDelete} disabled={remove.isPending} />
          ) : undefined
        }
      />
      <Stepper steps={STEP_LABELS} current={index} />
      {body}
    </div>
  )
}
