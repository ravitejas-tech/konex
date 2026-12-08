import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import {
  Plus, Trash2, ChevronDown, ChevronRight, Check, X,
  GripVertical, Eye, EyeOff, HelpCircle,
} from 'lucide-react'
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd'
import {
  getVPICategories,
  createVPICategory, updateVPICategory, deleteVPICategory,
  createVPIQuestion, updateVPIQuestion, deleteVPIQuestion,
  createVPIOption, updateVPIOption, deleteVPIOption,
} from '../api/scoring'
import type { VPICategory, VPIQuestion, VPIOption } from '../types'
import { confirmToast } from '../lib/confirmToast'

// ─── Modal ────────────────────────────────────────────────────────────────────
interface ModalProps {
  title: string
  onClose: () => void
  onConfirm: () => void
  confirmLabel?: string
  confirmDisabled?: boolean
  children: React.ReactNode
}
function Modal({ title, onClose, onConfirm, confirmLabel = 'Save', confirmDisabled, children }: ModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center modal-backdrop">
      <div className="surface w-full max-w-md mx-4 flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h3 className="font-semibold text-base">{title}</h3>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X size={16} />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
        <div className="flex justify-end gap-2 px-5 py-4 border-t border-border">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm border border-border rounded-lg hover:bg-muted"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={confirmDisabled}
            className="button-primary px-4 py-2 text-sm rounded-lg disabled:opacity-40"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Inline Edit ──────────────────────────────────────────────────────────────
function InlineEdit({
  value, onSave, className = '',
}: { value: string; onSave: (v: string) => void; className?: string }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)

  if (!editing) {
    return (
      <button className={`text-left hover:text-primary transition-colors ${className}`} onClick={() => { setDraft(value); setEditing(true) }}>
        {value}
      </button>
    )
  }
  return (
    <span className="flex items-center gap-1">
      <input
        autoFocus
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { onSave(draft); setEditing(false) } if (e.key === 'Escape') setEditing(false) }}
        className="border border-input rounded px-2 py-0.5 text-sm bg-card focus:outline-none focus:ring-1 focus:ring-ring"
      />
      <button onClick={() => { onSave(draft); setEditing(false) }} className="text-primary"><Check size={13} /></button>
      <button onClick={() => setEditing(false)} className="text-muted-foreground"><X size={13} /></button>
    </span>
  )
}

// ─── Option Row ───────────────────────────────────────────────────────────────
function OptionRow({ opt, index, onUpdate, onDelete }: {
  opt: VPIOption
  index: number
  onUpdate: (id: string, data: { label?: string; score_value?: number }) => void
  onDelete: (id: string) => void
}) {
  return (
    <Draggable draggableId={`opt-${opt.id}`} index={index}>
      {(provided, snapshot) => (
        <div
          ref={provided.innerRef}
          {...provided.draggableProps}
          className={`flex items-center gap-2 py-1.5 border-b border-border/50 last:border-0 group ${snapshot.isDragging ? 'bg-muted rounded px-2 opacity-90 shadow-lg' : ''}`}
        >
          <div {...provided.dragHandleProps} className="text-muted-foreground/40 hover:text-foreground cursor-grab active:cursor-grabbing">
            <GripVertical size={12} />
          </div>
          <div className="flex-1">
            <InlineEdit value={opt.label} onSave={v => onUpdate(opt.id, { label: v })} className="text-sm" />
          </div>
          <div className="flex items-center gap-1">
            <span className="text-xs text-muted-foreground">pts:</span>
            <input
              type="number"
              step="0.5"
              min="0"
              defaultValue={opt.score_value}
              onBlur={e => {
                const v = parseFloat(e.target.value)
                if (!isNaN(v) && v !== opt.score_value) onUpdate(opt.id, { score_value: v })
              }}
              className="w-14 border border-input rounded px-1.5 py-0.5 text-xs bg-card focus:outline-none focus:ring-1 focus:ring-ring text-center"
            />
          </div>
          <button
            onClick={() => confirmToast({ message: 'Delete this option?', onConfirm: () => onDelete(opt.id) })}
            className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-all"
          >
            <Trash2 size={12} />
          </button>
        </div>
      )}
    </Draggable>
  )
}

