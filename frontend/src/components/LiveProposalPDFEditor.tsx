import { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Save,
  Download,
  Sparkles,
  FileText,
  Plus,
  Trash2,
  Check,
  Building,
  Layers,
  DollarSign,
  CreditCard,
  PenTool,
  ZoomIn,
  ZoomOut,
  Maximize2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import DigitalSignatureModal from './DigitalSignatureModal';
import LinkableField from './LinkableField';
import {
  DEFAULT_THOB_PROPOSAL_DATA,
  type ThobProposalData,
} from '../types/thob_proposal';
import { proposalPdfFilename } from '../lib/proposalPdf';
import { renderProposalHtml } from '../lib/renderProposalHtml';
import api from '../api/client';
import proposalApi from '../api/proposals';

interface LiveProposalPDFEditorProps {
  isOpen: boolean;
  onClose: () => void;
  proposalId?: string | number;
  nativeProposalRoutes?: boolean;
  initialData?: Partial<ThobProposalData> & { pdfFileUrl?: string; signatureUrl?: string; stampUrl?: string };
  onSave?: (data: ThobProposalData) => void;
  readOnly?: boolean;
  /** The client already has this number (proposal sent at least once) — it can't change */
  numberLocked?: boolean;
  /** Tab to open on (e.g. the page clicked in the side preview) */
  initialSection?: PdfEditorSection;
}

/** Editor tabs; the preview pages carry the same names in `data-section`. */
export type PdfEditorSection = 'meta' | 'scope' | 'pricing' | 'billing' | 'signatures';
type TabType = PdfEditorSection;

export default function LiveProposalPDFEditor({
  isOpen,
  onClose,
  proposalId,
  initialData,
  onSave,
  readOnly = false,
  numberLocked = false,
  initialSection,
  nativeProposalRoutes = false,
}: LiveProposalPDFEditorProps) {
  const proposalTransport = nativeProposalRoutes ? proposalApi : api;
  const [activeTab, setActiveTab] = useState<TabType>('meta');
  const [isEditing, setIsEditing] = useState<boolean>(true);
  // Read-only (proposal already sent): preview + download only, nothing can be changed.
  const canEdit = !readOnly;
  const [zoom, setZoom] = useState<number>(85);
  const [sigModalOpen, setSigModalOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const previewContainerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const editorScrollRef = useRef<HTMLDivElement>(null);

  const scrollToPdfSection = (tab: TabType) => {
    const sectionIdMap: Record<TabType, string> = {
      meta: 'pdf-section-meta',
      scope: 'pdf-section-scope',
      pricing: 'pdf-section-pricing',
      billing: 'pdf-section-billing',
      signatures: 'pdf-section-signatures',
    };
    const targetId = sectionIdMap[tab];
    if (!targetId) return;

    const performScroll = () => {
      try {
        const doc = iframeRef.current?.contentDocument;
        const targetEl = doc?.getElementById(targetId);
        const container = previewContainerRef.current;

        if (targetEl && container) {
          const scale = zoom / 100;
          const targetTop = (targetEl.offsetTop || 0) * scale;
          container.scrollTo({
            top: Math.max(0, targetTop - 20),
            behavior: 'smooth',
          });

          targetEl.classList.remove('pdf-section-highlight');
          void targetEl.offsetWidth;
          targetEl.classList.add('pdf-section-highlight');
          setTimeout(() => {
            targetEl.classList.remove('pdf-section-highlight');
          }, 2200);
        }

        if (iframeRef.current?.contentWindow) {
          iframeRef.current.contentWindow.postMessage(
            { type: 'SCROLL_TO_SECTION', sectionId: targetId },
            '*'
          );
        }
      } catch (err) {
        console.debug('Error scrolling to PDF section:', err);
      }
    };

    performScroll();
    setTimeout(performScroll, 90);
  };

  const handleTabClick = (tab: TabType) => {
    setActiveTab(tab);
    scrollToPdfSection(tab);
  };

  // Opened from a page clicked in the side preview: jump to that tab and page
  useEffect(() => {
    if (!isOpen || !initialSection) return;
    setIsEditing(true);
    setActiveTab(initialSection);
    const t = setTimeout(() => scrollToPdfSection(initialSection), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialSection]);

  // Listen for section clicks from inside the PDF preview iframe
  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      // Other previews on the page post the same message — only react to our own iframe
      if (e.source !== iframeRef.current?.contentWindow) return;
      if (e.data && e.data.type === 'THOB_PDF_SECTION_CLICK') {
        const sec = e.data.section as TabType;
        if (['meta', 'scope', 'pricing', 'billing', 'signatures'].includes(sec)) {
          setIsEditing(true);
          setActiveTab(sec);
          if (editorScrollRef.current) {
            editorScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const handleIframeLoad = () => {
    try {
      const doc = iframeRef.current?.contentDocument;
      if (!doc) return;
      doc.querySelectorAll<HTMLElement>('[data-section]').forEach((el) => {
        el.onclick = (e) => {
          if ((e.target as HTMLElement).closest('a')) return;
          const sec = el.getAttribute('data-section') as TabType;
          if (sec && ['meta', 'scope', 'pricing', 'billing', 'signatures'].includes(sec)) {
            setIsEditing(true);
            setActiveTab(sec);
            if (editorScrollRef.current) {
              editorScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }
        };
      });
    } catch (err) {
      console.debug('Iframe direct listener fallback:', err);
    }
  };

  // Initialize data with defaults merged with initialData
  const [data, setData] = useState<ThobProposalData>(() => {
    return {
      ...DEFAULT_THOB_PROPOSAL_DATA,
      ...(initialData as any),
      scope_of_work: {
        ...DEFAULT_THOB_PROPOSAL_DATA.scope_of_work,
        ...(initialData?.scope_of_work || {}),
      },
      commercial_and_timeline: {
        ...DEFAULT_THOB_PROPOSAL_DATA.commercial_and_timeline,
        ...(initialData?.commercial_and_timeline || {}),
        monthly_pricing: {
          ...DEFAULT_THOB_PROPOSAL_DATA.commercial_and_timeline.monthly_pricing,
          ...(initialData?.commercial_and_timeline?.monthly_pricing || {}),
        },
        one_time_pricing: {
          ...DEFAULT_THOB_PROPOSAL_DATA.commercial_and_timeline.one_time_pricing,
          ...(initialData?.commercial_and_timeline?.one_time_pricing || {}),
        },
      },
      billing_schedule: {
        ...DEFAULT_THOB_PROPOSAL_DATA.billing_schedule,
        ...(initialData?.billing_schedule || {}),
        sections: (initialData?.billing_schedule?.sections && initialData.billing_schedule.sections.length > 0)
          ? initialData.billing_schedule.sections
          : (DEFAULT_THOB_PROPOSAL_DATA.billing_schedule.sections || []),
        third_party_terms: {
          ...DEFAULT_THOB_PROPOSAL_DATA.billing_schedule.third_party_terms,
          ...(initialData?.billing_schedule?.third_party_terms || {}),
        },
      },
      signature_url: initialData?.signature_url || (initialData as any)?.signatureUrl || '',
      stamp_url: initialData?.stamp_url || (initialData as any)?.stampUrl || '',
    };
  });

  useEffect(() => {
    if (isOpen && initialData) {
      setData((prev) => ({
        ...DEFAULT_THOB_PROPOSAL_DATA,
        ...prev,
        ...(initialData as any),
        scope_of_work: {
          ...DEFAULT_THOB_PROPOSAL_DATA.scope_of_work,
          ...prev.scope_of_work,
          ...(initialData?.scope_of_work || {}),
        },
        commercial_and_timeline: {
          ...DEFAULT_THOB_PROPOSAL_DATA.commercial_and_timeline,
          ...prev.commercial_and_timeline,
          ...(initialData?.commercial_and_timeline || {}),
          monthly_pricing: {
            ...DEFAULT_THOB_PROPOSAL_DATA.commercial_and_timeline.monthly_pricing,
            ...prev.commercial_and_timeline?.monthly_pricing,
            ...(initialData?.commercial_and_timeline?.monthly_pricing || {}),
          },
          one_time_pricing: {
            ...DEFAULT_THOB_PROPOSAL_DATA.commercial_and_timeline.one_time_pricing,
            ...prev.commercial_and_timeline?.one_time_pricing,
            ...(initialData?.commercial_and_timeline?.one_time_pricing || {}),
          },
        },
        billing_schedule: {
          ...DEFAULT_THOB_PROPOSAL_DATA.billing_schedule,
          ...prev.billing_schedule,
          ...(initialData?.billing_schedule || {}),
          sections: (initialData?.billing_schedule?.sections && initialData.billing_schedule.sections.length > 0)
            ? initialData.billing_schedule.sections
            : (prev.billing_schedule?.sections && prev.billing_schedule.sections.length > 0)
            ? prev.billing_schedule.sections
            : (DEFAULT_THOB_PROPOSAL_DATA.billing_schedule.sections || []),
          third_party_terms: {
            ...DEFAULT_THOB_PROPOSAL_DATA.billing_schedule.third_party_terms,
            ...prev.billing_schedule?.third_party_terms,
            ...(initialData?.billing_schedule?.third_party_terms || {}),
          },
        },
        signature_url: initialData?.signature_url || (initialData as any)?.signatureUrl || prev.signature_url || '',
        stamp_url: initialData?.stamp_url || (initialData as any)?.stampUrl || prev.stamp_url || '',
      }));
    }
  }, [isOpen, initialData]);

  // Real-time compiled HTML for the iframe
  const previewHtml = useMemo(() => {
    return renderProposalHtml(data);
  }, [data]);
  const proposalPdfHtml = useMemo(() => {
    return renderProposalHtml(data, { interactive: false });
  }, [data]);

  if (!isOpen) return null;

  // Auto-calculation helper for monthly pricing
  const recalculateMonthlyPricing = () => {
    setData((prev) => {
      const mp = prev.commercial_and_timeline.monthly_pricing;
      const subtotal = mp.items.reduce((sum, item) => sum + (Number(item.total) || 0), 0);
      const discountPct = Number(mp.annual_discount_pct) || 0;
      const discountAmount = Math.round((subtotal * discountPct) / 100);
      const totalPayable = Math.max(0, subtotal - discountAmount);

      return {
        ...prev,
        commercial_and_timeline: {
          ...prev.commercial_and_timeline,
          monthly_pricing: {
            ...mp,
            subtotal,
            annual_discount_amount: discountAmount,
            total_payable: totalPayable,
          },
        },
      };
    });
  };

  // Auto-calculation helper for one-time pricing
  const recalculateOneTimePricing = () => {
    setData((prev) => {
      const otp = prev.commercial_and_timeline.one_time_pricing;
      const subtotal = otp.items.reduce((sum, item) => sum + (Number(item.total) || 0), 0);
      const discountPct = Number(otp.discount_pct) || 0;
      const discountAmount = Math.round((subtotal * discountPct) / 100);
      const totalPayable = Math.max(0, subtotal - discountAmount);

      return {
        ...prev,
        commercial_and_timeline: {
          ...prev.commercial_and_timeline,
          one_time_pricing: {
            ...otp,
            subtotal,
            discount_amount: discountAmount,
            total_payable: totalPayable,
          },
        },
      };
    });
  };

  const handleSave = () => {
    if (onSave) onSave(data);
    toast.success('Proposal document customization saved successfully');
    onClose();
  };

  const handleDownloadPDF = async () => {
    setDownloading(true);
    try {
      let res;
      if (proposalId && numberLocked) {
        // 1. Auto-save current state to backend so generated PDF reflects real-time edits
        if (canEdit) try {
          await proposalTransport.patch(`/proposals/${proposalId}/pdf-data`, {
            pdf_data_json: JSON.stringify(data),
            signature_url: data.signature_url,
            stamp_url: data.stamp_url,
          });
          if (onSave) onSave(data);
        } catch (saveErr) {
          if (nativeProposalRoutes) throw saveErr;
          console.warn('Auto-save before download notice:', saveErr);
        }

        // 2. Request the generated vector PDF
        res = await proposalTransport.get(`/proposals/${proposalId}/download-pdf`, {
          responseType: 'blob',
        });
      } else {
        // Drafts use the current browser-rendered template; sent versions use their frozen stored PDF.
        res = await proposalTransport.post(
          '/proposals/render-pdf',
          {
            data,
            proposal_data: data,
            ...(nativeProposalRoutes ? { html_content: proposalPdfHtml } : {}),
          },
          { responseType: 'blob' }
        );
      }
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', proposalPdfFilename(data.proposal_number, data.proposal_for));
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success('Official PDF downloaded successfully');
    } catch (err: any) {
      let errMsg = 'Failed to generate proposal PDF';
      try {
        if (err?.response?.data instanceof Blob) {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed?.detail || parsed?.message) errMsg = parsed.detail || parsed.message;
        } else if (err?.response?.data?.detail) {
          errMsg = err.response.data.detail;
        }
      } catch (_) {}
      toast.error(errMsg);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-xl p-2 md:p-4 overflow-hidden animate-in fade-in duration-200">
      <div className="bg-[#18181B] border border-stone-800 rounded-2xl shadow-2xl w-full max-w-[96vw] h-[95vh] flex flex-col overflow-hidden text-stone-100">
        
        {/* Top App Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-stone-800 bg-[#121214] flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 flex items-center justify-center text-white font-black text-sm shadow-md shadow-orange-500/25">
              thob
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-extrabold text-white tracking-tight">
                  THOB 3D Proposal &amp; SOW Customizer
                </h2>
                <span className="px-2.5 py-0.5 text-[10px] font-bold bg-orange-500/15 border border-orange-500/30 text-orange-400 rounded-full font-mono">
                  13-Page Format • {data.proposal_number}
                </span>
              </div>
              <p className="text-[11px] text-stone-400 mt-0.5">
                {readOnly ? 'Viewing proposal document' : 'Edit dynamic Scope of Work, Commercials, and Billing with automatic pagination'}
              </p>
            </div>
          </div>

          {/* Action Buttons & Mode Switcher */}
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* View/Edit Mode Switcher */}
            {canEdit && (
            <div className="flex items-center bg-stone-900 border border-stone-800 rounded-xl p-0.5 shadow-inner">
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  isEditing
                    ? 'bg-orange-500 text-white shadow-sm'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                <PenTool size={13} />
                <span>Edit SOW &amp; Details</span>
              </button>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  !isEditing
                    ? 'bg-stone-800 text-white shadow-sm'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                <FileText size={13} />
                <span>Full Preview</span>
              </button>
            </div>
            )}

            <button
              type="button"
              onClick={handleDownloadPDF}
              disabled={downloading}
              className="px-3.5 py-1.5 text-xs font-semibold bg-stone-800 hover:bg-stone-700 text-stone-200 border border-stone-700 rounded-xl transition-all flex items-center gap-1.5 shadow-sm"
            >
              <Download size={14} className={downloading ? 'animate-bounce' : 'text-orange-400'} />
              <span>{downloading ? 'Generating PDF…' : 'Download Vector PDF'}</span>
            </button>

            {canEdit && (
            <button
              type="button"
              onClick={() => setSigModalOpen(true)}
              className={`px-3.5 py-1.5 text-xs font-semibold border rounded-xl transition-all flex items-center gap-1.5 shadow-sm ${
                data.signature_url || data.stamp_url
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  : 'border-orange-500/40 text-orange-400 bg-orange-500/10 hover:bg-orange-500/20'
              }`}
            >
              {data.signature_url || data.stamp_url ? (
                <>
                  <Check size={13} className="text-emerald-400 font-bold" />
                  <span>Signature &amp; Stamp Attached</span>
                </>
              ) : (
                <>
                  <Sparkles size={13} className="text-amber-400" />
                  <span>Attach Signature &amp; Stamp</span>
                </>
              )}
            </button>
            )}

            {canEdit && (
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-1.5 text-xs font-bold bg-gradient-to-r from-orange-600 to-orange-500 hover:from-orange-500 hover:to-orange-400 text-white rounded-xl transition-all shadow-md shadow-orange-500/20 flex items-center gap-1.5 cursor-pointer"
            >
              <Save size={13} />
              <span>Save Changes</span>
            </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-stone-400 hover:text-white hover:bg-stone-800 rounded-xl transition-colors ml-1"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Main Work Area: Left Form Controls & Right Paginated Live Preview */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          
          {/* LEFT PANE: Structured Dynamic Fields Editor */}
          {canEdit && isEditing && (
            <div className="w-full md:w-[48%] lg:w-[45%] xl:w-[42%] flex flex-col border-r border-stone-800 bg-[#141416] overflow-hidden">
              
              {/* Tab Navigation */}
              <div className="flex items-center px-3 py-2 border-b border-stone-800 bg-[#18181B] gap-1 overflow-x-auto text-xs font-medium">
                <button
                  type="button"
                  onClick={() => handleTabClick('meta')}
                  className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    activeTab === 'meta'
                      ? 'bg-orange-500 text-white font-bold shadow-sm'
                      : 'text-stone-400 hover:text-stone-200 hover:bg-stone-800'
                  }`}
                >
                  <Building size={13} />
                  <span>Cover &amp; Parties</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleTabClick('scope')}
                  className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    activeTab === 'scope'
                      ? 'bg-orange-500 text-white font-bold shadow-sm'
                      : 'text-stone-400 hover:text-stone-200 hover:bg-stone-800'
                  }`}
                >
                  <Layers size={13} />
                  <span>Scope of Work</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleTabClick('pricing')}
                  className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    activeTab === 'pricing'
                      ? 'bg-orange-500 text-white font-bold shadow-sm'
                      : 'text-stone-400 hover:text-stone-200 hover:bg-stone-800'
                  }`}
                >
                  <DollarSign size={13} />
                  <span>Commercials</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleTabClick('billing')}
                  className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    activeTab === 'billing'
                      ? 'bg-orange-500 text-white font-bold shadow-sm'
                      : 'text-stone-400 hover:text-stone-200 hover:bg-stone-800'
                  }`}
                >
                  <CreditCard size={13} />
                  <span>Billing Schedule</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleTabClick('signatures')}
                  className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    activeTab === 'signatures'
                      ? 'bg-orange-500 text-white font-bold shadow-sm'
                      : 'text-stone-400 hover:text-stone-200 hover:bg-stone-800'
                  }`}
                >
                  <PenTool size={13} />
                  <span>Signatures</span>
                </button>
              </div>

              {/* Tab Content Body */}
              <div ref={editorScrollRef} className="flex-1 overflow-y-auto p-4 space-y-5 text-xs text-stone-300 custom-scrollbar">
                
                {/* 1. COVER & PARTIES TAB */}
                {activeTab === 'meta' && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-[11px] font-bold text-stone-200 mb-1">
                        Proposal For (Client / Company)
                      </label>
                      <input
                        type="text"
                        value={data.proposal_for}
                        onChange={(e) => setData({ ...data, proposal_for: e.target.value })}
                        className="w-full bg-[#1F1F23] border border-stone-700 rounded-xl p-2 text-stone-100 focus:outline-none focus:border-orange-500 font-bold"
                        placeholder="Company Name"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-stone-200 mb-1">
                          Proposal Number
                        </label>
                        <input
                          type="text"
                          value={data.proposal_number}
                          onChange={(e) => setData({ ...data, proposal_number: e.target.value })}
                          readOnly={numberLocked}
                          title={numberLocked ? 'Locked after the proposal is sent' : undefined}
                          className={`w-full bg-[#1F1F23] border border-stone-700 rounded-xl p-2 text-stone-100 focus:outline-none focus:border-orange-500 font-mono ${numberLocked ? 'opacity-60 cursor-not-allowed' : ''}`}
                          placeholder="THB/029"
                        />
                        {numberLocked && (
                          <p className="text-[10px] text-stone-400 mt-1">Locked after the proposal is sent</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-stone-200 mb-1">
                          Date
                        </label>
                        <input
                          type="text"
                          value={data.date}
                          onChange={(e) => setData({ ...data, date: e.target.value })}
                          className="w-full bg-[#1F1F23] border border-stone-700 rounded-xl p-2 text-stone-100 focus:outline-none focus:border-orange-500"
                          placeholder="Oct 8, 2026"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-stone-200 mb-1">
                        Client Contact Person
                      </label>
                      <input
                        type="text"
                        value={data.client_contact_person || ''}
                        onChange={(e) => setData({ ...data, client_contact_person: e.target.value })}
                        className="w-full bg-[#1F1F23] border border-stone-700 rounded-xl p-2 text-stone-100 focus:outline-none focus:border-orange-500"
                        placeholder="Mr. Contact Person, Company Name"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-stone-200 mb-1">
                        Client Principal City
                      </label>
                      <input
                        type="text"
                        value={data.client_city || ''}
                        onChange={(e) => setData({ ...data, client_city: e.target.value })}
                        className="w-full bg-[#1F1F23] border border-stone-700 rounded-xl p-2 text-stone-100 focus:outline-none focus:border-orange-500"
                        placeholder="Pune / Mumbai"
                      />
                    </div>
                  </div>
                )}

                {/* 2. SCOPE OF WORK TAB */}
                {activeTab === 'scope' && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-[11px] font-bold text-stone-200 mb-1">
                        Project Overview: Objective
                      </label>
                      <LinkableField
                        multiline
                        rows={3}
                        value={data.scope_of_work?.objective || ''}
                        onChange={(next) =>
                          setData({
                            ...data,
                            scope_of_work: { ...data.scope_of_work, objective: next },
                          })
                        }
                        className="w-full bg-[#1F1F23] border border-stone-700 rounded-xl p-2.5 text-stone-100 focus:outline-none focus:border-orange-500"
                        placeholder="Project objective..."
                      />
                    </div>

                    {/* Primary Deliverables */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-[11px] font-bold text-stone-200">
                          Primary Deliverables Categories
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const newDeliv = [
                              ...(data.scope_of_work?.primary_deliverables || []),
                              { category: 'New Deliverable', description: '', items: [] },
                            ];
                            setData({
                              ...data,
                              scope_of_work: { ...data.scope_of_work, primary_deliverables: newDeliv },
                            });
                          }}
                          className="px-2 py-0.5 text-[10px] font-semibold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 rounded-lg flex items-center gap-1"
                        >
                          <Plus size={11} /> Add Category
                        </button>
                      </div>

                      <div className="space-y-3">
                        {data.scope_of_work?.primary_deliverables?.map((deliv, idx) => (
                          <div key={idx} className="p-3 bg-[#1F1F23] border border-stone-800 rounded-xl space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <input
                                type="text"
                                value={deliv.category}
                                onChange={(e) => {
                                  const updated = [...data.scope_of_work.primary_deliverables];
                                  updated[idx].category = e.target.value;
                                  setData({
                                    ...data,
                                    scope_of_work: { ...data.scope_of_work, primary_deliverables: updated },
                                  });
                                }}
                                className="font-bold text-stone-100 bg-transparent border-b border-stone-700 pb-0.5 text-xs focus:outline-none focus:border-orange-500 flex-1"
                                placeholder="Category title..."
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = data.scope_of_work.primary_deliverables.filter((_, i) => i !== idx);
                                  setData({
                                    ...data,
                                    scope_of_work: { ...data.scope_of_work, primary_deliverables: updated },
                                  });
                                }}
                                className="text-stone-500 hover:text-red-400 p-1"
                                title="Delete category"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>

                            <LinkableField
                              value={deliv.description || ''}
                              onChange={(next) => {
                                const updated = [...data.scope_of_work.primary_deliverables];
                                updated[idx].description = next;
                                setData({
                                  ...data,
                                  scope_of_work: { ...data.scope_of_work, primary_deliverables: updated },
                                });
                              }}
                              className="w-full bg-[#18181B] border border-stone-800 rounded-lg p-1.5 text-[11px] text-stone-300 focus:outline-none focus:border-orange-500"
                              placeholder="Description (optional)"
                            />

                            {/* Nested Sub-bullets */}
                            <div className="pt-1">
                              <div className="flex items-center justify-between text-[10px] text-stone-400 mb-1">
                                <span>Sub-items:</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated = [...data.scope_of_work.primary_deliverables];
                                    updated[idx].items = [...(updated[idx].items || []), 'New sub-deliverable'];
                                    setData({
                                      ...data,
                                      scope_of_work: { ...data.scope_of_work, primary_deliverables: updated },
                                    });
                                  }}
                                  className="text-orange-400 hover:underline flex items-center gap-0.5"
                                >
                                  <Plus size={10} /> Add item
                                </button>
                              </div>

                              <div className="space-y-1">
                                {deliv.items?.map((it, itemIdx) => (
                                  <div key={itemIdx} className="flex items-center gap-1.5">
                                    <span className="text-stone-500 text-[9px]">▪</span>
                                    <LinkableField
                                      wrapperClassName="flex-1"
                                      value={it}
                                      onChange={(next) => {
                                        const updated = [...data.scope_of_work.primary_deliverables];
                                        if (updated[idx].items) {
                                          updated[idx].items![itemIdx] = next;
                                        }
                                        setData({
                                          ...data,
                                          scope_of_work: { ...data.scope_of_work, primary_deliverables: updated },
                                        });
                                      }}
                                      className="w-full bg-[#18181B] border border-stone-800 rounded p-1 text-[11px] text-stone-200 focus:outline-none focus:border-orange-500"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const updated = [...data.scope_of_work.primary_deliverables];
                                        updated[idx].items = updated[idx].items?.filter((_, i) => i !== itemIdx);
                                        setData({
                                          ...data,
                                          scope_of_work: { ...data.scope_of_work, primary_deliverables: updated },
                                        });
                                      }}
                                      className="text-stone-600 hover:text-red-400 p-0.5"
                                    >
                                      <Trash2 size={11} />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Fabric Scanning */}
                    <div>
                      <label className="block text-[11px] font-bold text-stone-200 mb-1">
                        Fabric Scanning Specification
                      </label>
                      <LinkableField
                        value={data.scope_of_work?.fabric_scanning || ''}
                        onChange={(next) =>
                          setData({
                            ...data,
                            scope_of_work: { ...data.scope_of_work, fabric_scanning: next },
                          })
                        }
                        className="w-full bg-[#1F1F23] border border-stone-700 rounded-xl p-2 text-stone-100 focus:outline-none focus:border-orange-500"
                      />
                    </div>

                    {/* Platform Access */}
                    <div>
                      <label className="block text-[11px] font-bold text-stone-200 mb-1">
                        Builder Platform Access Tier
                      </label>
                      <LinkableField
                        value={data.scope_of_work?.builder_platform_access || ''}
                        onChange={(next) =>
                          setData({
                            ...data,
                            scope_of_work: { ...data.scope_of_work, builder_platform_access: next },
                          })
                        }
                        className="w-full bg-[#1F1F23] border border-stone-700 rounded-xl p-2 text-stone-100 focus:outline-none focus:border-orange-500"
                      />
                    </div>

                    {/* Platform Support Bullet Points */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-[11px] font-bold text-stone-200">
                          Platform Support Service Points
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const updated = [...(data.scope_of_work?.platform_support || []), 'New platform support item'];
                            setData({
                              ...data,
                              scope_of_work: { ...data.scope_of_work, platform_support: updated },
                            });
                          }}
                          className="px-2 py-0.5 text-[10px] font-semibold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 rounded-lg flex items-center gap-1"
                        >
                          <Plus size={11} /> Add Support Point
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        {data.scope_of_work?.platform_support?.map((supp, sIdx) => (
                          <div key={sIdx} className="flex items-center gap-2">
                            <span className="text-orange-500 font-bold">•</span>
                            <LinkableField
                              wrapperClassName="flex-1"
                              value={supp}
                              onChange={(next) => {
                                const updated = [...data.scope_of_work.platform_support];
                                updated[sIdx] = next;
                                setData({
                                  ...data,
                                  scope_of_work: { ...data.scope_of_work, platform_support: updated },
                                });
                              }}
                              className="w-full bg-[#1F1F23] border border-stone-800 rounded-lg p-1.5 text-stone-200 focus:outline-none focus:border-orange-500"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const updated = data.scope_of_work.platform_support.filter((_, i) => i !== sIdx);
                                setData({
                                  ...data,
                                  scope_of_work: { ...data.scope_of_work, platform_support: updated },
                                });
                              }}
                              className="text-stone-500 hover:text-red-400 p-1"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Content Disclaimer */}
                    <div>
                      <label className="block text-[11px] font-bold text-stone-200 mb-1">
                        Content Disclaimer
                      </label>
                      <LinkableField
                        multiline
                        rows={3}
                        value={data.scope_of_work?.content_disclaimer || ''}
                        onChange={(next) =>
                          setData({
                            ...data,
                            scope_of_work: { ...data.scope_of_work, content_disclaimer: next },
                          })
                        }
                        className="w-full bg-[#1F1F23] border border-stone-700 rounded-xl p-2.5 text-stone-100 focus:outline-none focus:border-orange-500"
                        placeholder="Any Visual and Written Content which directly relates to..."
                      />
                    </div>
                  </div>
                )}

                {/* 3. COMMERCIALS & PRICING TAB */}
                {activeTab === 'pricing' && (
                  <div className="space-y-5">
                    {/* Commercials Intro Note */}
                    <div>
                      <label className="block text-[11px] font-bold text-stone-200 mb-1">
                        Commercials Introduction Note (Dedicated to Client: <span className="text-orange-400">{data.proposal_for || 'Company Name'}</span>)
                      </label>
                      <textarea
                        rows={3}
                        value={data.commercial_and_timeline?.intro_note || ''}
                        onChange={(e) =>
                          setData({
                            ...data,
                            commercial_and_timeline: {
                              ...data.commercial_and_timeline,
                              intro_note: e.target.value,
                            },
                          })
                        }
                        className="w-full bg-[#1F1F23] border border-stone-700 rounded-xl p-2.5 text-stone-100 focus:outline-none focus:border-orange-500"
                        placeholder="The following timelines and cost specifics are for the resources that would be dedicated to..."
                      />
                    </div>

                    {/* Currency Selector */}
                    <div className="flex items-center justify-between p-2.5 bg-[#1F1F23] rounded-xl border border-stone-800">
                      <span className="text-[11px] font-bold text-stone-200">Currency Symbol</span>
                      <div className="flex items-center gap-1">
                        {['₹', '$', '€', '£'].map((sym) => (
                          <button
                            key={sym}
                            type="button"
                            onClick={() =>
                              setData({
                                ...data,
                                commercial_and_timeline: {
                                  ...data.commercial_and_timeline,
                                  currency_symbol: sym,
                                },
                              })
                            }
                            className={`w-7 h-7 rounded-lg text-xs font-bold transition-colors ${
                              (data.commercial_and_timeline?.currency_symbol || '₹') === sym
                                ? 'bg-orange-500 text-white shadow-sm'
                                : 'bg-stone-800 text-stone-400 hover:text-stone-200'
                            }`}
                          >
                            {sym}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Timelines Estimates */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-[11px] font-bold text-stone-200">
                          Timeline Estimates Table (Category | Items | Duration)
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const updated = [
                              ...(data.commercial_and_timeline?.timelines || []),
                              { category: 'New Category', items: 'Service', duration: 'Estimated', hours: 'Estimated' },
                            ];
                            setData({
                              ...data,
                              commercial_and_timeline: { ...data.commercial_and_timeline, timelines: updated },
                            });
                          }}
                          className="px-2 py-0.5 text-[10px] font-semibold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 rounded-lg flex items-center gap-1"
                        >
                          <Plus size={11} /> Add Timeline
                        </button>
                      </div>

                      <div className="space-y-2">
                        {data.commercial_and_timeline?.timelines?.map((t, idx) => (
                          <div key={idx} className="p-2 bg-[#1F1F23] border border-stone-800 rounded-xl grid grid-cols-12 gap-2 items-center">
                            <input
                              type="text"
                              value={t.category}
                              placeholder="Category"
                              onChange={(e) => {
                                const updated = [...data.commercial_and_timeline.timelines];
                                updated[idx].category = e.target.value;
                                setData({
                                  ...data,
                                  commercial_and_timeline: { ...data.commercial_and_timeline, timelines: updated },
                                });
                              }}
                              className="col-span-4 bg-[#18181B] border border-stone-700 rounded p-1 text-[11px]"
                            />
                            <input
                              type="text"
                              value={t.items}
                              placeholder="Items"
                              onChange={(e) => {
                                const updated = [...data.commercial_and_timeline.timelines];
                                updated[idx].items = e.target.value;
                                setData({
                                  ...data,
                                  commercial_and_timeline: { ...data.commercial_and_timeline, timelines: updated },
                                });
                              }}
                              className="col-span-4 bg-[#18181B] border border-stone-700 rounded p-1 text-[11px]"
                            />
                            <div className="col-span-4 flex items-center gap-1">
                              <input
                                type="text"
                                value={t.duration || t.hours || ''}
                                placeholder="Duration"
                                onChange={(e) => {
                                  const updated = [...data.commercial_and_timeline.timelines];
                                  updated[idx].duration = e.target.value;
                                  updated[idx].hours = e.target.value;
                                  setData({
                                    ...data,
                                    commercial_and_timeline: { ...data.commercial_and_timeline, timelines: updated },
                                  });
                                }}
                                className="bg-[#18181B] border border-stone-700 rounded p-1 text-[11px] flex-1"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = data.commercial_and_timeline.timelines.filter((_, i) => i !== idx);
                                  setData({
                                    ...data,
                                    commercial_and_timeline: { ...data.commercial_and_timeline, timelines: updated },
                                  });
                                }}
                                className="text-stone-500 hover:text-red-400 p-0.5"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Optional Timeline Note */}
                      <div className="mt-2.5">
                        <label className="block text-[10px] text-stone-400 mb-1">
                          Optional Timeline Note (Displayed below table)
                        </label>
                        <input
                          type="text"
                          value={data.commercial_and_timeline?.timeline_note || ''}
                          placeholder="e.g. *Timeline starts post sign-off and receipt of raw materials (optional)"
                          onChange={(e) =>
                            setData({
                              ...data,
                              commercial_and_timeline: {
                                ...data.commercial_and_timeline,
                                timeline_note: e.target.value,
                              },
                            })
                          }
                          className="w-full bg-[#18181B] border border-stone-700 rounded-lg p-1.5 text-[11px] text-stone-200 focus:outline-none focus:border-orange-500"
                        />
                      </div>
                    </div>

                    {/* 1. ONE TIME PRICING TABLE (FIRST) */}
                    <div className="p-3 bg-[#1F1F23] border border-stone-800 rounded-xl space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="text-[11px] font-bold text-stone-200 block">
                            One Time Pricing Items
                          </label>
                          <span className="text-[10px] text-stone-400">Section 1 of Budget Estimates</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const currentItems = data.commercial_and_timeline?.one_time_pricing?.items || [];
                            const newItem = { item: 'New One Time Item', unit_cost: 500, units: 100, total: 50000 };
                            const updated = [...currentItems, newItem];
                            const subtotal = updated.reduce((sum, it) => sum + (Number(it.total) || 0), 0);
                            const discPct = Number(data.commercial_and_timeline?.one_time_pricing?.discount_pct) || 0;
                            const discountAmount = Math.round((subtotal * discPct) / 100);
                            const totalPayable = Math.max(0, subtotal - discountAmount);

                            setData({
                              ...data,
                              commercial_and_timeline: {
                                ...data.commercial_and_timeline,
                                one_time_pricing: {
                                  ...data.commercial_and_timeline.one_time_pricing,
                                  items: updated,
                                  subtotal,
                                  discount_amount: discountAmount,
                                  total_payable: totalPayable,
                                },
                              },
                            });
                          }}
                          className="px-2 py-0.5 text-[10px] font-semibold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 rounded-lg flex items-center gap-1"
                        >
                          <Plus size={11} /> Add Item
                        </button>
                      </div>

                      <div className="space-y-2">
                        {data.commercial_and_timeline?.one_time_pricing?.items?.map((it, idx) => (
                          <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                            <input
                              type="text"
                              value={it.item}
                              onChange={(e) => {
                                const updated = [...data.commercial_and_timeline.one_time_pricing.items];
                                updated[idx].item = e.target.value;
                                setData({
                                  ...data,
                                  commercial_and_timeline: {
                                    ...data.commercial_and_timeline,
                                    one_time_pricing: { ...data.commercial_and_timeline.one_time_pricing, items: updated },
                                  },
                                });
                              }}
                              className="col-span-5 bg-[#18181B] border border-stone-700 rounded p-1 text-[11px]"
                              placeholder="Item Name"
                            />
                            <input
                              type="number"
                              value={it.unit_cost}
                              onChange={(e) => {
                                const cost = Number(e.target.value) || 0;
                                const updated = [...data.commercial_and_timeline.one_time_pricing.items];
                                updated[idx].unit_cost = cost;
                                updated[idx].total = cost * (updated[idx].units || 1);
                                const subtotal = updated.reduce((sum, item) => sum + (Number(item.total) || 0), 0);
                                const discPct = Number(data.commercial_and_timeline.one_time_pricing.discount_pct) || 0;
                                const discountAmount = Math.round((subtotal * discPct) / 100);
                                const totalPayable = Math.max(0, subtotal - discountAmount);

                                setData({
                                  ...data,
                                  commercial_and_timeline: {
                                    ...data.commercial_and_timeline,
                                    one_time_pricing: {
                                      ...data.commercial_and_timeline.one_time_pricing,
                                      items: updated,
                                      subtotal,
                                      discount_amount: discountAmount,
                                      total_payable: totalPayable,
                                    },
                                  },
                                });
                              }}
                              className="col-span-3 bg-[#18181B] border border-stone-700 rounded p-1 text-[11px]"
                              placeholder="Cost / Unit"
                            />
                            <input
                              type="number"
                              value={it.units}
                              onChange={(e) => {
                                const units = Number(e.target.value) || 1;
                                const updated = [...data.commercial_and_timeline.one_time_pricing.items];
                                updated[idx].units = units;
                                updated[idx].total = (updated[idx].unit_cost || 0) * units;
                                const subtotal = updated.reduce((sum, item) => sum + (Number(item.total) || 0), 0);
                                const discPct = Number(data.commercial_and_timeline.one_time_pricing.discount_pct) || 0;
                                const discountAmount = Math.round((subtotal * discPct) / 100);
                                const totalPayable = Math.max(0, subtotal - discountAmount);

                                setData({
                                  ...data,
                                  commercial_and_timeline: {
                                    ...data.commercial_and_timeline,
                                    one_time_pricing: {
                                      ...data.commercial_and_timeline.one_time_pricing,
                                      items: updated,
                                      subtotal,
                                      discount_amount: discountAmount,
                                      total_payable: totalPayable,
                                    },
                                  },
                                });
                              }}
                              className="col-span-3 bg-[#18181B] border border-stone-700 rounded p-1 text-[11px]"
                              placeholder="Units"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const updated = data.commercial_and_timeline.one_time_pricing.items.filter((_, i) => i !== idx);
                                const subtotal = updated.reduce((sum, item) => sum + (Number(item.total) || 0), 0);
                                const discPct = Number(data.commercial_and_timeline.one_time_pricing.discount_pct) || 0;
                                const discountAmount = Math.round((subtotal * discPct) / 100);
                                const totalPayable = Math.max(0, subtotal - discountAmount);

                                setData({
                                  ...data,
                                  commercial_and_timeline: {
                                    ...data.commercial_and_timeline,
                                    one_time_pricing: {
                                      ...data.commercial_and_timeline.one_time_pricing,
                                      items: updated,
                                      subtotal,
                                      discount_amount: discountAmount,
                                      total_payable: totalPayable,
                                    },
                                  },
                                });
                              }}
                              className="col-span-1 text-stone-500 hover:text-red-400 p-0.5"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        ))}
                      </div>

                      {/* One Time Calculations row */}
                      <div className="pt-2 border-t border-stone-800 grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] text-stone-400">Discount %</label>
                          <input
                            type="number"
                            value={data.commercial_and_timeline?.one_time_pricing?.discount_pct || 0}
                            onChange={(e) => {
                              const discPct = Number(e.target.value) || 0;
                              const otp = data.commercial_and_timeline.one_time_pricing;
                              const subtotal = otp.items.reduce((sum, it) => sum + (Number(it.total) || 0), 0);
                              const discountAmount = Math.round((subtotal * discPct) / 100);
                              const totalPayable = Math.max(0, subtotal - discountAmount);
                              setData({
                                ...data,
                                commercial_and_timeline: {
                                  ...data.commercial_and_timeline,
                                  one_time_pricing: {
                                    ...otp,
                                    subtotal,
                                    discount_pct: discPct,
                                    discount_amount: discountAmount,
                                    total_payable: totalPayable,
                                  },
                                },
                              });
                            }}
                            className="w-full bg-[#18181B] border border-stone-700 rounded p-1 text-[11px]"
                          />
                        </div>

                        <div className="flex items-end">
                          <button
                            type="button"
                            onClick={recalculateOneTimePricing}
                            className="w-full py-1 text-[11px] font-semibold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 rounded border border-orange-500/40"
                          >
                            Recalculate One-Time Totals
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* 2. SUBSCRIPTION PRICING TABLE (SECOND, BELOW ONE TIME PRICING) */}
                    <div className="p-3 bg-[#1F1F23] border border-stone-800 rounded-xl space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="text-[11px] font-bold text-stone-200 block">
                            Subscription Pricing Items
                          </label>
                          <span className="text-[10px] text-stone-400">Section 2 of Budget Estimates</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const currentItems = data.commercial_and_timeline?.monthly_pricing?.items || [];
                            const newItem = { item: 'New Subscription Item', unit_cost: 10000, months: 12, total: 120000 };
                            const updated = [...currentItems, newItem];
                            const subtotal = updated.reduce((sum, it) => sum + (Number(it.total) || 0), 0);
                            const discPct = Number(data.commercial_and_timeline?.monthly_pricing?.annual_discount_pct) || 0;
                            const discountAmount = Math.round((subtotal * discPct) / 100);
                            const totalPayable = Math.max(0, subtotal - discountAmount);

                            setData({
                              ...data,
                              commercial_and_timeline: {
                                ...data.commercial_and_timeline,
                                monthly_pricing: {
                                  ...data.commercial_and_timeline.monthly_pricing,
                                  items: updated,
                                  subtotal,
                                  annual_discount_amount: discountAmount,
                                  total_payable: totalPayable,
                                },
                              },
                            });
                          }}
                          className="px-2 py-0.5 text-[10px] font-semibold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 rounded-lg flex items-center gap-1"
                        >
                          <Plus size={11} /> Add Item
                        </button>
                      </div>

                      <div className="space-y-2">
                        {data.commercial_and_timeline?.monthly_pricing?.items?.map((it, idx) => (
                          <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                            <input
                              type="text"
                              value={it.item}
                              onChange={(e) => {
                                const updated = [...data.commercial_and_timeline.monthly_pricing.items];
                                updated[idx].item = e.target.value;
                                setData({
                                  ...data,
                                  commercial_and_timeline: {
                                    ...data.commercial_and_timeline,
                                    monthly_pricing: { ...data.commercial_and_timeline.monthly_pricing, items: updated },
                                  },
                                });
                              }}
                              className="col-span-5 bg-[#18181B] border border-stone-700 rounded p-1 text-[11px]"
                              placeholder="Plan Name"
                            />
                            <input
                              type="number"
                              value={it.unit_cost}
                              onChange={(e) => {
                                const cost = Number(e.target.value) || 0;
                                const updated = [...data.commercial_and_timeline.monthly_pricing.items];
                                updated[idx].unit_cost = cost;
                                updated[idx].total = cost * (updated[idx].months || 1);
                                const subtotal = updated.reduce((sum, item) => sum + (Number(item.total) || 0), 0);
                                const discPct = Number(data.commercial_and_timeline.monthly_pricing.annual_discount_pct) || 0;
                                const discountAmount = Math.round((subtotal * discPct) / 100);
                                const totalPayable = Math.max(0, subtotal - discountAmount);

                                setData({
                                  ...data,
                                  commercial_and_timeline: {
                                    ...data.commercial_and_timeline,
                                    monthly_pricing: {
                                      ...data.commercial_and_timeline.monthly_pricing,
                                      items: updated,
                                      subtotal,
                                      annual_discount_amount: discountAmount,
                                      total_payable: totalPayable,
                                    },
                                  },
                                });
                              }}
                              className="col-span-3 bg-[#18181B] border border-stone-700 rounded p-1 text-[11px]"
                              placeholder="Unit Cost"
                            />
                            <input
                              type="number"
                              value={it.months}
                              onChange={(e) => {
                                const months = Number(e.target.value) || 1;
                                const updated = [...data.commercial_and_timeline.monthly_pricing.items];
                                updated[idx].months = months;
                                updated[idx].total = (updated[idx].unit_cost || 0) * months;
                                const subtotal = updated.reduce((sum, item) => sum + (Number(item.total) || 0), 0);
                                const discPct = Number(data.commercial_and_timeline.monthly_pricing.annual_discount_pct) || 0;
                                const discountAmount = Math.round((subtotal * discPct) / 100);
                                const totalPayable = Math.max(0, subtotal - discountAmount);

                                setData({
                                  ...data,
                                  commercial_and_timeline: {
                                    ...data.commercial_and_timeline,
                                    monthly_pricing: {
                                      ...data.commercial_and_timeline.monthly_pricing,
                                      items: updated,
                                      subtotal,
                                      annual_discount_amount: discountAmount,
                                      total_payable: totalPayable,
                                    },
                                  },
                                });
                              }}
                              className="col-span-3 bg-[#18181B] border border-stone-700 rounded p-1 text-[11px]"
                              placeholder="Months"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const updated = data.commercial_and_timeline.monthly_pricing.items.filter((_, i) => i !== idx);
                                const subtotal = updated.reduce((sum, item) => sum + (Number(item.total) || 0), 0);
                                const discPct = Number(data.commercial_and_timeline.monthly_pricing.annual_discount_pct) || 0;
                                const discountAmount = Math.round((subtotal * discPct) / 100);
                                const totalPayable = Math.max(0, subtotal - discountAmount);

                                setData({
                                  ...data,
                                  commercial_and_timeline: {
                                    ...data.commercial_and_timeline,
                                    monthly_pricing: {
                                      ...data.commercial_and_timeline.monthly_pricing,
                                      items: updated,
                                      subtotal,
                                      annual_discount_amount: discountAmount,
                                      total_payable: totalPayable,
                                    },
                                  },
                                });
                              }}
                              className="col-span-1 text-stone-500 hover:text-red-400 p-0.5"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        ))}
                      </div>

                      {/* Subscription Calculations row */}
                      <div className="pt-2 border-t border-stone-800 grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] text-stone-400">Annual Discount %</label>
                          <input
                            type="number"
                            value={data.commercial_and_timeline?.monthly_pricing?.annual_discount_pct || 0}
                            onChange={(e) => {
                              const discPct = Number(e.target.value) || 0;
                              const mp = data.commercial_and_timeline.monthly_pricing;
                              const subtotal = mp.items.reduce((sum, it) => sum + (Number(it.total) || 0), 0);
                              const discountAmount = Math.round((subtotal * discPct) / 100);
                              const totalPayable = Math.max(0, subtotal - discountAmount);
                              setData({
                                ...data,
                                commercial_and_timeline: {
                                  ...data.commercial_and_timeline,
                                  monthly_pricing: {
                                    ...mp,
                                    subtotal,
                                    annual_discount_pct: discPct,
                                    annual_discount_amount: discountAmount,
                                    total_payable: totalPayable,
                                  },
                                },
                              });
                            }}
                            className="w-full bg-[#18181B] border border-stone-700 rounded p-1 text-[11px]"
                          />
                        </div>

                        <div className="flex items-end">
                          <button
                            type="button"
                            onClick={recalculateMonthlyPricing}
                            className="w-full py-1 text-[11px] font-semibold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 rounded border border-orange-500/40"
                          >
                            Recalculate Subscription Totals
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* 3. KEY POINTS TO NOTE & DURATION */}
                    <div className="p-3 bg-[#1F1F23] border border-stone-800 rounded-xl space-y-3">
                      <div>
                        <label className="block text-[11px] font-bold text-stone-200 mb-1">
                          Project Duration (e.g. 30 to 45 days, 60 to 90 days)
                        </label>
                        <input
                          type="text"
                          value={data.commercial_and_timeline?.project_duration || '30 to 45 days'}
                          onChange={(e) => {
                            const newDur = e.target.value;
                            setData({
                              ...data,
                              commercial_and_timeline: {
                                ...data.commercial_and_timeline,
                                project_duration: newDur,
                              },
                            });
                          }}
                          className="w-full bg-[#18181B] border border-stone-700 rounded-lg p-1.5 text-xs text-stone-100 focus:outline-none focus:border-orange-500 font-semibold"
                          placeholder="e.g. 30 to 45 days, 60 to 90 days"
                        />
                        <p className="text-[10px] text-stone-400 mt-1">
                          Controls the dynamic duration bullet point under Key Points to Note (Page 6).
                        </p>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <label className="text-[11px] font-bold text-stone-200">
                            Key Points to Note (Page 6)
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              const updated = [
                                ...(data.commercial_and_timeline?.key_points || []),
                                'New key point to note',
                              ];
                              setData({
                                ...data,
                                commercial_and_timeline: {
                                  ...data.commercial_and_timeline,
                                  key_points: updated,
                                },
                              });
                            }}
                            className="px-2 py-0.5 text-[10px] font-semibold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 rounded-lg flex items-center gap-1"
                          >
                            <Plus size={11} /> Add Point
                          </button>
                        </div>

                        <div className="space-y-1.5">
                          {data.commercial_and_timeline?.key_points?.map((kp, kpIdx) => (
                            <div key={kpIdx} className="flex items-center gap-2">
                              <span className="text-orange-500 font-bold">•</span>
                              <input
                                type="text"
                                value={kp}
                                onChange={(e) => {
                                  const updated = [...data.commercial_and_timeline.key_points];
                                  updated[kpIdx] = e.target.value;
                                  setData({
                                    ...data,
                                    commercial_and_timeline: {
                                      ...data.commercial_and_timeline,
                                      key_points: updated,
                                    },
                                  });
                                }}
                                className="flex-1 bg-[#18181B] border border-stone-800 rounded-lg p-1.5 text-[11px] text-stone-200 focus:outline-none focus:border-orange-500"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = data.commercial_and_timeline.key_points.filter((_, i) => i !== kpIdx);
                                  setData({
                                    ...data,
                                    commercial_and_timeline: {
                                      ...data.commercial_and_timeline,
                                      key_points: updated,
                                    },
                                  });
                                }}
                                className="text-stone-500 hover:text-red-400 p-1"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* 4. COMMERCIAL CONDITIONS (PAGE 7) */}
                    <div className="p-3 bg-[#1F1F23] border border-stone-800 rounded-xl space-y-2">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold text-stone-200">
                          Commercial Conditions (Page 7)
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const updated = [
                              ...(data.commercial_and_timeline?.commercial_terms || []),
                              'New commercial condition',
                            ];
                            setData({
                              ...data,
                              commercial_and_timeline: {
                                ...data.commercial_and_timeline,
                                commercial_terms: updated,
                              },
                            });
                          }}
                          className="px-2 py-0.5 text-[10px] font-semibold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 rounded-lg flex items-center gap-1"
                        >
                          <Plus size={11} /> Add Condition
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        {data.commercial_and_timeline?.commercial_terms?.map((ct, ctIdx) => (
                          <div key={ctIdx} className="flex items-start gap-2">
                            <span className="text-orange-500 font-bold mt-1.5">•</span>
                            <textarea
                              rows={2}
                              value={ct}
                              onChange={(e) => {
                                const updated = [...data.commercial_and_timeline.commercial_terms];
                                updated[ctIdx] = e.target.value;
                                setData({
                                  ...data,
                                  commercial_and_timeline: {
                                    ...data.commercial_and_timeline,
                                    commercial_terms: updated,
                                  },
                                });
                              }}
                              className="flex-1 bg-[#18181B] border border-stone-800 rounded-lg p-1.5 text-[11px] text-stone-200 focus:outline-none focus:border-orange-500"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const updated = data.commercial_and_timeline.commercial_terms.filter((_, i) => i !== ctIdx);
                                setData({
                                  ...data,
                                  commercial_and_timeline: {
                                    ...data.commercial_and_timeline,
                                    commercial_terms: updated,
                                  },
                                });
                              }}
                              className="text-stone-500 hover:text-red-400 p-1 mt-1"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* 4. BILLING SCHEDULE TAB */}
                {activeTab === 'billing' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between pb-2 border-b border-stone-800">
                      <div>
                        <label className="text-[12px] font-bold text-stone-200 block">
                          Billing Schedule Categories &amp; Terms
                        </label>
                        <span className="text-[10px] text-stone-400">
                          Edit category names, add new categories, and customize sub-items &amp; payment conditions.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const current = (data.billing_schedule?.sections && data.billing_schedule.sections.length > 0)
                            ? data.billing_schedule.sections
                            : (DEFAULT_THOB_PROPOSAL_DATA.billing_schedule.sections || []);
                          const updated = [
                            ...current,
                            {
                              title: 'New Billing Category:',
                              description: '',
                              items: ['New payment milestone or term'],
                            },
                          ];
                          setData({
                            ...data,
                            billing_schedule: {
                              ...data.billing_schedule,
                              sections: updated,
                            },
                          });
                        }}
                        className="px-2.5 py-1 text-[10px] font-semibold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 rounded-lg flex items-center gap-1 border border-orange-500/30 transition-colors"
                      >
                        <Plus size={12} /> Add Category
                      </button>
                    </div>

                    <div className="space-y-3">
                      {((data.billing_schedule?.sections && data.billing_schedule.sections.length > 0)
                        ? data.billing_schedule.sections
                        : (DEFAULT_THOB_PROPOSAL_DATA.billing_schedule.sections || [])
                      ).map((sec, sIdx) => {
                        const currentSections = (data.billing_schedule?.sections && data.billing_schedule.sections.length > 0)
                          ? data.billing_schedule.sections
                          : (DEFAULT_THOB_PROPOSAL_DATA.billing_schedule.sections || []);

                        return (
                          <div key={sIdx} className="p-3 bg-[#1F1F23] border border-stone-800 rounded-xl space-y-2.5">
                            {/* Category Title + Delete */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 flex-1">
                                <span className="text-[10px] font-mono text-orange-400 font-bold">{sIdx + 1}.</span>
                                <input
                                  type="text"
                                  value={sec.title}
                                  placeholder="Category Title (e.g. Project Initializing:)"
                                  onChange={(e) => {
                                    const updated = [...currentSections];
                                    updated[sIdx] = { ...updated[sIdx], title: e.target.value };
                                    setData({
                                      ...data,
                                      billing_schedule: { ...data.billing_schedule, sections: updated },
                                    });
                                  }}
                                  className="flex-1 bg-[#18181B] border border-stone-700 rounded-lg px-2 py-1.5 text-xs font-bold text-stone-100 focus:outline-none focus:border-orange-500"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = currentSections.filter((_, i) => i !== sIdx);
                                  setData({
                                    ...data,
                                    billing_schedule: { ...data.billing_schedule, sections: updated },
                                  });
                                }}
                                className="text-stone-500 hover:text-red-400 p-1 rounded"
                                title="Delete Category"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>

                            {/* Optional Description / Paragraph */}
                            <div>
                              <label className="block text-[10px] text-stone-400 mb-0.5">
                                Description / Paragraph (optional)
                              </label>
                              <textarea
                                rows={2}
                                value={sec.description || ''}
                                placeholder="Optional descriptive terms (e.g. advance payment scheduling terms)..."
                                onChange={(e) => {
                                  const updated = [...currentSections];
                                  updated[sIdx] = { ...updated[sIdx], description: e.target.value };
                                  setData({
                                    ...data,
                                    billing_schedule: { ...data.billing_schedule, sections: updated },
                                  });
                                }}
                                className="w-full bg-[#18181B] border border-stone-800 rounded-lg p-2 text-[11px] text-stone-200 focus:outline-none focus:border-orange-500"
                              />
                            </div>

                            {/* Sub-items / Points */}
                            <div className="pt-0.5">
                              <div className="flex items-center justify-between text-[10px] text-stone-400 mb-1">
                                <span className="font-semibold text-stone-300">Sub-category Items / Points:</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated = [...currentSections];
                                    const items = [...(updated[sIdx].items || []), 'New payment point'];
                                    updated[sIdx] = { ...updated[sIdx], items };
                                    setData({
                                      ...data,
                                      billing_schedule: { ...data.billing_schedule, sections: updated },
                                    });
                                  }}
                                  className="text-orange-400 hover:underline flex items-center gap-0.5"
                                >
                                  <Plus size={10} /> Add item
                                </button>
                              </div>

                              <div className="space-y-1.5">
                                {(sec.items || []).map((it, itemIdx) => (
                                  <div key={itemIdx} className="flex items-center gap-1.5">
                                    <span className="text-orange-500 text-xs font-bold">•</span>
                                    <input
                                      type="text"
                                      value={it}
                                      placeholder="Sub-item text"
                                      onChange={(e) => {
                                        const updated = [...currentSections];
                                        const items = [...(updated[sIdx].items || [])];
                                        items[itemIdx] = e.target.value;
                                        updated[sIdx] = { ...updated[sIdx], items };
                                        setData({
                                          ...data,
                                          billing_schedule: { ...data.billing_schedule, sections: updated },
                                        });
                                      }}
                                      className="flex-1 bg-[#18181B] border border-stone-800 rounded p-1.5 text-[11px] text-stone-200 focus:outline-none focus:border-orange-500"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const updated = [...currentSections];
                                        const items = (updated[sIdx].items || []).filter((_, i) => i !== itemIdx);
                                        updated[sIdx] = { ...updated[sIdx], items };
                                        setData({
                                          ...data,
                                          billing_schedule: { ...data.billing_schedule, sections: updated },
                                        });
                                      }}
                                      className="text-stone-600 hover:text-red-400 p-0.5"
                                      title="Remove item"
                                    >
                                      <Trash2 size={11} />
                                    </button>
                                  </div>
                                ))}
                                {(!sec.items || sec.items.length === 0) && !sec.description && (
                                  <div className="text-[10px] text-stone-600 italic">No sub-items yet. Click &quot;Add item&quot; or enter a description above.</div>
                                )}
                              </div>
                            </div>

                            {/* Optional Footer Note */}
                            <div>
                              <label className="block text-[10px] text-stone-400 mb-0.5">
                                Footer Note (optional, italic)
                              </label>
                              <input
                                type="text"
                                value={sec.note || ''}
                                placeholder="Optional italic note (e.g. DPIIT/MSME certificate notice)..."
                                onChange={(e) => {
                                  const updated = [...currentSections];
                                  updated[sIdx] = { ...updated[sIdx], note: e.target.value };
                                  setData({
                                    ...data,
                                    billing_schedule: { ...data.billing_schedule, sections: updated },
                                  });
                                }}
                                className="w-full bg-[#18181B] border border-stone-800 rounded p-1.5 text-[10px] text-stone-400 italic focus:outline-none focus:border-orange-500"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}


                {/* 5. SIGNATURES TAB */}
                {activeTab === 'signatures' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-stone-200 mb-1">
                          Executive Name
                        </label>
                        <input
                          type="text"
                          value={data.executive_name || ''}
                          onChange={(e) => setData({ ...data, executive_name: e.target.value })}
                          className="w-full bg-[#1F1F23] border border-stone-700 rounded-xl p-2 text-stone-100 focus:outline-none focus:border-orange-500 font-semibold"
                          placeholder="Utkarsh"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-stone-200 mb-1">
                          Client Name
                        </label>
                        <input
                          type="text"
                          value={data.client_name || ''}
                          onChange={(e) => setData({ ...data, client_name: e.target.value })}
                          className="w-full bg-[#1F1F23] border border-stone-700 rounded-xl p-2 text-stone-100 focus:outline-none focus:border-orange-500 font-semibold"
                          placeholder="Company Name"
                        />
                      </div>
                    </div>

                    {/* Attached signatures preview */}
                    <div className="p-3 bg-[#1F1F23] border border-stone-800 rounded-xl space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-stone-200">
                          Digital Signature &amp; Official Seal
                        </span>
                        <button
                          type="button"
                          onClick={() => setSigModalOpen(true)}
                          className="px-2.5 py-1 text-[10px] font-semibold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 rounded-lg flex items-center gap-1"
                        >
                          <Sparkles size={11} /> Choose / Draw
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="border border-stone-800 rounded-xl p-2 bg-[#18181B] text-center">
                          <span className="text-[10px] text-stone-400 block mb-1">Signature</span>
                          {data.signature_url ? (
                            <img
                              src={data.signature_url}
                              alt="Signature"
                              className="h-12 object-contain mx-auto"
                            />
                          ) : (
                            <span className="text-[10px] text-stone-600 italic">None selected</span>
                          )}
                        </div>

                        <div className="border border-stone-800 rounded-xl p-2 bg-[#18181B] text-center">
                          <span className="text-[10px] text-stone-400 block mb-1">Company Seal</span>
                          {data.stamp_url ? (
                            <img
                              src={data.stamp_url}
                              alt="Stamp"
                              className="h-12 object-contain mx-auto"
                            />
                          ) : (
                            <span className="text-[10px] text-stone-600 italic">None selected</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* RIGHT PANE: Live Paginated Document Preview */}
          <div className="flex-1 flex flex-col bg-[#262626] overflow-hidden relative">
            
            {/* Preview Toolbar */}
            <div className="px-4 py-2 border-b border-stone-800 bg-[#1C1917] flex items-center justify-between text-xs text-stone-400">
              <div className="flex items-center gap-2">
                <FileText size={14} className="text-orange-500" />
                <span className="font-semibold text-stone-200">Live Paginated PDF Preview</span>
                <span className="text-[10px] text-stone-500">Auto-Reflow Active</span>
              </div>

              {/* Zoom Controls */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setZoom((prev) => Math.max(50, prev - 10))}
                  className="p-1 hover:text-white hover:bg-stone-800 rounded"
                  title="Zoom Out"
                >
                  <ZoomOut size={13} />
                </button>
                <span className="text-[10px] font-mono text-stone-300 w-9 text-center">{zoom}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((prev) => Math.min(130, prev + 10))}
                  className="p-1 hover:text-white hover:bg-stone-800 rounded"
                  title="Zoom In"
                >
                  <ZoomIn size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(85)}
                  className="p-1 hover:text-white hover:bg-stone-800 rounded ml-1"
                  title="Reset Zoom"
                >
                  <Maximize2 size={13} />
                </button>
              </div>
            </div>

            {/* Iframe Viewport with dynamic scale */}
            <div
              ref={previewContainerRef}
              className="flex-1 overflow-auto p-4 flex justify-center custom-scrollbar"
            >
              <div
                style={{
                  transform: `scale(${zoom / 100})`,
                  transformOrigin: 'top center',
                  transition: 'transform 0.15s ease-out',
                }}
                className="w-[210mm] shadow-2xl"
              >
                <iframe
                  ref={iframeRef}
                  title="Proposal Dynamic Preview"
                  srcDoc={previewHtml}
                  className="w-[210mm] min-h-[4200mm] border-none bg-white rounded-md shadow-2xl"
                  sandbox="allow-same-origin allow-scripts"
                  onLoad={handleIframeLoad}
                />
              </div>
            </div>
          </div>
        </div>

      </div>

      {/* Signature & Stamp Modal */}
      <DigitalSignatureModal
        isOpen={sigModalOpen}
        onClose={() => setSigModalOpen(false)}
        onSelectSignature={(url) => setData((prev) => ({ ...prev, signature_url: url }))}
        onSelectStamp={(url) => setData((prev) => ({ ...prev, stamp_url: url }))}
      />
    </div>
  );
}
