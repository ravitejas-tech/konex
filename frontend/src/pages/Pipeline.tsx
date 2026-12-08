import React, { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd';
import { 
  Plus, List as ListIcon, Kanban, 
  MoreVertical, ChevronDown, Check, X, ChevronLeft, ChevronRight, Edit, Clock,
  Tag, Megaphone, FileText, Layers, Briefcase,
} from 'lucide-react';
import { PipelineItem, PipelineStage } from '../types/pipeline';
import pipelineApi from '../api/pipeline';
import { LEAD_TAG_OPTIONS } from '../constants/leadTags';
import toast from 'react-hot-toast';
import DynamicSelect from '../components/DynamicSelect';
import Papa from 'papaparse';
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import { formatDateTime } from '../utils/date';
import { CommercialAmountField } from '../components/DealProposalSection';
import DealProposalEditor from '../components/DealProposalEditor';
import { useDealProposalEditor } from '../lib/useDealProposalEditor';
import PipelineSummaryBar from '../components/PipelineSummaryBar';
import DealCard from '../components/DealCard';
import { moneyTone, MONEY_PILL, MONEY_BADGE } from '../lib/dealCard';
import { pipelineSummary, columnStats, orderStageDeals } from '../lib/pipelineStats';
import { PROPOSAL_REQUEST_STAGE } from '../lib/dealProposal';
import ColumnTotalBadge from '../components/ColumnTotalBadge';
import HoverTooltip from '../components/HoverTooltip';
import SourcePill from '../components/SourcePill';
import ProposalPromptModal from '../components/ProposalPromptModal';

const formatCurrency = (amount: number, currency: string) => {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(amount);
};

// Removed static BULK_UPDATE_FIELDS

// Custom Checkbox Component
const CustomCheckbox = ({ checked, onChange }: { checked: boolean, onChange: () => void }) => (
  <button 
    onClick={(e) => { e.stopPropagation(); onChange(); }}
    className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
      checked ? 'bg-primary text-primary-foreground border-blue-500 text-foreground' : 'border-primary/50 bg-transparent'
    }`}
  >
    {checked && <Check size={12} strokeWidth={3} />}
  </button>
);

const Pipeline: React.FC = () => {
  const navigate = useNavigate();
  const [view, setView] = useState<'board' | 'list'>(() => {
    const saved = localStorage.getItem('scoutr_deals_view');
    return (saved === 'board' || saved === 'list') ? saved : 'list';
  });

  useEffect(() => {
    localStorage.setItem('scoutr_deals_view', view);
  }, [view]);

  const [deals, setDeals] = useState<PipelineItem[]>([]);
  const [stages, setStages] = useState<PipelineStage[]>([]);
  const [loading, setLoading] = useState(true);
  const [search] = useState('');
  
  // Filtering
  const [activeFilter, setActiveFilterState] = useState<string>(() => {
    const saved = localStorage.getItem('scoutr_deals_active_filter');
    return saved || 'All deals';
  });
  const setActiveFilter = (filter: string) => {
    setActiveFilterState(filter);
    localStorage.setItem('scoutr_deals_active_filter', filter);
  };
  const [isFilterMenuOpen, setIsFilterMenuOpen] = useState(false);
  
  // Section Filter: Outreach vs Proposals
  const [sectionFilter, setSectionFilterState] = useState<'all' | 'outreach' | 'proposals'>(() => {
    const saved = localStorage.getItem('scoutr_deals_section');
    return (saved === 'outreach' || saved === 'proposals' || saved === 'all') ? saved : 'all';
  });
  const setSectionFilter = (section: 'all' | 'outreach' | 'proposals') => {
    setSectionFilterState(section);
    localStorage.setItem('scoutr_deals_section', section);
  };

  const [selectedTagFilter, setSelectedTagFilterState] = useState<string>(() => {
    const saved = localStorage.getItem('scoutr_deals_tag_filter');
    return saved || 'all';
  });
  const setSelectedTagFilter = (tag: string) => {
    setSelectedTagFilterState(tag);
    localStorage.setItem('scoutr_deals_tag_filter', tag);
  };

  const [proposalPrompt, setProposalPrompt] = useState<PipelineItem | null>(null);
  const [proposalSourceStage, setProposalSourceStage] = useState<string>('');

  const OUTREACH_SLUGS = React.useMemo(() => ['lead', 'qualified', 'contacted', 'demo_scheduled', 'scheduled'], []);
  const PROPOSAL_SLUGS = React.useMemo(() => ['proposal_request', 'proposal_sent', 'negotiation', 'won', 'lost'], []);

  const displayedStages = React.useMemo(() => {
    if (sectionFilter === 'outreach') {
      return stages.filter(s => OUTREACH_SLUGS.includes(s.slug.toLowerCase()));
    }
    if (sectionFilter === 'proposals') {
      return stages.filter(s => PROPOSAL_SLUGS.includes(s.slug.toLowerCase()));
    }
    return stages;
  }, [stages, sectionFilter, OUTREACH_SLUGS, PROPOSAL_SLUGS]);

  // Tag / Priority filter — the summary chips count these, so their numbers stay put while one is selected
  const tagFilteredDeals = React.useMemo(() => {
    if (selectedTagFilter === 'all') return deals;
    const filterLower = selectedTagFilter.toLowerCase();
    return deals.filter(deal =>
      (deal.tags || '').toLowerCase().includes(filterLower) || (deal.priority || '').toLowerCase().includes(filterLower)
    );
  }, [deals, selectedTagFilter]);

  const filteredDeals = React.useMemo(() => {
    return tagFilteredDeals.filter(deal => {
      // Stage filter
      if (activeFilter === 'Open deals' && (deal.stage === 'won' || deal.stage === 'lost')) return false;
      if (activeFilter === 'Won deals' && deal.stage !== 'won') return false;
      if (activeFilter === 'Lost deals' && deal.stage !== 'lost') return false;
      return true;
    });
  }, [tagFilteredDeals, activeFilter]);

  const summary = React.useMemo(() => pipelineSummary(tagFilteredDeals, stages), [tagFilteredDeals, stages]);


  
  // Selection
  const [selectedDeals, setSelectedDeals] = useState<Set<string>>(new Set());
  
  // Slide out edit panel
  const [editingDealId, setEditingDealId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<PipelineItem>>({});
  const editingDeal = deals.find(d => d.id === editingDealId) || null;
  // Proposal & commercial details of the deal being edited (shared with the deal page)
  const proposalEditor = useDealProposalEditor(editingDeal);
  // Proposal of the deal being edited (Proposal Sent): saved record + what the form holds
  const [isSaving, setIsSaving] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);

  // Dynamically generate bulk fields based on the first deal object
  const dynamicBulkFields = React.useMemo(() => {
    if (!deals || deals.length === 0) return [];
    
    // Extract all keys from the deal object and filter out internal/system fields
    const keys = Object.keys(deals[0]).filter(k => 
      !['id', 'created', 'updated', 'deleted_at', 'lead_id', 'currency', 'loss_reason', 'loss_notes', 'closed_at'].includes(k)
    );
    
    return keys.map(k => {
      let type = 'text';
      if (k.includes('date') || k === 'deployment_target') type = 'date';
      else if (k === 'amount' || k === 'win_probability' || k === 'mrr') type = 'number';
      else if (['stage', 'priority', 'health', 'source', 'client_type'].includes(k)) type = 'select';
      
      return {
        value: k,
        label: k.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' '),
        type,
        // Extract existing unique values from current deals for select dropdowns
        options: type === 'select' && k !== 'stage' 
          ? Array.from(new Set(deals.map(d => d[k as keyof PipelineItem]).filter(Boolean)))
          : undefined
      };
    });
  }, [deals]);

  // Bulk Update State
  const [isBulkUpdateModalOpen, setIsBulkUpdateModalOpen] = useState(false);
  const [bulkUpdateField, setBulkUpdateField] = useState<string | null>(null);
  const [bulkUpdateValue, setBulkUpdateValue] = useState<any>('');
  
  const [lossPrompt, setLossPrompt] = useState<{ dealId: string; sourceStage: string; destStage: string } | null>(null);
  const [lossReason, setLossReason] = useState('');

  const handleBulkUpdate = async () => {
    if (!bulkUpdateField || !selectedDeals.size) return;
    setIsSaving(true);
    try {
      const promises = Array.from(selectedDeals).map(id => {
        let val = bulkUpdateValue;
        if (bulkUpdateField === 'amount' && val) val = parseFloat(val);
        if ((bulkUpdateField.includes('date') || bulkUpdateField === 'deployment_target') && val) {
          val = new Date(val).toISOString();
        }
        return pipelineApi.patch(`/pipeline/${id}`, { [bulkUpdateField]: val });
      });
      
      await Promise.all(promises);
      toast.success('Deals updated successfully');
      setSelectedDeals(new Set());
      setIsBulkUpdateModalOpen(false);
      setBulkUpdateField(null);
      setBulkUpdateValue('');
      fetchDeals();
    } catch (err) {
      toast.error('Failed to update deals');
    } finally {
      setIsSaving(false);
    }
  };

  // Kanban collapse state
  const [collapsedStages, setCollapsedStages] = useState<Set<string>>(new Set());
  // Columns whose cards are shown highest amount first (toggled from the column total)
  const [amountSortedStages, setAmountSortedStages] = useState<Set<string>>(new Set());
  const toggleAmountSort = (slug: string) => {
    setAmountSortedStages(prev => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug); else next.add(slug);
      return next;
    });
  };
  const toggleStage = (slug: string) => {
    setCollapsedStages(prev => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  const fetchStages = async () => {
    try {
      const { data } = await pipelineApi.get('/pipeline/stages');
      setStages(data);
    } catch (err) {
      toast.error('Failed to load deal stages');
    }
  };

  const fetchDeals = async () => {
    try {
      const params: any = {};
      if (search.trim()) params.search = search;
      const { data } = await pipelineApi.get('/pipeline/', { params });
      setDeals(data.items);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStages().then(fetchDeals);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchDeals();
    }, 500);
    return () => clearTimeout(timer);
  }, [search]);

  const handleDragEnd = async (result: DropResult) => {
    if (!result.destination) return;
    const sourceStage = result.source.droppableId;
    const destStage = result.destination.droppableId;
    if (sourceStage === destStage) return;
    
    const dealId = result.draggableId;
    
    // Optimistic update
    const isLost = destStage === 'lost' || destStage === 'closed_lost';
    const isWon = destStage === 'won' || destStage === 'closed_won';
    setDeals(prev => prev.map(d => d.id === dealId ? {
      ...d,
      stage: destStage,
      ...(isLost ? { health: 'red' } : isWon ? { health: 'green', loss_reason: undefined, loss_notes: undefined } : { loss_reason: undefined, loss_notes: undefined })
    } : d));
    
    if (destStage === 'lost' || destStage === 'closed_lost') {
      setLossPrompt({ dealId, sourceStage, destStage });
      return;
    }
    
    try {
      await pipelineApi.patch(`/pipeline/${dealId}/stage`, { stage: destStage });
      toast.success('Stage updated');
      if (destStage === PROPOSAL_REQUEST_STAGE) {
        const movedDeal = deals.find(d => d.id === dealId);
        if (movedDeal) {
          setProposalPrompt(movedDeal);
          setProposalSourceStage(sourceStage);
        }
      }
      fetchDeals();
    } catch (err) {
      toast.error('Failed to update stage');
      fetchDeals(); 
    }
  };

  const handleLostSubmit = async () => {
    if (!lossPrompt || !lossReason.trim()) return;
    try {
      await pipelineApi.patch(`/pipeline/${lossPrompt.dealId}/close`, { status: 'lost', loss_reason: lossReason });
      toast.success('Deal marked as lost');
      setDeals(prev => prev.map(d => d.id === lossPrompt.dealId ? { ...d, stage: 'lost', health: 'red' } : d));
      setLossPrompt(null);
      setLossReason('');
      fetchDeals();
    } catch (err) {
      toast.error('Failed to mark as lost');
      setDeals(prev => prev.map(d => d.id === lossPrompt.dealId ? { ...d, stage: lossPrompt.sourceStage } : d));
      setLossPrompt(null);
      setLossReason('');
    }
  };

  const toggleSelection = (id: string) => {
    const newSet = new Set(selectedDeals);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setSelectedDeals(newSet);
  };
  
  const toggleAll = () => {
    if (selectedDeals.size === filteredDeals.length) setSelectedDeals(new Set());
    else setSelectedDeals(new Set(filteredDeals.map(d => d.id)));
  };

  const getHealthDot = (health: string, stage?: string) => {
    const isLost = stage === 'lost' || stage === 'closed_lost';
    const isWon = stage === 'won' || stage === 'closed_won';
    const effectiveHealth = isLost ? 'red' : isWon ? 'green' : health;
    const color = effectiveHealth === 'green' ? 'bg-emerald-500' : effectiveHealth === 'yellow' ? 'bg-amber-400' : 'bg-destructive';
    return (
      <div className="flex items-center gap-1.5">
        <div className={`w-2 h-2 rounded-full ${color}`}></div>
        <span className="capitalize">{effectiveHealth}</span>
      </div>
    );
  };

  // Edit Panel Logic
  const openEditPanel = (deal: PipelineItem, e: React.MouseEvent) => {
    e.stopPropagation(); // prevent navigation
    setEditForm({
      title: deal.title,
      lead_id: deal.lead_id,
      company: deal.company,
      contact_name: deal.contact_name,
      contact_email: deal.contact_email,
      contact_phone: deal.contact_phone,
      amount: deal.amount,
      expected_close_date: deal.expected_close_date ? new Date(deal.expected_close_date).toISOString().split('T')[0] as any : '',
      stage: deal.stage,
      owner: deal.owner,
      source: deal.source,
      industry: deal.industry,
      client_type: deal.client_type,
      competitors: deal.competitors,
      deployment_target: deal.deployment_target ? new Date(deal.deployment_target).toISOString().split('T')[0] as any : '',
      project_start_date: deal.project_start_date ? new Date(deal.project_start_date).toISOString().split('T')[0] as any : '',
      subscription_start_date: deal.subscription_start_date ? new Date(deal.subscription_start_date).toISOString().split('T')[0] as any : '',
      subscription_end_date: deal.subscription_end_date ? new Date(deal.subscription_end_date).toISOString().split('T')[0] as any : '',
      address: deal.address,
      address2: deal.address2,
      city: deal.city,
      state: deal.state,
      postal_code: deal.postal_code,
      country: deal.country,
      health: deal.health,
      tags: deal.tags
    });
    setEditingDealId(deal.id);
    // Added before the PDF filled the deal's company: take it from the proposal (saved on Save)
    proposalEditor.load(deal, (company) => setEditForm(prev => (prev.company?.trim() ? prev : { ...prev, company })));
  };

  const closeEditPanel = () => {
    proposalEditor.release();
    setEditingDealId(null);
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

    setEditForm({ ...editForm, [name]: value as any });
  };

  const saveDeal = async () => {
    if (!editingDealId) return;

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
      await pipelineApi.patch(`/pipeline/${editingDealId}`, payload);
      const proposalSaved = await proposalEditor.save(editingDealId);
      fetchDeals();
      // Proposal rejected (e.g. number taken) — nothing of it was saved; keep the panel open to fix it
      if (!proposalSaved) return;
      toast.success('Deal updated');
      closeEditPanel();
    } catch (err) {
      toast.error('Update failed');
    } finally {
      setIsSaving(false);
    }
  };

  const copyToClipboard = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copied`);
    } catch {
      toast.error(`Could not copy the ${what.toLowerCase()}`);
    }
  };

  const handleExportCSV = () => {
    const csv = Papa.unparse(deals.map(d => ({
      Title: d.title,
      Company: d.company || '',
      Amount: d.amount || 0,
      Currency: d.currency || 'INR',
      Stage: d.stage || '',
      Owner: d.owner || '',
      Health: d.health || '',
      Priority: d.priority || '',
      ExpectedClose: d.expected_close_date ? new Date(d.expected_close_date).toLocaleDateString() : ''
    })));
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `deals_export_${new Date().getTime()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setIsMoreMenuOpen(false);
  };

  const handleExportPDF = () => {
    const doc = new jsPDF();
    const tableData = deals.map(d => [
      d.title,
      d.company || '-',
      formatCurrency(d.amount || 0, d.currency || 'INR'),
      d.stage,
      d.owner || '-',
      d.expected_close_date ? new Date(d.expected_close_date).toLocaleDateString() : '-'
    ]);
    
    (doc as any).autoTable({
      head: [['Deal Name', 'Company', 'Amount', 'Stage', 'Owner', 'Expected Close']],
      body: tableData,
    });
    
    doc.save(`deals_export_${new Date().getTime()}.pdf`);
    setIsMoreMenuOpen(false);
  };

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleImportCSV = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    setIsMoreMenuOpen(false);
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        try {
          setIsSaving(true);
          const promises = results.data.map((row: any) => {
            return pipelineApi.post('/pipeline', {
              title: row.Title || row.title || 'Imported Deal',
              company: row.Company || row.company || null,
              amount: parseFloat(row.Amount || row.amount || '0'),
              stage: row.Stage || row.stage || 'lead',
              owner: row.Owner || row.owner || null
            });
          });
          await Promise.all(promises);
          toast.success(`Successfully imported ${results.data.length} deals`);
          fetchDeals();
        } catch (err) {
          toast.error('Failed to import deals. Check CSV format.');
        } finally {
          setIsSaving(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      }
    });
  };

  return (
    <div className="flex flex-col h-[calc(100vh-64px)] bg-background text-foreground font-sans overflow-hidden">
      
      {/* Hidden File Input for Import */}
      <input type="file" accept=".csv" ref={fileInputRef} onChange={handleImportCSV} className="hidden" />

      {/* Top Header Match */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-card">
        <div className="flex items-center gap-6">
          <div className="relative">
            <div 
              className="flex items-center gap-2 cursor-pointer group transition-colors"
              onClick={() => setIsFilterMenuOpen(!isFilterMenuOpen)}
            >
              <span className="font-semibold text-foreground group-hover:text-primary transition-colors">{activeFilter}</span>
              <span className="flex items-center justify-center bg-muted group-hover:bg-primary/10 text-muted-foreground group-hover:text-primary transition-colors text-[10px] font-bold h-5 px-2 rounded-full ring-1 ring-border/50">
                {filteredDeals.length}
              </span>
              <ChevronDown size={14} className={`text-muted-foreground transition-transform ${isFilterMenuOpen ? 'rotate-180' : ''}`} />
            </div>
            
            {isFilterMenuOpen && (
              <div className="absolute top-full left-0 mt-2 w-48 bg-card border border-border rounded-md shadow-lg py-1 z-50">
                {['All deals', 'Open deals', 'Won deals', 'Lost deals'].map(filter => (
                  <button
                    key={filter}
                    className={`w-full text-left px-4 py-2 text-sm hover:bg-muted ${activeFilter === filter ? 'text-primary font-medium' : 'text-foreground'}`}
                    onClick={() => {
                      setActiveFilter(filter);
                      setIsFilterMenuOpen(false);
                    }}
                  >
                    {filter}
                  </button>
                ))}
              </div>
            )}
          </div>
          
          <div className="flex bg-input rounded-md p-1 border border-border">
            <button 
              onClick={() => setView('list')}
              className={`flex items-center gap-2 px-3 py-1 text-sm rounded ${view === 'list' ? 'bg-muted text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <ListIcon size={14} /> List view
            </button>
            <button 
              onClick={() => setView('board')}
              className={`flex items-center gap-2 px-3 py-1 text-sm rounded ${view === 'board' ? 'bg-muted text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <Kanban size={14} /> Kanban
            </button>
          </div>

          {/* Section Filter Switcher: Outreach vs Proposals (Kanban board view only) */}
          {view === 'board' && (
            <div className="flex bg-input rounded-md p-1 border border-border text-xs font-semibold">
              <button 
                onClick={() => setSectionFilter('all')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded transition-colors ${sectionFilter === 'all' ? 'bg-muted text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <Layers size={13} /> All Stages
              </button>
              <button 
                onClick={() => setSectionFilter('outreach')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded transition-colors ${sectionFilter === 'outreach' ? 'bg-blue-500/20 text-blue-400 font-bold shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <Megaphone size={13} className="text-blue-400" /> Outreach
              </button>
              <button 
                onClick={() => setSectionFilter('proposals')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded transition-colors ${sectionFilter === 'proposals' ? 'bg-amber-500/20 text-amber-400 font-bold shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <FileText size={13} className="text-amber-400" /> Proposals
              </button>
            </div>
          )}

          {/* Tag Quick Filter */}
          <div className="flex items-center gap-1.5 bg-input rounded-md px-2 py-1 border border-border text-xs font-semibold">
            <Tag size={13} className="text-muted-foreground shrink-0" />
            <select
              value={selectedTagFilter}
              onChange={(e) => setSelectedTagFilter(e.target.value)}
              className="bg-transparent text-xs text-foreground focus:outline-none cursor-pointer pr-1"
            >
              <option value="all" className="bg-card text-foreground">All Tags</option>
              {LEAD_TAG_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value.toLowerCase()} className="bg-card text-foreground">
                  {opt.filterLabel}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-4">

          <div className="flex items-stretch rounded-md bg-primary text-primary-foreground">
            <button 
              onClick={() => navigate('/pipeline/new')}
              className="px-4 py-1.5 text-sm font-medium flex items-center gap-2 hover:brightness-110 transition-colors rounded-l-md"
            >
              <Plus size={16} /> Add new
            </button>
            <div className="w-px bg-black/20 my-1.5"></div>
            <div className="relative">
              <button 
                onClick={() => setIsMoreMenuOpen(!isMoreMenuOpen)}
                className="px-2 py-1.5 hover:brightness-110 transition-colors rounded-r-md h-full flex items-center justify-center"
              >
                <MoreVertical size={16} />
              </button>
              {isMoreMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setIsMoreMenuOpen(false)}></div>
                  <div className="absolute right-0 top-full mt-2 bg-card border border-border rounded-lg shadow-xl py-1 w-48 z-50 overflow-hidden">
                    <button className="w-full text-left px-4 py-2 text-sm text-foreground hover:bg-muted transition-colors flex items-center gap-2" onClick={handleExportCSV}>
                      Export as CSV
                    </button>
                    <button className="w-full text-left px-4 py-2 text-sm text-foreground hover:bg-muted transition-colors flex items-center gap-2" onClick={handleExportPDF}>
                      Export as PDF
                    </button>
                    <div className="h-px bg-border my-1"></div>
                    <button className="w-full text-left px-4 py-2 text-sm text-foreground hover:bg-muted transition-colors flex items-center gap-2" onClick={() => fileInputRef.current?.click()}>
                      Import Deals
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>



      {/* Executive Summary Bar */}
      <div className="px-6 py-3 border-b border-border bg-card flex items-center justify-between text-sm flex-wrap gap-4 shadow-sm">
        <PipelineSummaryBar summary={summary} activeFilter={activeFilter} onFilter={setActiveFilter} />
        
        {selectedDeals.size > 0 ? (
          <div className="flex items-center gap-4 text-xs font-medium">
            <span className="text-foreground">{selectedDeals.size} selected:</span>
            <button 
              onClick={() => setIsBulkUpdateModalOpen(true)}
              className="hover:text-foreground flex items-center gap-1.5"
            >
              <Edit size={12}/> Bulk Update
            </button>
            <button className="hover:text-foreground flex items-center gap-1.5"><Check size={12}/> Add task</button>
          </div>
        ) : (
          <div className="text-xs text-muted-foreground">{filteredDeals.length} matches out of {deals.length} total deals</div>
        )}
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-hidden relative">
        {loading ? (
          <div className="h-full flex items-center justify-center">
            <div className="animate-spin w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full"></div>
          </div>
        ) : view === 'list' ? (
          <div className="h-full overflow-auto custom-scrollbar-dark p-4">
            <table className="w-full text-left border-collapse whitespace-nowrap text-sm">
              <thead>
                <tr className="text-muted-foreground border-b border-border">
                  <th className="py-3 px-3 w-10 text-center">
                    <CustomCheckbox checked={selectedDeals.size === filteredDeals.length && filteredDeals.length > 0} onChange={toggleAll} />
                  </th>
                  <th className="py-2 px-3 font-semibold tracking-wide uppercase text-[11px]">Deal Name</th>
                  <th className="py-2 px-3 font-semibold tracking-wide uppercase text-[11px]">Company</th>
                  <th className="py-2 px-3 font-semibold tracking-wide uppercase text-[11px]">Contact Email</th>
                  <th className="py-2 px-3 font-semibold tracking-wide uppercase text-[11px]">Amount</th>
                  <th className="py-2 px-3 font-semibold tracking-wide uppercase text-[11px]">Status</th>
                  <th className="py-2 px-3 font-semibold tracking-wide uppercase text-[11px]">Stage</th>
                  <th className="py-2 px-3 font-semibold tracking-wide uppercase text-[11px]">Owner</th>
                  <th className="py-2 px-3 font-semibold tracking-wide uppercase text-[11px]">Next Task Due</th>
                  <th className="py-2 px-3 font-semibold tracking-wide uppercase text-[11px]">Loss Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {filteredDeals.map(deal => {
                  const stageInfo = stages.find(s => s.slug === deal.stage);
                  const isSelected = selectedDeals.has(deal.id);
                  
                  return (
                    <tr 
                      key={deal.id} 
                      className={`hover:bg-muted/50 cursor-pointer transition-colors ${isSelected ? 'bg-primary/10' : ''}`}
                      onClick={() => navigate(`/pipeline/${deal.id}`)}
                    >
                      <td className="py-3 px-3">
                        <CustomCheckbox checked={isSelected} onChange={() => toggleSelection(deal.id)} />
                      </td>
                      <td className="py-3 px-3 font-medium text-primary hover:text-primary">
                        <div className="flex items-center justify-between gap-2">
                           <span className="flex items-center gap-2 min-w-0">
                             {deal.title}
                             {deal.source && <SourcePill source={deal.source} />}
                           </span>
                           <button onClick={(e) => openEditPanel(deal, e)} className="text-muted-foreground hover:text-foreground p-1 rounded hover:bg-border">
                             <MoreVertical size={14} />
                           </button>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-primary hover:text-primary">{deal.company || '-'}</td>
                      <td className="py-3 px-3 text-muted-foreground">{deal.contact_email || '-'}</td>
                      <td className="py-3 px-3 text-foreground">
                        <span className={`inline-flex font-bold px-2 py-1 rounded text-xs transition-all duration-300 ${MONEY_PILL[moneyTone(deal.stage)]}`}>
                          {formatCurrency(deal.amount || 0, deal.currency)}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-xs">{getHealthDot(deal.health, deal.stage)}</td>
                      <td className="py-3 px-3 text-foreground">{stageInfo?.name || deal.stage}</td>
                      <td className="py-3 px-3 text-foreground">{deal.owner}</td>
                      <td className="py-3 px-3">
                        {deal.next_task_due ? (
                          <div className="relative group/task">
                            <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium bg-amber-500/10 text-amber-400 border border-amber-500/30 cursor-pointer w-fit">
                              <Clock size={12} className="animate-pulse text-amber-400 shrink-0" />
                              <span className="text-[10px] font-mono whitespace-nowrap">
                                {formatDateTime(deal.next_task_due, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                            <div className="absolute left-1/2 -translate-x-1/2 top-full mt-2 w-64 bg-card border border-border rounded-lg shadow-xl p-3 opacity-0 invisible group-hover/task:opacity-100 group-hover/task:visible transition-all duration-200 z-50 -translate-y-1 group-hover/task:translate-y-0 pointer-events-none text-left">
                              <div className="text-xs font-semibold text-foreground mb-1 flex items-center gap-1.5">
                                <Clock size={12} className="text-amber-500" /> Task Due
                              </div>
                              <div className="text-sm text-muted-foreground break-words whitespace-normal leading-relaxed">{deal.next_task_title}</div>
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-muted-foreground">{(deal.stage === 'lost' || deal.stage === 'closed_lost') ? (deal.loss_reason || '-') : '-'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="h-full overflow-x-auto overflow-y-hidden p-6 custom-scrollbar-dark flex">
            <DragDropContext onDragEnd={handleDragEnd}>
              {displayedStages.map((stage, i) => {
                const stageDeals = orderStageDeals(filteredDeals.filter(d => d.stage === stage.slug), amountSortedStages.has(stage.slug));
                const isCollapsed = collapsedStages.has(stage.slug);
                
                return (
                  <React.Fragment key={stage.slug}>
                    {i !== 0 && (
                      <div className="w-px bg-border mx-6 flex-shrink-0 my-2"></div>
                    )}
                    {/* Width animates between collapsed and open; the new content fades in */}
                    <div
                      className="flex-shrink-0 flex overflow-hidden transition-[width] duration-300 ease-in-out"
                      style={{ width: isCollapsed ? 48 : 300 }}
                    >
                    {isCollapsed ? (
                      <Droppable droppableId={stage.slug}>
                        {(provided, snapshot) => (
                          <div 
                            ref={provided.innerRef}
                            {...provided.droppableProps}
                            className={`w-12 flex-shrink-0 flex flex-col items-center py-4 bg-card border border-border rounded-lg shadow-sm hover:border-primary/50 transition-colors cursor-pointer animate-fade-in ${snapshot.isDraggingOver ? 'bg-muted/30' : ''}`}
                            onClick={() => toggleStage(stage.slug)}
                          >
                            <div className="mb-4">
                              <ChevronRight size={16} className="text-muted-foreground" />
                            </div>
                            <div className="text-xs text-muted-foreground font-semibold mb-6">
                              ({stageDeals.length})
                            </div>
                            <div 
                              className="whitespace-nowrap font-medium text-foreground tracking-wide text-sm"
                              style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
                            >
                              {stage.name}
                            </div>
                            <div className="hidden">{provided.placeholder}</div>
                          </div>
                        )}
                      </Droppable>
                    ) : (
                      <div className="w-[300px] flex-shrink-0 flex flex-col group/col animate-fade-in">
                        <div className="bg-card border border-border border-t-[3px] border-t-primary/70 rounded-t-xl p-3 mb-3 flex justify-between items-center shadow-sm hover:shadow hover:bg-muted/30 transition-all group relative overflow-hidden">
                          {/* Subtle gradient effect */}
                          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none -translate-x-full group-hover:translate-x-full duration-1000"></div>
                          
                          <div className="flex items-center gap-1.5 z-10 min-w-0 pr-1">
                            <h3 className="font-bold text-foreground text-xs uppercase tracking-wider truncate" title={stage.name}>{stage.name}</h3>
                            <span className="flex items-center justify-center bg-muted/80 text-muted-foreground text-[10px] font-bold h-4 min-w-[16px] px-1 rounded-full ring-1 ring-border/50 shrink-0">
                              {stageDeals.length}
                            </span>
                          </div>
                          
                          <div className="flex items-center gap-1.5 z-10 shrink-0">
                            {/* Shown once the column holds an amount — never ₹0.00 */}
                            {stageDeals.some(d => (Number(d.amount) || 0) > 0) && (
                              <ColumnTotalBadge
                                stats={columnStats(stageDeals)}
                                toneClass={MONEY_BADGE[moneyTone(stage.slug)]}
                                sorted={amountSortedStages.has(stage.slug)}
                                onToggleSort={() => toggleAmountSort(stage.slug)}
                              />
                            )}
                            {/* Always reachable — the add card below sits after every deal in the column */}
                            <HoverTooltip label={`Add deal to ${stage.name}`}>
                              <button
                                onClick={() => navigate(`/pipeline/new?stage=${stage.slug}`)}
                                className="text-muted-foreground hover:text-primary p-0.5 rounded hover:bg-muted/80 transition-all duration-200 hover:scale-110 active:scale-95 shrink-0"
                                aria-label={`Add deal to ${stage.name}`}
                              >
                                <Plus size={14} />
                              </button>
                            </HoverTooltip>
                            <button
                              onClick={() => toggleStage(stage.slug)}
                              className="text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded hover:bg-muted/80 shrink-0"
                              title="Collapse column"
                            >
                              <ChevronLeft size={14} />
                            </button>
                          </div>
                        </div>
                        
                        <Droppable droppableId={stage.slug}>
                          {(provided, snapshot) => (
                            <div 
                              ref={provided.innerRef}
                              {...provided.droppableProps}
                              className={`flex-1 overflow-y-auto space-y-3 custom-scrollbar-dark pb-4 transition-colors ${snapshot.isDraggingOver ? 'bg-muted/30' : ''}`}
                            >
                              {stageDeals.map((deal, index) => {
                                return (
                                  <Draggable key={deal.id} draggableId={deal.id.toString()} index={index}>
                                    {(provided, snapshot) => (
                                      <div
                                        ref={provided.innerRef}
                                        {...provided.draggableProps}
                                        {...provided.dragHandleProps}
                                        onClick={() => navigate(`/pipeline/${deal.id}`)}
                                        className={`group/card w-full min-w-0 surface border border-border rounded-md p-4 text-sm shadow-sm hover:border-primary/50 hover:shadow-lg hover:shadow-primary/5 transition-[border-color,box-shadow] cursor-pointer ${
                                          snapshot.isDragging ? 'shadow-xl ring-2 ring-primary/50 opacity-90' : ''
                                        }`}
                                      >
                                        <DealCard
                                          deal={deal}
                                          onEdit={(e) => openEditPanel(deal, e)}
                                          onCopy={copyToClipboard}
                                        />
                                      </div>
                                    )}
                                  </Draggable>
                                );
                              })}
                              {provided.placeholder}
                              
                              {/* Quick Add Skeleton Card (Visible on Hover) */}
                              <div 
                                onClick={() => navigate(`/pipeline/new?stage=${stage.slug}`)}
                                className="opacity-0 group-hover/col:opacity-100 transition-opacity duration-200 mt-2 mb-2 flex flex-col items-center justify-center p-4 border-2 border-dashed border-border rounded-md text-muted-foreground hover:text-primary hover:border-primary/50 hover:bg-muted/30 cursor-pointer h-[120px]"
                              >
                                <Plus size={24} className="mb-2 opacity-70" />
                                <span className="text-[11px] font-bold uppercase tracking-wider opacity-80">Add to {stage.name}</span>
                              </div>
                            </div>
                          )}
                        </Droppable>
                      </div>
                    )}
                    </div>
                  </React.Fragment>
                );
              })}
            </DragDropContext>
          </div>
        )}

        {/* Slide-out Edit Panel */}
        <div className={`absolute top-0 right-0 h-full w-full max-w-2xl bg-card shadow-2xl border-l border-border transform transition-transform duration-300 z-50 flex flex-col ${editingDealId ? 'translate-x-0' : 'translate-x-full'}`}>
          <div className="flex items-center justify-between p-4 border-b border-border bg-card shrink-0">
            <h2 className="text-lg font-bold text-foreground">Edit Deal</h2>
            <button onClick={closeEditPanel} className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors">
              <X size={20} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-6 custom-scrollbar bg-background">
          <form id="edit-deal-form-kanban" onSubmit={(e) => { e.preventDefault(); saveDeal(); }} className="space-y-6">
            

        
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
        

        {/* Proposal & Commercial Details (Proposal Sent) */}
        {editingDeal && (
          <DealProposalEditor editor={proposalEditor} dealId={editingDeal.id} form={editForm} setForm={setEditForm} />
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
            onClick={closeEditPanel}
            className="px-4 py-2 text-sm font-medium rounded-md border border-border text-muted-foreground hover:bg-muted transition-colors"
          >
            Cancel
          </button>
          <button 
            type="submit" 
            form="edit-deal-form-kanban"
            disabled={isSaving}
            className="button-primary px-4 py-2 text-sm font-medium rounded-md transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            {isSaving ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div> : 'Save Changes'}
          </button>
        </div>
      </div>
        {/* Overlay for panel */}
        {editingDealId && (
          <div 
            className="absolute inset-0 bg-black/20 z-40"
            onClick={closeEditPanel}
          ></div>
        )}
      </div>

      {/* Bulk Update Modal */}
      {isBulkUpdateModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-card surface rounded-lg shadow-xl w-[500px] border border-border">
            <div className="p-4 border-b border-border flex justify-between items-center">
              <h2 className="font-semibold text-foreground flex items-center gap-2">
                 <Briefcase size={18} className="text-primary"/> 
                 {bulkUpdateField ? 'Bulk Update Deals' : `Bulk Update These ${selectedDeals.size} Deals`}
              </h2>
              <button 
                onClick={() => {setIsBulkUpdateModalOpen(false); setBulkUpdateField(null); setBulkUpdateValue('');}} 
                className="text-muted-foreground hover:text-foreground p-1 rounded hover:bg-muted transition-colors"
              >
                <X size={18} />
              </button>
            </div>
            
            <div className="p-6">
              {!bulkUpdateField ? (
                <div>
                  <label className="block text-sm text-muted-foreground mb-2">Select a field to bulk update</label>
                  <select 
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary appearance-none cursor-pointer"
                    onChange={(e) => setBulkUpdateField(e.target.value)}
                    value=""
                  >
                    <option value="" disabled>Select...</option>
                    <optgroup label="AVAILABLE FIELDS">
                      {dynamicBulkFields.map(field => (
                        <option key={field.value} value={field.value}>{field.label}</option>
                      ))}
                    </optgroup>
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-sm font-medium text-foreground mb-2 capitalize">
                    {dynamicBulkFields.find(f => f.value === bulkUpdateField)?.label}
                  </label>
                  
                  {dynamicBulkFields.find(f => f.value === bulkUpdateField)?.type === 'select' ? (
                    <select 
                      value={bulkUpdateValue}
                      onChange={(e) => setBulkUpdateValue(e.target.value)}
                      className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary appearance-none cursor-pointer"
                    >
                      <option value="">Select...</option>
                      {bulkUpdateField === 'stage' 
                        ? stages.map(s => <option key={s.slug} value={s.slug}>{s.name}</option>)
                        : dynamicBulkFields.find(f => f.value === bulkUpdateField)?.options?.map((opt: any) => (
                            <option key={opt} value={opt} className="capitalize">{opt}</option>
                          ))
                      }
                    </select>
                  ) : (
                    <input 
                      type={dynamicBulkFields.find(f => f.value === bulkUpdateField)?.type || 'text'}
                      value={bulkUpdateValue}
                      onChange={(e) => setBulkUpdateValue(e.target.value)}
                      className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  )}
                </div>
              )}
            </div>

            {bulkUpdateField && (
              <div className="p-4 border-t border-border flex justify-end gap-3 bg-muted/20">
                <button 
                  onClick={() => {setBulkUpdateField(null); setBulkUpdateValue('');}}
                  className="px-4 py-2 text-sm text-muted-foreground hover:text-foreground border border-border rounded-lg bg-card hover:bg-muted transition-colors shadow-sm"
                >
                  Cancel
                </button>
                <button 
                  onClick={handleBulkUpdate}
                  disabled={isSaving}
                  className="button-primary px-5 py-2 rounded-lg text-sm transition-colors shadow-sm"
                >
                  {isSaving ? 'Saving...' : 'Save'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Loss Reason Prompt Modal */}
      {lossPrompt && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
          <div className="bg-card border border-border w-full max-w-md rounded-xl shadow-2xl overflow-hidden flex flex-col">
            <div className="p-4 border-b border-border flex justify-between items-center bg-muted/30">
              <h2 className="text-lg font-semibold text-foreground">Mark Deal as Lost</h2>
              <button onClick={() => {
                setDeals(prev => prev.map(d => d.id === lossPrompt.dealId ? { ...d, stage: lossPrompt.sourceStage } : d));
                setLossPrompt(null);
                setLossReason('');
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
                  setDeals(prev => prev.map(d => d.id === lossPrompt.dealId ? { ...d, stage: lossPrompt.sourceStage } : d));
                  setLossPrompt(null);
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

      {/* Proposal Auto-Creation Interactive Prompt Modal */}
      {proposalPrompt && (
        <ProposalPromptModal
          deal={proposalPrompt}
          sourceStageSlug={proposalSourceStage}
          stages={stages}
          onClose={() => setProposalPrompt(null)}
          onProceed={(params) => {
            setProposalPrompt(null);
            const q = new URLSearchParams();
            if (params.dealId) q.set('deal_id', String(params.dealId));
            if (params.leadId) q.set('lead_id', String(params.leadId));
            if (params.title) q.set('title', params.title);
            if (params.subject) q.set('subject', params.subject);
            if (params.leadName) q.set('lead_name', params.leadName);
            if (params.leadEmail) q.set('lead_email', params.leadEmail);
            if (params.amount) q.set('amount', String(params.amount));
            if (params.templateId) q.set('template_id', String(params.templateId));
            if (params.sowTemplateId) q.set('sow_template_id', params.sowTemplateId);
            navigate(`/proposals/new?${q.toString()}`);
          }}
        />
      )}

    </div>
  );
};

export default Pipeline;