// ─── Question Card ────────────────────────────────────────────────────────────
function QuestionCard({ q, index, onUpdateQ, onDeleteQ, onUpdateOpt, onDeleteOpt, onAddOpt }: {
  q: VPIQuestion
  index: number
  onUpdateQ: (id: string, data: object) => void
  onDeleteQ: (id: string) => void
  onUpdateOpt: (id: string, data: object) => void
  onDeleteOpt: (id: string) => void
  onAddOpt: (qId: string) => void
}) {
  const [expanded, setExpanded] = useState(false)

  return (
    <Draggable draggableId={`q-${q.id}`} index={index}>
      {(provided, snapshot) => (
        <div
          ref={provided.innerRef}
          {...provided.draggableProps}
          className={`border border-border rounded-lg overflow-hidden bg-card ${snapshot.isDragging ? 'shadow-xl opacity-90' : ''}`}
        >
          <div className="flex items-center gap-2 px-3 py-2 bg-muted/30">
            <div {...provided.dragHandleProps} className="text-muted-foreground/40 hover:text-foreground cursor-grab active:cursor-grabbing flex-shrink-0">
              <GripVertical size={13} />
            </div>
            <button onClick={() => setExpanded(e => !e)} className="text-muted-foreground flex-shrink-0">
              {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
            <div className="flex-1">
              <InlineEdit value={q.text} onSave={v => onUpdateQ(q.id, { text: v })} className="text-sm font-medium" />
            </div>
            <button
              onClick={() => onUpdateQ(q.id, { is_active: !q.is_active })}
              className="text-muted-foreground hover:text-foreground flex-shrink-0"
              title={q.is_active ? 'Disable' : 'Enable'}
            >
              {q.is_active ? <Eye size={13} /> : <EyeOff size={13} />}
            </button>
            <button
              onClick={() => confirmToast({ message: 'Delete this question and all its options?', onConfirm: () => onDeleteQ(q.id) })}
              className="text-muted-foreground hover:text-destructive flex-shrink-0"
            >
              <Trash2 size={13} />
            </button>
          </div>

          {expanded && (
            <div className="px-3 py-2 bg-card">
              <div className="text-xs font-medium text-muted-foreground mb-1.5 uppercase tracking-wide">Options</div>
              <Droppable droppableId={`q-${q.id}`} type="OPTION">
                {(provided) => (
                  <div ref={provided.innerRef} {...provided.droppableProps}>
                    {q.options.map((opt, i) => (
                      <OptionRow key={opt.id} opt={opt} index={i} onUpdate={onUpdateOpt} onDelete={onDeleteOpt} />
                    ))}
                    {provided.placeholder}
                  </div>
                )}
              </Droppable>
              <button
                onClick={() => onAddOpt(q.id)}
                className="mt-2 flex items-center gap-1 text-xs text-primary hover:text-primary/80 transition-colors"
              >
                <Plus size={11} /> Add option
              </button>
            </div>
          )}
        </div>
      )}
    </Draggable>
  )
}

// ─── Category Panel ───────────────────────────────────────────────────────────
function CategoryPanel({ cat, index, onUpdate, onDelete, onUpdateQ, onDeleteQ, onAddQ, onUpdateOpt, onDeleteOpt, onAddOpt }: {
  cat: VPICategory
  index: number
  onUpdate: (id: string, data: object) => void
  onDelete: (id: string) => void
  onUpdateQ: (id: string, data: object) => void
  onDeleteQ: (id: string) => void
  onAddQ: (catId: string) => void
  onUpdateOpt: (id: string, data: object) => void
  onDeleteOpt: (id: string) => void
  onAddOpt: (qId: string) => void
}) {
  const [expanded, setExpanded] = useState(true)

  return (
    <Draggable draggableId={`cat-${cat.id}`} index={index}>
      {(provided, snapshot) => (
        <div
          ref={provided.innerRef}
          {...provided.draggableProps}
          className={`surface overflow-hidden ${snapshot.isDragging ? 'shadow-2xl opacity-90 ring-1 ring-primary/20' : ''}`}
        >
          <div className="flex items-center gap-2 px-4 py-3 border-b border-border bg-card">
            <div {...provided.dragHandleProps} className="text-muted-foreground/40 hover:text-foreground cursor-grab active:cursor-grabbing">
              <GripVertical size={15} />
            </div>
            <button onClick={() => setExpanded(e => !e)} className="text-muted-foreground">
              {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </button>
            <div className="flex-1">
              <InlineEdit value={cat.name} onSave={v => onUpdate(cat.id, { name: v })} className="font-semibold" />
              {cat.description && <p className="text-xs text-muted-foreground mt-0.5">{cat.description}</p>}
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                <span>Max:</span>
                <input
                  type="number"
                  min="1"
                  defaultValue={cat.max_score}
                  onBlur={e => {
                    const v = parseInt(e.target.value)
                    if (!isNaN(v) && v !== cat.max_score) onUpdate(cat.id, { max_score: v })
                  }}
                  className="w-12 border border-input rounded px-1.5 py-0.5 text-xs bg-card focus:outline-none focus:ring-1 focus:ring-ring text-center"
                />
                <span>pts</span>
              </div>
              <button onClick={() => onUpdate(cat.id, { is_active: !cat.is_active })} className="text-muted-foreground hover:text-foreground" title={cat.is_active ? 'Disable' : 'Enable'}>
                {cat.is_active ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>
              <button onClick={() => confirmToast({ message: `Delete category "${cat.name}" and all its questions?`, onConfirm: () => onDelete(cat.id) })} className="text-muted-foreground hover:text-destructive">
                <Trash2 size={14} />
              </button>
            </div>
          </div>

          {expanded && (
            <div className="p-4 bg-muted/10">
              <Droppable droppableId={`cat-${cat.id}`} type="QUESTION">
                {(provided) => (
                  <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-2 min-h-[50px]">
                    {cat.questions.map((q, i) => (
                      <QuestionCard key={q.id} q={q} index={i} onUpdateQ={onUpdateQ} onDeleteQ={onDeleteQ} onUpdateOpt={onUpdateOpt} onDeleteOpt={onDeleteOpt} onAddOpt={onAddOpt} />
                    ))}
                    {provided.placeholder}
                  </div>
                )}
              </Droppable>
              <button onClick={() => onAddQ(cat.id)} className="flex items-center gap-1.5 text-sm text-primary hover:text-primary/80 transition-colors mt-2">
                <Plus size={13} /> Add question
              </button>
            </div>
          )}
        </div>
      )}
    </Draggable>
  )
}

// ─── Add Question Modal ───────────────────────────────────────────────────────
interface AddQuestionModalProps {
  catId: string
  catName: string
  onClose: () => void
  onSave: (catId: string, text: string, options: { label: string; score_value: number }[]) => void
}

const DEFAULT_OPTIONS = [
  { label: 'Yes', score_value: 5 },
  { label: 'Partially', score_value: 2 },
  { label: 'No', score_value: 0 },
]

function AddQuestionModal({ catId, catName, onClose, onSave }: AddQuestionModalProps) {
  const [text, setText] = useState('')
  const [options, setOptions] = useState(DEFAULT_OPTIONS.map(o => ({ ...o })))

  const addOption = () => setOptions(prev => [...prev, { label: '', score_value: 0 }])
  const removeOption = (i: number) => setOptions(prev => prev.filter((_, idx) => idx !== i))
  const updateOption = (i: number, field: 'label' | 'score_value', value: string | number) =>
    setOptions(prev => prev.map((o, idx) => idx === i ? { ...o, [field]: value } : o))

  return (
    <Modal
      title={`Add Question — ${catName}`}
      onClose={onClose}
      onConfirm={() => { if (text.trim()) { onSave(catId, text.trim(), options); onClose() } }}
      confirmLabel="Add Question"
      confirmDisabled={!text.trim()}
    >
      <div className="space-y-4">
        {/* Question text */}
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1.5">
            Question <span className="text-destructive">*</span>
          </label>
          <textarea
            autoFocus
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder="e.g. Are products difficult to visualize without seeing them in person?"
            rows={3}
            className="w-full border border-input rounded-lg px-3 py-2 text-sm bg-card focus:outline-none focus:ring-2 focus:ring-ring resize-none"
          />
        </div>

        {/* Options */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-medium text-muted-foreground">Answer Options & Scores</label>
            <button onClick={addOption} className="flex items-center gap-1 text-xs text-primary hover:text-primary/80">
              <Plus size={11} /> Add option
            </button>
          </div>
          <div className="space-y-2">
            {options.map((opt, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  placeholder={`Option ${i + 1} label`}
                  value={opt.label}
                  onChange={e => updateOption(i, 'label', e.target.value)}
                  className="flex-1 border border-input rounded-lg px-2.5 py-1.5 text-sm bg-card focus:outline-none focus:ring-1 focus:ring-ring"
                />
                <div className="flex items-center gap-1 text-xs text-muted-foreground flex-shrink-0">
                  <span>pts</span>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={opt.score_value}
                    onChange={e => updateOption(i, 'score_value', parseFloat(e.target.value) || 0)}
                    className="w-14 border border-input rounded-lg px-1.5 py-1.5 text-sm bg-card focus:outline-none focus:ring-1 focus:ring-ring text-center"
                  />
                </div>
                <button
                  onClick={() => removeOption(i)}
                  disabled={options.length <= 1}
                  className="text-muted-foreground hover:text-destructive disabled:opacity-30"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1">
            <HelpCircle size={11} />
            Higher score = stronger VPI signal for this answer
          </p>
        </div>
      </div>
    </Modal>
  )
}

// ─── Add Category Modal ────────────────────────────────────────────────────────
function AddCategoryModal({ onClose, onSave }: {
  onClose: () => void
  onSave: (name: string, maxScore: number, description: string) => void
}) {
  const [name, setName] = useState('')
  const [maxScore, setMaxScore] = useState(10)
  const [description, setDescription] = useState('')

  return (
    <Modal
      title="Add Category"
      onClose={onClose}
      onConfirm={() => { if (name.trim()) { onSave(name.trim(), maxScore, description.trim()); onClose() } }}
      confirmLabel="Add Category"
      confirmDisabled={!name.trim()}
    >
      <div className="space-y-3">
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1.5">
            Category Name <span className="text-destructive">*</span>
          </label>
          <input
            autoFocus
            value={name}
            onChange={e => setName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && name.trim()) { onSave(name.trim(), maxScore, description.trim()); onClose() } }}
            placeholder="e.g. Product Visualization Need"
            className="w-full border border-input rounded-lg px-3 py-2 text-sm bg-card focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1.5">Description (optional)</label>
          <input
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="What does this category measure?"
            className="w-full border border-input rounded-lg px-3 py-2 text-sm bg-card focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1.5">Maximum Score (points)</label>
          <input
            type="number"
            min="1"
            max="100"
            value={maxScore}
            onChange={e => setMaxScore(parseInt(e.target.value) || 10)}
            className="w-24 border border-input rounded-lg px-3 py-2 text-sm bg-card focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <p className="text-xs text-muted-foreground mt-1">How many points can this category contribute to the total VPI score?</p>
        </div>
      </div>
    </Modal>
  )
}

// ─── Main Page ─────────────────────────────────────────────────────────────────
export default function VPIManagement() {
  const qc = useQueryClient()
  const [addCatOpen, setAddCatOpen] = useState(false)
  const [addQuestionModal, setAddQuestionModal] = useState<{ catId: string; catName: string } | null>(null)

  const { data: categories = [], isLoading } = useQuery<VPICategory[]>({
    queryKey: ['vpi-categories'],
    queryFn: getVPICategories,
  })

  const invalidate = () => qc.invalidateQueries({ queryKey: ['vpi-categories'] })

  // Category mutations
  const addCatMutation = useMutation({
    mutationFn: ({ name, maxScore, description, sortOrder }: { name: string; maxScore: number; description: string; sortOrder: number }) =>
      createVPICategory({ name, max_score: maxScore, description, sort_order: sortOrder }),
    onSuccess: () => { toast.success('Category added'); invalidate() },
    onError: () => toast.error('Failed to add category'),
  })

  const updateCatMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: object }) => updateVPICategory(id, data as any),
    onSuccess: () => invalidate(),
    onError: () => toast.error('Failed to update category'),
  })

  const deleteCatMutation = useMutation({
    mutationFn: (id: string) => deleteVPICategory(id),
    onSuccess: () => { toast.success('Category deleted'); invalidate() },
    onError: () => toast.error('Failed to delete category'),
  })

  // Question mutations
  const addQMutation = useMutation({
    mutationFn: ({ catId, text, options }: { catId: string; text: string; options: { label: string; score_value: number }[] }) =>
      createVPIQuestion(catId, { text, sort_order: 0, options }),
    onSuccess: () => { toast.success('Question added'); invalidate() },
    onError: () => toast.error('Failed to add question'),
  })

  const updateQMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: object }) => updateVPIQuestion(id, data as any),
    onSuccess: () => invalidate(),
    onError: () => toast.error('Failed to update question'),
  })

  const deleteQMutation = useMutation({
    mutationFn: (id: string) => deleteVPIQuestion(id),
    onSuccess: () => { toast.success('Question deleted'); invalidate() },
    onError: () => toast.error('Failed to delete question'),
  })

  // Option mutations
  const addOptMutation = useMutation({
    mutationFn: ({ qId }: { qId: string }) =>
      createVPIOption(qId, { label: 'New option', score_value: 0, sort_order: 99 }),
    onSuccess: () => { toast.success('Option added'); invalidate() },
    onError: () => toast.error('Failed to add option'),
  })

  const updateOptMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: object }) => updateVPIOption(id, data as any),
    onSuccess: () => invalidate(),
    onError: () => toast.error('Failed to update option'),
  })

  const deleteOptMutation = useMutation({
    mutationFn: (id: string) => deleteVPIOption(id),
    onSuccess: () => { toast.success('Option deleted'); invalidate() },
    onError: () => toast.error('Failed to delete option'),
  })

  const onDragEnd = (result: DropResult) => {
    const { destination, source, type } = result
    if (!destination) return
    if (destination.droppableId === source.droppableId && destination.index === source.index) return

    if (type === 'CATEGORY') {
      const newCats = Array.from(categories)
      const [moved] = newCats.splice(source.index, 1)
      newCats.splice(destination.index, 0, moved)

      // Optimistic update
      qc.setQueryData(['vpi-categories'], newCats.map((c, i) => ({ ...c, sort_order: i })))

      // Fire mutations for changed items
      const start = Math.min(source.index, destination.index)
      const end = Math.max(source.index, destination.index)
      for (let i = start; i <= end; i++) {
        updateCatMutation.mutate({ id: newCats[i].id, data: { sort_order: i } })
      }
    } else if (type === 'QUESTION') {
      const catId = source.droppableId.replace('cat-', '')
      const cat = categories.find(c => c.id === catId)
      if (!cat) return

      const newQs = Array.from(cat.questions)
      const [moved] = newQs.splice(source.index, 1)
      newQs.splice(destination.index, 0, moved)

      qc.setQueryData(['vpi-categories'], categories.map(c => 
        c.id === catId ? { ...c, questions: newQs.map((q, i) => ({ ...q, sort_order: i })) } : c
      ))

      const start = Math.min(source.index, destination.index)
      const end = Math.max(source.index, destination.index)
      for (let i = start; i <= end; i++) {
        updateQMutation.mutate({ id: newQs[i].id, data: { sort_order: i } })
      }
    } else if (type === 'OPTION') {
      const qId = source.droppableId.replace('q-', '')
      let catId = ''
      for (const c of categories) {
        if (c.questions.find(q => q.id === qId)) { catId = c.id; break; }
      }
      const cat = categories.find(c => c.id === catId)
      if (!cat) return
      const question = cat.questions.find(q => q.id === qId)
      if (!question) return

      const newOpts = Array.from(question.options)
      const [moved] = newOpts.splice(source.index, 1)
      newOpts.splice(destination.index, 0, moved)

      qc.setQueryData(['vpi-categories'], categories.map(c => 
        c.id === catId ? {
          ...c, questions: c.questions.map(q => 
            q.id === qId ? { ...q, options: newOpts.map((o, i) => ({ ...o, sort_order: i })) } : q
          )
        } : c
      ))

      const start = Math.min(source.index, destination.index)
      const end = Math.max(source.index, destination.index)
      for (let i = start; i <= end; i++) {
        updateOptMutation.mutate({ id: newOpts[i].id, data: { sort_order: i } })
      }
    }
  }

  return (
    <div className="max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">VPI Configuration</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Manage Visual Potential Index categories, questions, and scoring options.
          </p>
        </div>
        <button
          onClick={() => setAddCatOpen(true)}
          className="button-primary flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg"
        >
          <Plus size={14} /> Add Category
        </button>
      </div>

      {/* Info bar */}
      <div className="flex items-center justify-between text-xs text-muted-foreground mb-3">
        <span>{categories.length} categories · Max total: {categories.reduce((s, c) => s + c.max_score, 0)} pts</span>
        <span className="italic">Drag the grip icon to reorder · Click any text to edit inline</span>
      </div>

      {/* Categories */}
      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground text-sm">Loading…</div>
      ) : categories.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground text-sm surface">
          No categories yet. Click "Add Category" to get started.
        </div>
      ) : (
        <DragDropContext onDragEnd={onDragEnd}>
          <Droppable droppableId="categories-root" type="CATEGORY">
            {(provided) => (
              <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-3 min-h-[100px]">
                {categories.map((cat, i) => (
                  <CategoryPanel
                    key={cat.id}
                    cat={cat}
                    index={i}
                    onUpdate={(id, data) => updateCatMutation.mutate({ id, data })}
                    onDelete={(id) => deleteCatMutation.mutate(id)}
                    onUpdateQ={(id, data) => updateQMutation.mutate({ id, data })}
                    onDeleteQ={(id) => deleteQMutation.mutate(id)}
                    onAddQ={(catId) => {
                      const catName = categories.find(c => c.id === catId)?.name ?? ''
                      setAddQuestionModal({ catId, catName })
                    }}
                    onUpdateOpt={(id, data) => updateOptMutation.mutate({ id, data })}
                    onDeleteOpt={(id) => deleteOptMutation.mutate(id)}
                    onAddOpt={(qId) => addOptMutation.mutate({ qId })}
                  />
                ))}
                {provided.placeholder}
              </div>
            )}
          </Droppable>
        </DragDropContext>
      )}

      {/* Add Category Modal */}
      {addCatOpen && (
        <AddCategoryModal
          onClose={() => setAddCatOpen(false)}
          onSave={(name, maxScore, description) =>
            addCatMutation.mutate({ name, maxScore, description, sortOrder: categories.length })
          }
        />
      )}

      {/* Add Question Modal */}
      {addQuestionModal && (
        <AddQuestionModal
          catId={addQuestionModal.catId}
          catName={addQuestionModal.catName}
          onClose={() => setAddQuestionModal(null)}
          onSave={(catId, text, options) => addQMutation.mutate({ catId, text, options })}
        />
      )}
    </div>
  )
}
