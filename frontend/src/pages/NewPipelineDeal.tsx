import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Save, ArrowLeft, FileText, ExternalLink } from 'lucide-react';
import toast from 'react-hot-toast';
import pipelineApi from '../api/pipeline';
import { PipelineStage } from '../types/pipeline';
import DynamicSelect from '../components/DynamicSelect';
import DealProposalSection, { CommercialAmountField } from '../components/DealProposalSection';
import LeadMatchHint from '../components/LeadMatchHint';
import { PROPOSAL_SENT_STAGE, emptyDealProposalDraft, addExistingProposal, hasProposalInput, dealAmountFromCommercials, dealFieldsFromPdf, type DealProposalDraft } from '../lib/dealProposal';
import { useNextProposalNumber, NEXT_PROPOSAL_NUMBER_KEY } from '../lib/proposalNumber';

const NewPipelineDeal: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialStage = searchParams.get('stage') || 'lead';
  
  const [stages, setStages] = useState<PipelineStage[]>([]);
  const [loading, setLoading] = useState(false);
  const qc = useQueryClient();

  // Proposal Sent: record a proposal already sent to the client, or create a new one in Scoutr
  const [proposalDraft, setProposalDraft] = useState<DealProposalDraft>(() => emptyDealProposalDraft());
  const { data: nextNumber } = useNextProposalNumber(true);
  useEffect(() => {
    if (nextNumber) setProposalDraft(d => (d.proposalNumber ? d : { ...d, proposalNumber: nextNumber }));
  }, [nextNumber]);
  
  const [formData, setFormData] = useState({
    title: '',
    company: '',
    contact_name: '',
    contact_email: '',
    contact_phone: '',
    stage: initialStage,
    lead_id: null as string | null,
    amount: '',
    currency: 'INR',
    win_probability: '',
    source: '',
    priority: 'medium',
    expected_close_date: '',
    notes: '',
    industry: '',
    client_type: '',
    competitors: '',
    deployment_target: '',
    project_start_date: '',
    subscription_start_date: '',
    subscription_end_date: '',
    health: 'green',
    tags: '',
    address: '',
    address2: '',
    city: '',
    state: '',
    postal_code: '',
    country: ''
  });

  // An already-sent proposal with commercials sets the deal's amount to its total payable
  const commercialAmount = formData.stage === PROPOSAL_SENT_STAGE
    ? dealAmountFromCommercials(proposalDraft) : null;

  useEffect(() => {
    pipelineApi.get('/pipeline/stages')
      .then(res => setStages(res.data))
      .catch(err => console.error(err));
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target;

    // Validation filtering
    if (name === 'postal_code') {
      if (!/^\d*$/.test(value) || value.length > 6) return;
    }
    if (name === 'contact_phone') {
      if (!/^[0-9+\s-]*$/.test(value) || value.length > 10) return;
    }

    if (type === 'checkbox') {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData(prev => ({ ...prev, [name]: checked }));
    } else {
      setFormData(prev => ({ ...prev, [name]: value }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (formData.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.contact_email)) {
      toast.error('Please enter a valid contact email address');
      return;
    }

    if (formData.postal_code && formData.postal_code.length !== 6) {
      toast.error('Postal code (Pincode) must be exactly 6 digits');
      return;
    }

    setLoading(true);
    
    try {
      const payload = {
        ...formData,
        amount: commercialAmount ?? (formData.amount ? parseFloat(formData.amount) : null),
        win_probability: formData.win_probability ? parseInt(formData.win_probability) : null,
        expected_close_date: formData.expected_close_date ? new Date(formData.expected_close_date).toISOString() : null,
        deployment_target: formData.deployment_target ? new Date(formData.deployment_target).toISOString() : null,
        project_start_date: formData.project_start_date ? new Date(formData.project_start_date).toISOString() : null,
        subscription_start_date: formData.subscription_start_date ? new Date(formData.subscription_start_date).toISOString() : null,
        subscription_end_date: formData.subscription_end_date ? new Date(formData.subscription_end_date).toISOString() : null,
      };
      
      const { data } = await pipelineApi.post('/pipeline/', payload);

      if (formData.stage === PROPOSAL_SENT_STAGE && hasProposalInput(proposalDraft, nextNumber)) {
        try {
          await addExistingProposal(data.id, proposalDraft);
          qc.invalidateQueries({ queryKey: NEXT_PROPOSAL_NUMBER_KEY });
        } catch (err: any) {
          // The deal exists; the proposal can be added again from Edit Deal
          toast.error(`Deal created, but the proposal was not saved: ${err?.response?.data?.detail || 'unknown error'}. Add it from Edit Deal.`, { duration: 7000 });
          navigate('/pipeline');
          return;
        }
      }

      toast.success('Deal created successfully');
      navigate(`/pipeline/${data.id}`);
      
    } catch (err) {
      toast.error('Failed to create deal');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-8 max-w-[800px] mx-auto">
      <div className="flex items-center gap-4 mb-8">
        <button 
          onClick={() => navigate(-1)}
          className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-muted-foreground transition-colors"
        >
          <ArrowLeft size={20} />
        </button>
        <div>
          <h1 className="text-2xl font-bold text-foreground">Create New Deal</h1>
          <p className="text-muted-foreground text-sm mt-1">Add a new opportunity to your pipeline.</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="bg-card rounded-xl border border-border p-6 shadow-sm space-y-6">
        
        {/* POC Contact Details & Core Info */}
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">POC Contact Details</h3>
          
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Contact Name</label>
              <input 
                type="text" 
                name="contact_name"
                value={formData.contact_name}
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
                value={formData.contact_phone}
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
                value={formData.contact_email}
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
                value={formData.title}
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
                value={formData.company}
                onChange={handleChange}
                placeholder="Company Name"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Pipeline Stage</label>
              <select 
                name="stage"
                value={formData.stage}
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
        
        {/* Before Financials: the SOW read here fills the deal amount below. Tinted card so it stands
            out — `primary` is a CSS variable, so its tints use color-mix (`primary/NN` generates nothing). */}
        {formData.stage === PROPOSAL_SENT_STAGE && (
          <div className="space-y-4 rounded-xl border border-[color-mix(in_srgb,var(--primary)_35%,transparent)] bg-[color-mix(in_srgb,var(--primary)_5%,transparent)] p-4 shadow-sm">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground uppercase tracking-wider">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[color-mix(in_srgb,var(--primary)_15%,transparent)] text-primary">
                <FileText size={14} />
              </span>
              Proposal & Commercial Details
            </h3>
            <LeadMatchHint
              email={formData.contact_email}
              name={formData.contact_name}
              company={formData.company}
              leadId={formData.lead_id}
              onLink={(leadId) => setFormData(prev => ({ ...prev, lead_id: leadId }))}
            />
            {/* Only proposals already sent are recorded here; new ones are created on the Proposals page */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-border bg-background/60 px-3 py-2 text-[11px] text-muted-foreground">
              <span className="flex-1 min-w-[220px]">
                <span className="font-semibold text-foreground">Recording a proposal already sent to the client</span>
                {' '}— its number, sent date, commercials and SOW PDF. Nothing is emailed.
              </span>
              <Link
                to="/proposals"
                target="_blank"
                rel="noopener noreferrer"
                className="group/new flex shrink-0 items-center gap-1 rounded-md border border-border px-2.5 py-1 font-semibold text-foreground transition-all duration-200 hover:border-primary hover:text-primary active:scale-95"
                title="Opens in a new tab, so this form keeps what you entered"
              >
                Creating a new one? Go to Proposals
                <ExternalLink size={11} className="transition-transform duration-200 group-hover/new:-translate-y-px group-hover/new:translate-x-px" />
              </Link>
            </div>
            <DealProposalSection
              bare
              deal={formData}
              draft={proposalDraft}
              onChange={setProposalDraft}
              onPdfRead={(extracted) => setFormData(prev => ({ ...prev, ...dealFieldsFromPdf(prev, extracted) }))}
            />
          </div>
        )}

        {/* Financials */}
        <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-border">
          <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">Financials & Timing</h3>
          
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Deal Amount</label>
              {commercialAmount != null ? (
                <CommercialAmountField total={commercialAmount} />
              ) : (
                <div className="flex">
                  <div className="bg-muted border border-border rounded-l-md px-3 py-2 text-sm text-muted-foreground flex items-center justify-center w-20">
                    INR (₹)
                  </div>
                  <input 
                    type="number" 
                    name="amount"
                    value={formData.amount}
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
                value={formData.expected_close_date}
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
                    formData.priority === 'low' ? 'bg-slate-500/20 border-slate-500/50 text-slate-300 ring-1 ring-slate-500/50' : 'bg-transparent border-border text-muted-foreground hover:bg-slate-500/10 hover:text-slate-300'
                  }`}
                >
                  Low
                </button>
                <button
                  type="button"
                  onClick={() => handleChange({ target: { name: 'priority', value: 'medium' } } as any)}
                  className={`flex-1 py-2 text-[10px] uppercase tracking-wider font-bold rounded-md border transition-all ${
                    formData.priority === 'medium' ? 'bg-amber-500/20 border-amber-500/50 text-amber-400 ring-1 ring-amber-500/50' : 'bg-transparent border-border text-muted-foreground hover:bg-amber-500/10 hover:text-amber-400'
                  }`}
                >
                  Medium
                </button>
                <button
                  type="button"
                  onClick={() => handleChange({ target: { name: 'priority', value: 'high' } } as any)}
                  className={`flex-1 py-2 text-[10px] uppercase tracking-wider font-bold rounded-md border transition-all ${
                    formData.priority === 'high' ? 'bg-red-500/20 border-red-500/50 text-red-400 ring-1 ring-red-500/50' : 'bg-transparent border-border text-muted-foreground hover:bg-red-500/10 hover:text-red-400'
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
                value={formData.source}
                onChange={handleChange}
                placeholder="Select Source..."
                defaultOptions={['Inbound Website', 'Cold Outreach', 'Referral', 'Event/Conference', 'Other']}
                storageKey="source"
              />
            </div>
          </div>
        </div>
        

        {/* Extended Fields */}
        <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-border">
          <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">Extended Information</h3>
          
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Industry</label>
              <DynamicSelect 
                name="industry"
                value={formData.industry}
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
                value={formData.client_type}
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
                value={formData.competitors}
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
                value={formData.deployment_target}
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
                value={formData.project_start_date}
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
                value={formData.subscription_start_date}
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
                value={formData.subscription_end_date}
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
                    formData.health === 'green'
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
                    formData.health === 'yellow'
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
                    formData.health === 'red'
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
                value={formData.tags}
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
                value={formData.address}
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
                value={formData.address2}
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
                value={formData.country}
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
                value={formData.state}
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
                value={formData.city}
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
                value={formData.postal_code}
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
              value={formData.notes}
              onChange={handleChange}
              placeholder="Any context or background for this deal..."
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary min-h-[100px] resize-y"
            ></textarea>
          </div>
        </div>
        
        <div className="flex justify-end items-center gap-3 pt-6">
          <button 
            type="button" 
            onClick={() => navigate(-1)}
            className="px-4 py-2 text-sm font-medium rounded-md border border-border text-muted-foreground hover:bg-muted transition-colors"
          >
            Cancel
          </button>
          <button 
            type="submit" 
            disabled={loading}
            className="button-primary px-4 py-2 text-sm font-medium rounded-md transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            {loading ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div> : <Save size={16} />}
            Create Deal
          </button>
        </div>
        
      </form>
    </div>
  );
};

export default NewPipelineDeal;
