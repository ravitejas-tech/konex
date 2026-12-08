import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Building, Mail, CheckCircle2, Circle, Activity, FileText,
  Briefcase, Edit, X, Plus, Copy, Phone, MapPin, UserCheck, Send, Reply,
} from 'lucide-react';
import { PipelineItem, PipelineStage, PipelineActivity, PipelineTask } from '../types/pipeline';
import pipelineApi from '../api/pipeline';
import toast from 'react-hot-toast';
import DynamicSelect from '../components/DynamicSelect';
import { formatDateTime } from '../utils/date';
import DealStageStepper from '../components/DealStageStepper';
import SourcePill from '../components/SourcePill';
import DealProposalCard from '../components/DealProposalCard';
import DealProposalEditor from '../components/DealProposalEditor';
import { CommercialAmountField } from '../components/DealProposalSection';
import { useDealProposalEditor } from '../lib/useDealProposalEditor';
import { PROPOSAL_REQUEST_STAGE, PROPOSAL_SENT_STAGE } from '../lib/dealProposal';
import { initials, dealAddress } from '../lib/dealCard';
import {
  daysInStage, relativeTime, nextOpenTask, isOverdue, TIMELINE_FILTERS, filterTimeline, countTimeline,
  closeCountdown, dealDetailRows, dealKeyStats, type TimelineFilter,
} from '../lib/dealDetail';


const PipelineDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [deal, setDeal] = useState<PipelineItem | null>(null);
  const [stages, setStages] = useState<PipelineStage[]>([]);
  const [activities, setActivities] = useState<PipelineActivity[]>([]);
  const [tasks, setTasks] = useState<PipelineTask[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [activeTab, setActiveTab] = useState<'activity' | 'tasks'>('activity');
  const [newNote, setNewNote] = useState('');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDate, setNewTaskDate] = useState('');
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editingTaskTitle, setEditingTaskTitle] = useState('');
  const [editingTaskDate, setEditingTaskDate] = useState('');
  
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editForm, setEditForm] = useState<Partial<PipelineItem>>({});
  // Proposal & commercial details of this deal (same editor as the board's Edit Deal panel)
  const proposalEditor = useDealProposalEditor(isEditModalOpen ? deal : null);
  const [isSaving, setIsSaving] = useState(false);
  const [lossPromptOpen, setLossPromptOpen] = useState(false);
  const [lossReason, setLossReason] = useState('');
  
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>('all');
  
  const fetchData = async () => {
    setLoading(true);
    try {
      const [dealRes, stagesRes, actRes, tasksRes] = await Promise.all([
        pipelineApi.get(`/pipeline/${id}`),
        pipelineApi.get('/pipeline/stages'),
        pipelineApi.get(`/pipeline/${id}/activities`),
        pipelineApi.get(`/pipeline/${id}/tasks`)
      ]);
      
      setDeal(dealRes.data);
      setStages(stagesRes.data);
      setActivities(actRes.data);
      setTasks(tasksRes.data);
      
    } catch (err) {
      console.error(err);
      toast.error('Failed to load deal details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [id]);

  const copyToClipboard = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copied`);
    } catch {
      toast.error(`Could not copy the ${what.toLowerCase()}`);
    }
  };

  const handleStageChange = async (newStage: string) => {
    if (newStage === 'lost' || newStage === 'closed_lost') {
      setLossPromptOpen(true);
      return;
    }
    
    try {
      await pipelineApi.patch(`/pipeline/${id}/stage`, { stage: newStage });
      toast.success('Stage updated');
      fetchData();
      if (newStage === PROPOSAL_REQUEST_STAGE && deal) {
        const params = new URLSearchParams();
        if (deal.id) params.set('deal_id', String(deal.id));
        if (deal.lead_id) params.set('lead_id', String(deal.lead_id));
        if (deal.title) params.set('title', deal.title);
        if (deal.contact_name) params.set('lead_name', deal.contact_name);
        else if (deal.title) params.set('lead_name', deal.title);
        if (deal.contact_email) params.set('lead_email', deal.contact_email);
        if (deal.amount) params.set('amount', String(deal.amount));
        navigate(`/proposals/new?${params.toString()}`);
      }
    } catch (err) {
      toast.error('Failed to update stage');
    }
  };

  const handleLostSubmit = async () => {
    if (!lossReason.trim()) return;
    try {
      await pipelineApi.patch(`/pipeline/${id}/close`, { status: 'lost', loss_reason: lossReason });
      toast.success('Deal marked as lost');
      setLossPromptOpen(false);
      setLossReason('');
      fetchData();
    } catch (err) {
      toast.error('Failed to mark as lost');
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNote.trim()) return;
    
    try {
      const formData = new FormData();
      formData.append('note', newNote);
      
      await pipelineApi.post(`/pipeline/${id}/notes`, formData);
      setNewNote('');
      fetchData();
      toast.success('Note added');
    } catch (err) {
      toast.error('Failed to add note');
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    
    try {
      await pipelineApi.post(`/pipeline/${id}/tasks`, {
        title: newTaskTitle,
        due_date: newTaskDate ? new Date(newTaskDate).toISOString() : null
      });
      setNewTaskTitle('');
      setNewTaskDate('');
      fetchData();
      toast.success('Task added');
    } catch (err) {
      toast.error('Failed to add task');
    }
  };

  const handleToggleTask = async (taskId: string, currentStatus: boolean) => {
    try {
      await pipelineApi.patch(`/pipeline/${id}/tasks/${taskId}`, { is_done: !currentStatus });
      fetchData();
    } catch (err) {
      toast.error('Failed to update task');
    }
  };

  const handleEditTaskSubmit = async (taskId: string) => {
    if (!editingTaskTitle.trim()) return;
    try {
      const payload = {
        title: editingTaskTitle,
        due_date: editingTaskDate ? new Date(editingTaskDate).toISOString() : null,
      };
      await pipelineApi.patch(`/pipeline/${id}/tasks/${taskId}`, payload);
      toast.success('Task updated');
      setEditingTaskId(null);
      fetchData();
    } catch (err) {
      toast.error('Failed to update task');
    }
  };
  
  const handleOpenEdit = () => {
    if (!deal) return;
    setEditForm({
      title: deal.title,
      lead_id: deal.lead_id,
      company: deal.company,
      contact_name: deal.contact_name,
      contact_email: deal.contact_email,
      contact_phone: deal.contact_phone,
      amount: deal.amount,
      currency: deal.currency,
      priority: deal.priority,
      stage: deal.stage,
      owner: deal.owner,
      source: deal.source,
      industry: deal.industry,
      client_type: deal.client_type,
      competitors: deal.competitors,
      expected_close_date: deal.expected_close_date ? new Date(deal.expected_close_date).toISOString().split('T')[0] : '',
      deployment_target: deal.deployment_target ? new Date(deal.deployment_target).toISOString().split('T')[0] : '',
      project_start_date: deal.project_start_date ? new Date(deal.project_start_date).toISOString().split('T')[0] : '',
      subscription_start_date: deal.subscription_start_date ? new Date(deal.subscription_start_date).toISOString().split('T')[0] : '',
      subscription_end_date: deal.subscription_end_date ? new Date(deal.subscription_end_date).toISOString().split('T')[0] : '',
      address: deal.address,
      address2: deal.address2,
      city: deal.city,
      state: deal.state,
      postal_code: deal.postal_code,
      country: deal.country,
      health: deal.health,
      tags: deal.tags
    } as Partial<PipelineItem>);
    setIsEditModalOpen(true);
    // Added before the PDF filled the deal's company: take it from the proposal (saved on Save)
    proposalEditor.load(deal, (company) => setEditForm(prev => (prev.company?.trim() ? prev : { ...prev, company })));
  };

  const closeEdit = () => {
    proposalEditor.release();
    setIsEditModalOpen(false);
  };
  
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;

    // Validation filtering
    if (name === 'postal_code') {
      if (!/^\d*$/.test(value) || value.length > 6) return;
    }
    if (name === 'contact_phone') {
      if (!/^[0-9+\s-]*$/.test(value) || value.length > 15) return;
    }

    setEditForm({ ...editForm, [name]: value });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (editForm.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editForm.contact_email)) {
      toast.error('Please enter a valid contact email address');
      return;
    }

    if (editForm.postal_code && editForm.postal_code.length !== 6) {
      toast.error('Postal code (Pincode) must be exactly 6 digits');
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        ...editForm,
        amount: proposalEditor.amount ?? (editForm.amount ? parseFloat(editForm.amount as any) : null),
        expected_close_date: editForm.expected_close_date ? new Date(editForm.expected_close_date).toISOString() : null,
        deployment_target: editForm.deployment_target ? new Date(editForm.deployment_target).toISOString() : null,
        project_start_date: editForm.project_start_date ? new Date(editForm.project_start_date).toISOString() : null,
        subscription_start_date: editForm.subscription_start_date ? new Date(editForm.subscription_start_date).toISOString() : null,
        subscription_end_date: editForm.subscription_end_date ? new Date(editForm.subscription_end_date).toISOString() : null,
      };
      await pipelineApi.patch(`/pipeline/${id}`, payload);
      const proposalSaved = deal ? await proposalEditor.save(deal.id) : true;
      fetchData();
      // Proposal rejected (e.g. number taken) — nothing of it was saved; keep the panel open to fix it
      if (!proposalSaved) return;
      toast.success('Deal updated successfully');
      closeEdit();
    } catch (err) {
      toast.error('Failed to update deal');
    } finally {
      setIsSaving(false);
    }
  };

  if (loading || !deal) {
    return (
      <div className="flex h-[calc(100vh-64px)] items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  const currentStageInfo = stages.find(s => s.slug === deal.stage);
  const nextTask = nextOpenTask(tasks);
  const keyStats = dealKeyStats(deal, { stageName: currentStageInfo?.name, stageDays: daysInStage(deal, activities), nextTask });
  const timelineCounts = countTimeline(activities);
  const visibleActivities = filterTimeline(activities, timelineFilter);
  const openTaskCount = tasks.filter(t => !t.is_done).length;
  const detailRows = dealDetailRows(deal);
  const address = dealAddress(deal);
  const closeInfo = closeCountdown(deal.expected_close_date);

  return (
    <div className="p-8 max-w-[1200px] mx-auto">
      {/* Header */}
      <div className="flex justify-between items-start mb-6">
        <div className="flex items-center gap-4">
          <button 
            onClick={() => navigate(-1)}
            className="p-2 hover:bg-muted rounded-lg text-muted-foreground transition-colors"
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-3">
              {deal.title}
              <select
                value={deal.priority}
                onChange={async (e) => {
                  try {
                    await pipelineApi.patch(`/pipeline/${deal.id}`, { priority: e.target.value });
                    setDeal({ ...deal, priority: e.target.value as any });
                    toast.success('Priority updated');
                  } catch (err) {
                    toast.error('Failed to update priority');
                  }
                }}
                className={`text-[10px] uppercase tracking-wider font-bold px-3 py-1 rounded-full border cursor-pointer appearance-none outline-none transition-all hover:-translate-y-0.5 hover:shadow-sm text-center
                ${deal.priority === 'high' ? 'bg-red-500/15 text-red-500 border-red-500/30 hover:bg-red-500/25' : 
                  deal.priority === 'medium' ? 'bg-amber-500/15 text-amber-500 border-amber-500/30 hover:bg-amber-500/25' : 
                  'bg-slate-500/15 text-slate-400 border-slate-500/30 hover:bg-slate-500/25'}`}
              >
                <option value="low" className="bg-background text-foreground">LOW</option>
                <option value="medium" className="bg-background text-foreground">MEDIUM</option>
                <option value="high" className="bg-background text-foreground">HIGH</option>
              </select>
              {deal.source && <SourcePill source={deal.source} className="text-[11px]" />}
            </h1>
            {deal.company && (
              <div className="flex items-center gap-2 text-muted-foreground mt-1">
                <Building size={14} />
                <span>{deal.company}</span>
              </div>
            )}
          </div>
        </div>
        <button 
          onClick={handleOpenEdit}
          className="flex items-center gap-1.5 px-3 py-2 hover:bg-muted rounded-lg text-sm text-muted-foreground hover:text-foreground transition-colors border border-border surface shadow-sm"
          title="Edit Deal"
        >
          <Edit size={15} /> Edit
        </button>
      </div>

      {/* Where the deal is — click a stage to move it */}
      <div className="mb-4">
        <DealStageStepper stages={stages} current={deal.stage} onMove={handleStageChange} />
      </div>

      {/* Key numbers — only the ones that have a value */}
      {keyStats.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 mb-6">
          {keyStats.map(st => (
            <div key={st.label} className="surface rounded-xl border border-border px-4 py-3 shadow-sm transition-colors hover:border-primary/40" title={st.hint}>
              <div className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground truncate">{st.label}</div>
              <div className={`mt-1 text-lg font-bold leading-tight truncate ${st.tone || 'text-foreground'}`} title={st.value}>{st.value}</div>
              {st.hint && <div className="text-[10px] text-muted-foreground truncate mt-0.5">{st.hint}</div>}
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Left Column (Main Content) */}
        <div className="lg:col-span-2 space-y-6">
          
          {/* Tabs */}
          <div className="flex gap-6 border-b border-border">
            <button
              onClick={() => setActiveTab('activity')}
              className={`pb-3 font-medium text-sm transition-colors relative ${activeTab === 'activity' ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <div className="flex items-center gap-2"><Activity size={16} /> Activity Timeline
                <span className="text-[10px] font-bold px-1.5 rounded-full bg-muted text-muted-foreground">{activities.length}</span>
              </div>
              {activeTab === 'activity' && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary rounded-t-full"></div>}
            </button>
            <button
              onClick={() => setActiveTab('tasks')}
              className={`pb-3 font-medium text-sm transition-colors relative ${activeTab === 'tasks' ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <div className="flex items-center gap-2"><CheckCircle2 size={16} /> Tasks
                {openTaskCount > 0 && (
                  <span className={`text-[10px] font-bold px-1.5 rounded-full ${nextTask && isOverdue(nextTask.due_date) ? 'bg-rose-500/20 text-rose-400' : 'bg-primary/15 text-primary'}`} title={`${openTaskCount} open`}>
                    {openTaskCount}
                  </span>
                )}
              </div>
              {activeTab === 'tasks' && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary rounded-t-full"></div>}
            </button>
          </div>
          
          {activeTab === 'activity' && (
            <div className="surface rounded-xl border border-border p-6 shadow-sm">
              <form onSubmit={handleAddNote} className="mb-8">
                <textarea
                  value={newNote}
                  onChange={e => setNewNote(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); handleAddNote(e as any); }
                  }}
                  placeholder="Take a note on this deal..."
                  className="w-full bg-background border border-border rounded-lg p-3 min-h-[100px] outline-none focus:ring-2 focus:ring-primary text-sm dark:text-primary-foreground transition-all resize-y mb-3"
                ></textarea>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] text-muted-foreground">Ctrl + Enter to save</span>
                  <button type="submit" className="btn-primary" disabled={!newNote.trim()}>
                    Save Note
                  </button>
                </div>
              </form>
              
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">Timeline</h3>
                  <div className="flex flex-wrap gap-1.5">
                    {(Object.keys(TIMELINE_FILTERS) as TimelineFilter[]).map(key => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setTimelineFilter(key)}
                        disabled={key !== 'all' && timelineCounts[key] === 0}
                        className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                          timelineFilter === key ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground hover:border-primary/40'
                        }`}
                      >
                        {TIMELINE_FILTERS[key].label} <span className="opacity-70">{timelineCounts[key]}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {visibleActivities.length === 0 && (
                  <div className="text-center py-6 text-sm text-muted-foreground">Nothing here yet.</div>
                )}
                {visibleActivities.map((act) => {
                  const getStageBadge = (stage: string) => {
                    const label = stage.replace(/_/g, ' ');
                    if (stage === 'won') {
                      return <span className="text-emerald-500 font-medium capitalize ml-1">{label}</span>;
                    }
                    if (stage === 'lost') {
                      return <span className="text-destructive font-medium capitalize ml-1">{label}</span>;
                    }
                    return <span className="text-primary font-medium capitalize ml-1">{label}</span>;
                  };

                  return (
                    <div key={act.id} className="flex gap-4 relative group">
                      <div className="absolute left-[15px] top-8 bottom-[-24px] w-px bg-border group-last:hidden"></div>
                      <div className={`relative z-10 w-8 h-8 rounded-full border-2 border-background flex items-center justify-center shrink-0 mt-1 transition-transform duration-300 group-hover:scale-110 shadow-sm ${
                        act.type === 'stage_moved' && act.new_value === 'lost' ? 'bg-destructive/20 text-destructive' :
                        act.type === 'stage_moved' && act.new_value === 'won' ? 'bg-emerald-500/20 text-emerald-400' :
                        act.type === 'stage_moved' ? 'bg-amber-500/20 text-amber-400' :
                        act.type === 'task_done' ? 'bg-emerald-500/20 text-emerald-400' :
                        act.type === 'note_added' ? 'bg-blue-500/20 text-blue-400' :
                        act.type === 'email_received' ? 'bg-primary/20 text-primary' :
                        act.type === 'email_sent' ? 'bg-sky-500/20 text-sky-400' :
                        'bg-muted text-muted-foreground'
                      }`}>
                        {act.type === 'note_added' ? <FileText size={14} /> : 
                         act.type === 'stage_moved' ? <Briefcase size={14} /> :
                         act.type === 'task_done' ? <CheckCircle2 size={14} /> :
                         act.type === 'email_sent' ? <Send size={14} /> :
                         act.type === 'email_received' ? <Reply size={14} /> :
                         <Activity size={14} />}
                      </div>
                      <div className="flex-1 p-4 rounded-xl bg-card border border-border transition-all duration-300 group-hover:border-primary/40 group-hover:shadow-md">
                        <div className="flex justify-between items-start mb-1">
                          <div className="font-semibold text-sm text-foreground flex items-center flex-wrap gap-1">
                            <span className="text-foreground font-semibold">{act.actor}</span> 
                            <span className="text-muted-foreground font-normal text-xs">
                              {act.type === 'note_added' ? 'left a note' : 
                               act.type === 'stage_moved' ? 'moved deal to' : 
                               act.type === 'task_done' ? 'completed a task' :
                               act.type === 'created' ? 'created the deal' :
                               act.type === 'email_sent' ? 'sent an email' :
                               act.type === 'email_received' ? 'replied' : 'updated the deal'}
                            </span>
                            {act.type === 'email_received' && act.new_value && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-primary/15 text-primary ml-1">{act.new_value.replace(/_/g, ' ')}</span>
                            )}
                            {act.type === 'stage_moved' && act.new_value && getStageBadge(act.new_value)}
                          </div>
                          <span className="text-xs text-muted-foreground whitespace-nowrap" title={formatDateTime(act.created)}>
                            {relativeTime(act.created)}
                          </span>
                        </div>
                        {act.description && (
                          <p className="text-sm text-muted-foreground mt-2 whitespace-pre-wrap">
                            {act.description}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'tasks' && (
            <div className="surface rounded-xl border border-border p-6 shadow-sm">
              <form onSubmit={handleAddTask} className="flex items-center gap-3 mb-6">
                <input
                  type="text"
                  placeholder="What needs to be done?"
                  value={newTaskTitle}
                  onChange={e => setNewTaskTitle(e.target.value)}
                  className="flex-1 bg-background border border-border rounded-lg px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-primary text-foreground"
                />
                <input 
                  type="datetime-local"
                  value={newTaskDate}
                  onClick={(e) => { try { (e.target as HTMLInputElement).showPicker(); } catch(err) {} }} 
                  onChange={e => setNewTaskDate(e.target.value)}
                  className="bg-background border border-border rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary text-foreground [color-scheme:dark]"
                />
                <button 
                  type="submit" 
                  disabled={!newTaskTitle.trim()}
                  className={`px-4 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-all shadow-sm flex items-center gap-1.5 ${
                    newTaskTitle.trim()
                      ? 'bg-primary text-primary-foreground hover:bg-primary/90 shadow-primary/20 cursor-pointer active:scale-95'
                      : 'bg-muted text-muted-foreground border border-border cursor-not-allowed opacity-60'
                  }`}
                >
                  <Plus size={16} /> Add Task
                </button>
              </form>

              <div className="space-y-2">
                {tasks.length === 0 ? (
                  <div className="text-center p-8 text-muted-foreground text-sm">No tasks added yet.</div>
                ) : (
                  tasks.map(task => (
                    <div key={task.id} className="flex items-start gap-3 p-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-lg group transition-colors">
                      <button 
                        onClick={() => handleToggleTask(task.id, task.is_done)}
                        className={`mt-0.5 shrink-0 ${task.is_done ? 'text-emerald-500' : 'text-slate-300 hover:text-indigo-500 dark:text-slate-600'}`}
                      >
                        {task.is_done ? <CheckCircle2 size={20} /> : <Circle size={20} />}
                      </button>
                      
                      {editingTaskId === task.id ? (
                        <div className="flex-1 flex flex-col sm:flex-row gap-2 w-full">
                          <input
                            type="text"
                            value={editingTaskTitle}
                            onChange={(e) => setEditingTaskTitle(e.target.value)}
                            className="flex-1 bg-background border border-border rounded-lg px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary text-foreground"
                            autoFocus
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleEditTaskSubmit(task.id);
                              if (e.key === 'Escape') setEditingTaskId(null);
                            }}
                          />
                          <input
                            type="datetime-local"
                            value={editingTaskDate}
                            onChange={(e) => setEditingTaskDate(e.target.value)}
                            className="w-full sm:w-auto bg-background border border-border rounded-lg px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary text-foreground [color-scheme:dark]"
                          />
                          <div className="flex items-center gap-2">
                            <button 
                              onClick={() => handleEditTaskSubmit(task.id)}
                              className="px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-sm hover:bg-primary/90"
                            >
                              Save
                            </button>
                            <button 
                              onClick={() => setEditingTaskId(null)}
                              className="px-3 py-1.5 border border-border text-muted-foreground hover:bg-muted rounded-lg text-sm"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className={`text-sm ${task.is_done ? 'text-slate-400 line-through' : 'text-foreground'}`}>
                            {task.title}
                          </div>
                          <div className="flex items-center gap-3">
                            {task.due_date && (
                              <span className={`text-xs px-2 py-1 rounded-full whitespace-nowrap ${
                                task.is_done ? 'bg-emerald-500/15 text-emerald-600' :
                                new Date(task.due_date + (!task.due_date.endsWith('Z') ? 'Z' : '')) < new Date() ? 'bg-red-500/15 text-red-600' :
                                'bg-amber-500/15 text-amber-600'
                              }`}>
                                Due: {formatDateTime(task.due_date, { dateStyle: 'medium', timeStyle: 'short' })}
                              </span>
                            )}
                            <button 
                              onClick={() => {
                                setEditingTaskId(task.id);
                                setEditingTaskTitle(task.title);
                                if (task.due_date) {
                                  const d = new Date(task.due_date + (!task.due_date.endsWith('Z') ? 'Z' : ''));
                                  const pad = (n: number) => n.toString().padStart(2, '0');
                                  const dtLocal = `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
                                  setEditingTaskDate(dtLocal);
                                } else {
                                  setEditingTaskDate('');
                                }
                              }}
                              className="opacity-0 group-hover:opacity-100 p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted rounded transition-all"
                              title="Edit Task"
                            >
                              <Edit size={14} />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
        
        {/* Right Column (Sidebar) */}
        <div className="space-y-6">

          {/* Proposal */}
          {deal.proposal ? (
            <DealProposalCard proposal={deal.proposal} />
          ) : deal.stage === PROPOSAL_SENT_STAGE ? (
            <div className="surface rounded-xl border border-dashed border-amber-500/40 p-5 shadow-sm">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5"><FileText size={14} className="text-amber-400" /> Proposal</h3>
              <p className="mt-1.5 text-xs text-muted-foreground">No proposal is recorded for this deal yet.</p>
              <button onClick={handleOpenEdit} className="mt-3 text-xs font-semibold text-primary hover:underline">
                Add the proposal that was sent →
              </button>
            </div>
          ) : null}

          {/* Contact */}
          {(deal.contact_name || deal.contact_email || deal.contact_phone || address) && (
            <div className="surface rounded-xl border border-border p-5 shadow-sm">
              <h3 className="text-sm font-semibold text-foreground mb-3">Contact</h3>
              {deal.contact_name && <div className="text-sm font-semibold text-foreground">{deal.contact_name}</div>}
              <div className="mt-2 space-y-1.5 text-xs">
                {deal.contact_email && (
                  <div className="flex items-center gap-2 min-w-0 group/row">
                    <Mail size={13} className="text-muted-foreground shrink-0" />
                    <button onClick={() => copyToClipboard(deal.contact_email!, 'Email')} className="truncate text-muted-foreground hover:text-foreground text-left" title="Click to copy">
                      {deal.contact_email}
                    </button>
                    <Copy size={11} className="text-muted-foreground opacity-0 group-hover/row:opacity-100 transition-opacity shrink-0" />
                  </div>
                )}
                {deal.contact_phone && (
                  <div className="flex items-center gap-2 min-w-0 group/row">
                    <Phone size={13} className="text-muted-foreground shrink-0" />
                    <button onClick={() => copyToClipboard(deal.contact_phone!, 'Phone number')} className="truncate text-muted-foreground hover:text-foreground font-mono text-left" title="Click to copy">
                      {deal.contact_phone}
                    </button>
                    <Copy size={11} className="text-muted-foreground opacity-0 group-hover/row:opacity-100 transition-opacity shrink-0" />
                  </div>
                )}
                {address && (
                  <div className="flex items-start gap-2 min-w-0">
                    <MapPin size={13} className="text-muted-foreground shrink-0 mt-px" />
                    <span className="text-muted-foreground break-words">{address}</span>
                  </div>
                )}
              </div>
              {(deal.contact_email || deal.contact_phone) && (
                <div className="mt-4 flex gap-2">
                  {deal.contact_email && (
                    <a href={`mailto:${deal.contact_email}`} className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted hover:border-primary/40 transition-colors">
                      <Mail size={13} /> Email
                    </a>
                  )}
                  {deal.contact_phone && (
                    <a href={`tel:${deal.contact_phone.replace(/\s+/g, '')}`} className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted hover:border-primary/40 transition-colors">
                      <Phone size={13} /> Call
                    </a>
                  )}
                </div>
              )}
              {deal.lead_id && (
                <div className="mt-3 flex items-center gap-1.5 text-[11px] text-emerald-400">
                  <UserCheck size={12} /> Linked to a lead — email and history connected
                </div>
              )}
            </div>
          )}

          {/* Deal details — only what has a value */}
          <div className="surface rounded-xl border border-border p-5 shadow-sm">
            <h3 className="text-sm font-semibold text-foreground mb-3">Details</h3>
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Owner</span>
                <span className="flex items-center gap-1.5 text-foreground font-medium min-w-0">
                  <span className="w-5 h-5 rounded-full bg-primary/20 text-primary flex items-center justify-center text-[9px] font-bold shrink-0">{initials(deal.owner)}</span>
                  <span className="truncate">{deal.owner}</span>
                </span>
              </div>
              {closeInfo && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Expected close</span>
                  <span className={`text-right font-medium ${closeInfo.tone === 'overdue' ? 'text-rose-400' : closeInfo.tone === 'soon' ? 'text-amber-400' : 'text-foreground'}`}>
                    {closeInfo.date} <span className="opacity-70 font-normal">· {closeInfo.hint}</span>
                  </span>
                </div>
              )}
              {detailRows.map(row => (
                <div key={row.label} className="flex items-center justify-between gap-3 min-w-0">
                  <span className="text-muted-foreground shrink-0">{row.label}</span>
                  {row.href ? (
                    <a href={row.href} target="_blank" rel="noopener noreferrer" className="truncate text-primary hover:underline text-right" title={deal.source}>{row.value}</a>
                  ) : (
                    <span className="truncate text-foreground text-right" title={row.value}>{row.value}</span>
                  )}
                </div>
              ))}
              <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-border text-[11px] text-muted-foreground">
                <span>Created</span>
                <span title={formatDateTime(deal.created)}>{relativeTime(deal.created)}</span>
              </div>
            </div>
          </div>

        </div>
      </div>

      {/* Edit Modal (Side Panel) */}
      {isEditModalOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm transition-opacity">
          <div className="bg-background w-full max-w-2xl h-full shadow-2xl flex flex-col overflow-hidden border-l border-border animate-in slide-in-from-right duration-200">
            <div className="flex items-center justify-between p-4 border-b border-border">
              <h2 className="text-lg font-bold text-foreground">Edit Deal</h2>
              <button 
                onClick={closeEdit}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded-lg transition-colors"
              >
                <X size={20} />
              </button>
            </div>
            
            <div className="p-6 overflow-y-auto custom-scrollbar flex-1">
              <form id="edit-deal-form" onSubmit={handleSaveEdit} className="space-y-6">

        
        {/* POC Contact Details & Core Info */}
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">POC Contact Details</h3>
          
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Contact Name</label>
              <input 
                type="text" 
                name="contact_name"
                value={(editForm as any).contact_name || ''}
                onChange={handleChange}
                placeholder="John Doe"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Contact Mobile Number</label>
              <input 
                type="text" 
                name="contact_phone"
                value={(editForm as any).contact_phone || ''}
                onChange={handleChange}
                placeholder="+91 9876543210"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Contact Email</label>
              <input 
                type="email" 
                name="contact_email"
                value={(editForm as any).contact_email || ''}
                onChange={handleChange}
                placeholder="john@example.com"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Deal Title *</label>
              <input 
                required
                type="text" 
                name="title"
                value={(editForm as any).title || ''}
                onChange={handleChange}
                placeholder="e.g. Acme Corp Enterprise License"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Company</label>
              <input 
                type="text" 
                name="company"
                value={(editForm as any).company || ''}
                onChange={handleChange}
                placeholder="Company Name"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Pipeline Stage</label>
              <select 
                name="stage"
                value={(editForm as any).stage || ''}
                onChange={handleChange}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              >
                {stages.map(s => (
                  <option key={s.slug} value={s.slug}>{s.name}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
        
        {/* Financials */}
        <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-border">
          <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">Financials & Timing</h3>
          
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Deal Amount</label>
              {proposalEditor.amount != null ? (
                <CommercialAmountField total={proposalEditor.amount} />
              ) : (
                <div className="flex">
                  <div className="bg-muted border border-border rounded-l-md px-3 py-2 text-sm text-muted-foreground flex items-center justify-center w-20">
                    INR (₹)
                  </div>
                  <input 
                    type="number" 
                    name="amount"
                    value={(editForm as any).amount || ''}
                    onChange={handleChange}
                    placeholder="0.00"
                    className="flex-1 rounded-r-md border border-l-0 border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Expected Close</label>
              <input 
                type="date"
                onClick={(e) => { try { (e.target as HTMLInputElement).showPicker(); } catch(err) {} }} 
                name="expected_close_date"
                value={(editForm as any).expected_close_date || ''}
                onChange={handleChange}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>
          
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Priority</label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleChange({ target: { name: 'priority', value: 'low' } } as any)}
                  className={`flex-1 py-2 text-[10px] uppercase tracking-wider font-bold rounded-md border transition-all ${
                    (editForm as any).priority === 'low' ? 'bg-slate-500/20 border-slate-500/50 text-slate-300 ring-1 ring-slate-500/50' : 'bg-transparent border-border text-muted-foreground hover:bg-slate-500/10 hover:text-slate-300'
                  }`}
                >
                  Low
                </button>
                <button
                  type="button"
                  onClick={() => handleChange({ target: { name: 'priority', value: 'medium' } } as any)}
                  className={`flex-1 py-2 text-[10px] uppercase tracking-wider font-bold rounded-md border transition-all ${
                    (editForm as any).priority === 'medium' ? 'bg-amber-500/20 border-amber-500/50 text-amber-400 ring-1 ring-amber-500/50' : 'bg-transparent border-border text-muted-foreground hover:bg-amber-500/10 hover:text-amber-400'
                  }`}
                >
                  Medium
                </button>
                <button
                  type="button"
                  onClick={() => handleChange({ target: { name: 'priority', value: 'high' } } as any)}
                  className={`flex-1 py-2 text-[10px] uppercase tracking-wider font-bold rounded-md border transition-all ${
                    (editForm as any).priority === 'high' ? 'bg-red-500/20 border-red-500/50 text-red-400 ring-1 ring-red-500/50' : 'bg-transparent border-border text-muted-foreground hover:bg-red-500/10 hover:text-red-400'
                  }`}
                >
                  High
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Source</label>
              <DynamicSelect 
                name="source"
                value={(editForm as any).source || ''}
                onChange={handleChange}
                placeholder="Select Source..."
                defaultOptions={['Inbound Website', 'Cold Outreach', 'Referral', 'Event/Conference', 'Other']}
                storageKey="source"
              />
            </div>
          </div>
        </div>
        

        {deal && (
          <DealProposalEditor editor={proposalEditor} dealId={deal.id} form={editForm} setForm={setEditForm} />
        )}

        {/* Extended Fields */}
        <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-border">
          <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">Extended Information</h3>
          
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Industry</label>
              <DynamicSelect 
                name="industry"
                value={(editForm as any).industry || ''}
                onChange={handleChange}
                placeholder="Select Industry..."
                defaultOptions={['Technology', 'Retail', 'Healthcare', 'Finance', 'Manufacturing', 'Services']}
                storageKey="industry"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Client Type</label>
              <DynamicSelect 
                name="client_type"
                value={(editForm as any).client_type || ''}
                onChange={handleChange}
                placeholder="Select Client Type..."
                defaultOptions={['New', 'Existing', 'Partner']}
                storageKey="client_type"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Known Competitor(s)</label>
              <input 
                type="text" 
                name="competitors"
                value={(editForm as any).competitors || ''}
                onChange={handleChange}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Deployment Target</label>
              <input 
                type="date"
                onClick={(e) => { try { (e.target as HTMLInputElement).showPicker(); } catch(err) {} }} 
                name="deployment_target"
                value={(editForm as any).deployment_target || ''}
                onChange={handleChange}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary [color-scheme:dark]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Project Start Date</label>
              <input 
                type="date"
                onClick={(e) => { try { (e.target as HTMLInputElement).showPicker(); } catch(err) {} }} 
                name="project_start_date"
                value={(editForm as any).project_start_date || ''}
                onChange={handleChange}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary [color-scheme:dark]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Subscription Start Date</label>
              <input 
                type="date"
                onClick={(e) => { try { (e.target as HTMLInputElement).showPicker(); } catch(err) {} }} 
                name="subscription_start_date"
                value={(editForm as any).subscription_start_date || ''}
                onChange={handleChange}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary [color-scheme:dark]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Subscription End Date</label>
              <input 
                type="date"
                onClick={(e) => { try { (e.target as HTMLInputElement).showPicker(); } catch(err) {} }} 
                name="subscription_end_date"
                value={(editForm as any).subscription_end_date || ''}
                onChange={handleChange}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary [color-scheme:dark]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Status</label>
              <div className="flex items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => handleChange({ target: { name: 'health', value: 'green' } } as any)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-all border ${
                    (editForm as any).health === 'green'
                      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/50 shadow-sm ring-1 ring-emerald-500/30'
                      : 'bg-muted/40 text-muted-foreground border-border hover:bg-muted'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-500"></span> Green
                </button>
                <button
                  type="button"
                  onClick={() => handleChange({ target: { name: 'health', value: 'yellow' } } as any)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-all border ${
                    (editForm as any).health === 'yellow'
                      ? 'bg-amber-500/20 text-amber-400 border-amber-500/50 shadow-sm ring-1 ring-amber-500/30'
                      : 'bg-muted/40 text-muted-foreground border-border hover:bg-muted'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-amber-400"></span> Yellow
                </button>
                <button
                  type="button"
                  onClick={() => handleChange({ target: { name: 'health', value: 'red' } } as any)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-all border ${
                    (editForm as any).health === 'red'
                      ? 'bg-red-500/20 text-red-400 border-red-500/50 shadow-sm ring-1 ring-red-500/30'
                      : 'bg-muted/40 text-muted-foreground border-border hover:bg-muted'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-red-500"></span> Red
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Tags</label>
              <DynamicSelect 
                name="tags"
                value={(editForm as any).tags || ''}
                onChange={handleChange}
                placeholder="Select Tag..."
                defaultOptions={['Hot', 'Warm', 'Cold', 'High Priority', 'Follow-up']}
                storageKey="tags"
              />
            </div>
          </div>
        </div>

        {/* Address Info */}
        <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-border">
          <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">Address Fields</h3>
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-muted-foreground mb-1">Address</label>
              <input 
                type="text" 
                name="address"
                value={(editForm as any).address || ''}
                onChange={handleChange}
                placeholder="Street address, P.O. box, building, etc."
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium text-muted-foreground mb-1">Address line 2</label>
              <input 
                type="text" 
                name="address2"
                value={(editForm as any).address2 || ''}
                onChange={handleChange}
                placeholder="Apartment, suite, unit, floor, etc."
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Country</label>
              <input 
                type="text" 
                name="country"
                value={(editForm as any).country || ''}
                onChange={handleChange}
                placeholder="Country (e.g. India)"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">State</label>
              <input 
                type="text" 
                name="state"
                value={(editForm as any).state || ''}
                onChange={handleChange}
                placeholder="State (e.g. Maharashtra)"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">City</label>
              <input 
                type="text" 
                name="city"
                value={(editForm as any).city || ''}
                onChange={handleChange}
                placeholder="City (e.g. Mumbai)"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Postal code (6 digits)</label>
              <input 
                type="text"
                inputMode="numeric"
                maxLength={6}
                name="postal_code"
                value={(editForm as any).postal_code || ''}
                onChange={handleChange}
                placeholder="6-digit PIN Code (e.g. 400001)"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
              />
            </div>
          </div>
        </div>
        
        {/* Notes */}
        <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-border">
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Initial Notes (Optional)</label>
            <textarea 
              name="notes"
              value={(editForm as any).notes || ''}
              onChange={handleChange}
              placeholder="Any context or background for this deal..."
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary min-h-[100px] resize-y"
            ></textarea>
          </div>
        </div>
        
        
              </form>
            </div>
            
            <div className="p-4 border-t border-border flex justify-end gap-3 bg-background shrink-0">
              <button 
                type="button" 
                onClick={closeEdit}
                className="px-4 py-2 text-sm font-medium rounded-md border border-border text-muted-foreground hover:bg-muted transition-colors"
              >
                Cancel
              </button>
              <button 
                type="submit" 
                form="edit-deal-form"
                disabled={isSaving}
                className="button-primary px-4 py-2 text-sm font-medium rounded-md transition-colors disabled:opacity-50 flex items-center gap-2"
              >
                {isSaving ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div> : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Loss Reason Prompt Modal */}
      {lossPromptOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
          <div className="bg-card border border-border w-full max-w-md rounded-xl shadow-2xl overflow-hidden flex flex-col">
            <div className="p-4 border-b border-border flex justify-between items-center bg-muted/30">
              <h2 className="text-lg font-semibold text-foreground">Mark Deal as Lost</h2>
              <button onClick={() => {
                setLossPromptOpen(false);
                setLossReason('');
                // The select will reset to the original stage automatically since we didn't update state
              }} className="text-muted-foreground hover:text-foreground">
                <X size={20} />
              </button>
            </div>
            <div className="p-5">
              <label className="block text-sm font-medium text-foreground mb-2">Why was this deal lost?</label>
              <textarea 
                value={lossReason}
                onChange={e => setLossReason(e.target.value)}
                placeholder="e.g. Price too high, chose competitor, ghosted..."
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-red-500/50 min-h-[100px]"
                autoFocus
              />
            </div>
            <div className="p-4 border-t border-border bg-muted/30 flex justify-end gap-3">
              <button 
                onClick={() => {
                  setLossPromptOpen(false);
                  setLossReason('');
                }}
                className="px-4 py-2 rounded-lg text-sm transition-colors border border-border hover:bg-muted font-medium text-foreground"
              >
                Cancel
              </button>
              <button 
                onClick={handleLostSubmit}
                disabled={!lossReason.trim()}
                className="px-5 py-2 rounded-lg text-sm transition-colors shadow-sm font-medium bg-red-600 hover:bg-red-700 text-white disabled:opacity-50"
              >
                Confirm Lost
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PipelineDetail;
