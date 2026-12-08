import { useState } from 'react';
import { 
  CheckCircle2, XCircle, AlertCircle, Edit3, ShieldCheck, 
  Sparkles, Paperclip, Check, Loader2, ExternalLink, MessageSquare, Send, RotateCcw 
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../api/proposals';
import { useAuthStore } from '../store/auth';
import DigitalSignatureModal from './DigitalSignatureModal';
import { openProposalPdf } from '../lib/proposalDetails';
import type { NativeProposal } from '../api/proposals';

interface ProposalApprovalBannerProps {
  proposal: NativeProposal;
  onSuccess?: () => void;
  onOpenLiveEditor?: () => void;
}

const REVISION_PRESETS = [
  'Adjust pricing & discounts',
  'Update payment milestones',
  'Modify scope of work details',
  'Extend validity period',
];

export default function ProposalApprovalBanner({
  proposal,
  onSuccess,
  onOpenLiveEditor,
}: ProposalApprovalBannerProps) {
  const { user } = useAuthStore();
  const [loading, setLoading] = useState(false);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [sigModalOpen, setSigModalOpen] = useState(false);

  const [signatureUrl, setSignatureUrl] = useState<string | null>(proposal.signature_url || null);
  const [sowFiles, setSowFiles] = useState<File[]>([]);

  // Approval applies to the current version: v1, or a revision (v2+) after negotiation
  const awaitingSend = !proposal.current_version_sent;
  const isPendingApproval = proposal.status === 'pending_approval' && awaitingSend;
  const isApprovedReadyForDispatch = proposal.status === 'approved' && awaitingSend;
  const isRejected = proposal.status === 'rejected' && awaitingSend;
  const isRevision = proposal.current_version > 1;
  const revisionChanges: string[] = proposal.revision_changes ?? [];

  const isCreator = user?.username === proposal.created_by;
  const isApprover = Boolean(user?.modules?.includes('proposal_approval'));
  const isAdmin = user?.role === 'admin';

  const canApprove = isApprover;
  const canDispatch = isCreator || isAdmin;
  const canResubmit = isCreator;

  if (!isPendingApproval && !isApprovedReadyForDispatch && !isRejected) return null;

  const hasSignature = Boolean(signatureUrl);

  const handleApprove = async () => {
    if (!signatureUrl) {
      toast.error('Digital Signature is required before approving! Please attach your signature first.');
      setSigModalOpen(true);
      return;
    }
    setLoading(true);
    try {
      await api.post(`/proposals/${proposal.id}/approve`, {
        comment: 'Approved & Signed off by Authority',
        signature_url: signatureUrl,
        auto_send: false,
      });
      toast.success('Proposal approved! Sales Executive notified to dispatch.');
      if (onSuccess) onSuccess();
    } catch (err: any) {
      toast.error(err.response?.data?.detail || 'Failed to approve proposal');
    } finally {
      setLoading(false);
    }
  };

  const handleDispatch = async () => {
    setLoading(true);
    try {
      await api.post(`/proposals/${proposal.id}/dispatch`);
      toast.success('Proposal dispatched to client via email!');
      if (onSuccess) onSuccess();
    } catch (err: any) {
      toast.error(err.response?.data?.detail || 'Failed to dispatch proposal');
    } finally {
      setLoading(false);
    }
  };

  const handleResubmit = async () => {
    setLoading(true);
    try {
      if (sowFiles.length > 0) {
        const fd = new FormData();
        sowFiles.forEach((f) => fd.append('files', f));
        await api.post(`/proposals/${proposal.id}/resubmit`, fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      } else {
        await api.post(`/proposals/${proposal.id}/resubmit`);
      }
      toast.success('Proposal resubmitted for Authority approval!');
      setSowFiles([]);
      if (onSuccess) onSuccess();
    } catch (err: any) {
      toast.error(err.response?.data?.detail || 'Failed to resubmit proposal');
    } finally {
      setLoading(false);
    }
  };

  const handleRejectSubmit = async () => {
    if (!rejectReason.trim()) {
      toast.error('Please enter a revision reason');
      return;
    }
    setLoading(true);
    try {
      await api.post(`/proposals/${proposal.id}/reject`, {
        reason: rejectReason,
      });
      toast.success('Proposal returned for revisions');
      setRejectModalOpen(false);
      if (onSuccess) onSuccess();
    } catch (err: any) {
      toast.error(err.response?.data?.detail || 'Failed to request revisions');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className={`relative overflow-hidden backdrop-blur-xl border rounded-2xl p-4 sm:p-5 mb-6 text-foreground shadow-lg transition-all duration-300 ${
        isRejected
          ? 'bg-gradient-to-r from-red-500/15 via-amber-500/10 to-orange-500/15 border-red-500/30 dark:border-red-500/25 shadow-red-500/5 hover:border-red-500/40'
          : isApprovedReadyForDispatch
          ? 'bg-gradient-to-r from-emerald-500/15 via-emerald-500/10 to-teal-500/15 border-emerald-500/30 dark:border-emerald-500/25 shadow-emerald-500/5 hover:border-emerald-500/40'
          : 'bg-gradient-to-r from-amber-500/15 via-amber-500/10 to-orange-500/15 border-amber-500/30 dark:border-amber-500/25 shadow-amber-500/5 hover:border-amber-500/40'
      }`}>
        {/* Ambient light overlay */}
        <div className={`absolute -top-24 -left-24 w-48 h-48 rounded-full blur-3xl pointer-events-none ${
          isRejected ? 'bg-red-500/20' : isApprovedReadyForDispatch ? 'bg-emerald-500/20' : 'bg-amber-500/20'
        }`} />
        <div className={`absolute -bottom-24 -right-24 w-48 h-48 rounded-full blur-3xl pointer-events-none ${
          isRejected ? 'bg-orange-500/20' : isApprovedReadyForDispatch ? 'bg-teal-500/20' : 'bg-orange-500/20'
        }`} />

        <div className="relative flex flex-col gap-4">
          {/* Header & Meta */}
          <div className="flex items-start gap-3 sm:gap-3.5 min-w-0 flex-1">
            <div className={`p-2 sm:p-2.5 border rounded-xl shrink-0 mt-0.5 shadow-sm ${
              isRejected
                ? 'bg-gradient-to-br from-red-500/30 to-amber-600/20 border-red-500/30 text-red-500 dark:text-red-400'
                : isApprovedReadyForDispatch
                ? 'bg-gradient-to-br from-emerald-500/30 to-teal-600/20 border-emerald-500/30 text-emerald-500 dark:text-emerald-400'
                : 'bg-gradient-to-br from-amber-500/30 to-amber-600/20 border-amber-500/30 text-amber-500 dark:text-amber-400'
            }`}>
              {isRejected ? (
                <AlertCircle size={24} className="animate-bounce" />
              ) : (
                <ShieldCheck size={24} className="animate-pulse" />
              )}
            </div>
            <div className="space-y-1 min-w-0 flex-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h3 className={`font-extrabold text-sm tracking-tight ${
                  isRejected 
                    ? 'text-red-400 dark:text-red-300' 
                    : isApprovedReadyForDispatch 
                    ? 'text-emerald-400 dark:text-emerald-300' 
                    : 'text-amber-400 dark:text-amber-300'
                }`}>
                  {isRejected
                    ? (isCreator 
                        ? 'Revisions Requested by Authority' 
                        : 'Revisions Requested — Awaiting Sales Rep Resubmission')
                    : isApprovedReadyForDispatch 
                    ? (canDispatch && (isCreator || !isApprover) 
                        ? 'Proposal Approved — Ready for Client Dispatch' 
                        : 'Proposal Approved — Awaiting Client Dispatch')
                    : (canApprove 
                        ? 'Awaiting Internal Authority Approval' 
                        : 'Submitted for Authority Approval')
                  }
                  {isRevision && (
                    <span className="ml-2 text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-white/10 border border-white/20 align-middle">
                      Revision v{proposal.current_version}
                    </span>
                  )}
                </h3>
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] font-bold border rounded-full ${
                  isRejected
                    ? 'bg-red-500/25 border-red-500/40 text-red-300 dark:text-red-200 shadow-sm'
                    : isApprovedReadyForDispatch
                    ? 'bg-emerald-500/25 border-emerald-500/40 text-emerald-300 dark:text-emerald-200 shadow-sm'
                    : 'bg-amber-500/25 border-amber-500/40 text-amber-300 dark:text-amber-200 shadow-sm'
                }`}>
                  <span className="relative flex h-1.5 w-1.5">
                    <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                      isRejected ? 'bg-red-400' : isApprovedReadyForDispatch ? 'bg-emerald-400' : 'bg-amber-400'
                    }`} />
                    <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${
                      isRejected ? 'bg-red-400' : isApprovedReadyForDispatch ? 'bg-emerald-400' : 'bg-amber-400'
                    }`} />
                  </span>
                  {isRejected 
                    ? (isCreator ? 'Action Required: Edit & Resubmit' : `Waiting on ${proposal.created_by_name || proposal.created_by}`) 
                    : isApprovedReadyForDispatch 
                    ? (canDispatch && (isCreator || !isApprover) ? 'Sales Executive Action Needed' : `Waiting on ${proposal.created_by_name || proposal.created_by}`) 
                    : (canApprove ? 'Admin & Accounts Sign-Off' : 'Under Authority Review')
                  }
                </span>
              </div>
              <p className="text-xs text-amber-100/90 dark:text-amber-100/90 leading-relaxed font-medium">
                {isRejected ? (
                  isCreator ? (
                    <>
                      Authority Note: <strong className="text-red-300 dark:text-red-200 font-bold">{proposal.rejection_reason || 'Revisions requested prior to sign-off.'}</strong>
                      <br />Make the requested changes in the PDF customizer and resubmit for approval.
                    </>
                  ) : (
                    <>
                      Revisions requested: <strong className="text-red-300 dark:text-red-200 font-bold">{proposal.rejection_reason || 'Revisions requested prior to sign-off.'}</strong>
                      <br />Awaiting <strong className="text-white font-bold">{proposal.created_by_name || proposal.created_by}</strong> to update the proposal and resubmit for your approval.
                    </>
                  )
                ) : isApprovedReadyForDispatch ? (
                  canDispatch && (isCreator || !isApprover) ? (
                    <>
                      Approved by <strong className="text-white font-bold">{proposal.approver_name || proposal.approver_username || 'Authority'}</strong>. 
                      Finalized document & signature attached. As Sales Executive, click below to dispatch email to client.
                    </>
                  ) : (
                    <>
                      Approved by <strong className="text-white font-bold">{proposal.approver_name || proposal.approver_username || 'Authority'}</strong>. 
                      Signature attached. Awaiting <strong className="text-white font-bold">{proposal.created_by_name || proposal.created_by}</strong> to dispatch email to client.
                    </>
                  )
                ) : (
                  canApprove ? (
                    <>
                      Submitted by <strong className="text-white font-bold">{proposal.created_by_name || proposal.created_by}</strong>. 
                      Review document structure, custom pricing & signature prior to approval.
                    </>
                  ) : (
                    <>
                      Submitted by you. Awaiting sign-off and approval from Authority (<strong className="text-white font-bold">{proposal.approver_name || 'Admin & Accounts Team'}</strong>).
                    </>
                  )
                )}
              </p>

              {/* What changed in this revision — so approvers see the negotiation outcome */}
              {isRevision && (proposal.revision_note || revisionChanges.length > 0) && (
                <div className="pt-1.5 text-xs text-amber-100/90">
                  {proposal.revision_note && (
                    <p><span className="font-semibold">Why:</span> {proposal.revision_note}</p>
                  )}
                  {revisionChanges.length > 0 && (
                    <ul className="list-disc ml-4 mt-0.5 space-y-0.5 sm:space-y-0 sm:grid sm:grid-cols-2 sm:gap-x-8 sm:gap-y-0.5">
                      {revisionChanges.map((c) => <li key={c}>{c}</li>)}
                    </ul>
                  )}
                </div>
              )}

              {/* Saved Attachments Chip List — the proposal PDF itself is generated at send time */}
              {isRevision ? (
                <div className="pt-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-start gap-1 max-w-full px-2.5 py-1 bg-amber-500/10 border border-amber-400/30 rounded-lg text-amber-200 text-[11px]">
                    <Paperclip size={11} className="shrink-0 mt-0.5" /> Revised proposal PDF (v{proposal.current_version}) — sent as a reply in the original email thread
                  </span>
                </div>
              ) : (
              <div className="pt-1.5 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-amber-200 flex items-center gap-1 text-[11px]">
                  <Paperclip size={12} className={isApprovedReadyForDispatch ? 'text-emerald-400' : 'text-amber-400'} />
                  {proposal.attachments_available === false ? 'Saved attachments unavailable (configure S3)' : `Saved attachments (${proposal.saved_attachments?.length ?? 0}):`}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-500/10 border border-amber-400/30 rounded-lg text-amber-200 text-[11px]">
                  Proposal PDF (generation not migrated)
                </span>
                {proposal.saved_attachments?.map((filename: string, i: number) => (
                  <button
                    key={i}
                    onClick={() => openProposalPdf(`/proposals/${proposal.id}/saved-attachments/${encodeURIComponent(filename)}`, true)}
                    className="inline-flex items-center gap-1 max-w-full px-2.5 py-1 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 rounded-lg text-amber-200 text-[11px] font-mono transition-all group hover:scale-[1.02]"
                  >
                    <span className="truncate">{filename}</span>
                    <ExternalLink size={10} className="shrink-0 text-amber-400 opacity-80 group-hover:opacity-100 transition-opacity" />
                  </button>
                ))}
              </div>
              )}
            </div>
          </div>

          {/* Interactive Action Button Group */}
          <div className="flex flex-wrap items-stretch sm:items-center sm:justify-end gap-2 sm:gap-2.5 pt-4 border-t border-white/10 empty:hidden [&>button]:flex-1 sm:[&>button]:flex-none [&>button]:justify-center [&>button]:whitespace-nowrap">
            {onOpenLiveEditor && ((isPendingApproval && canApprove) || (isRejected && canResubmit) || isApprovedReadyForDispatch) && (
              <button
                type="button"
                onClick={onOpenLiveEditor}
                className="px-3.5 py-2 text-xs font-semibold border border-amber-500/30 bg-card/80 hover:bg-card text-foreground rounded-xl transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] flex items-center gap-1.5 shadow-sm"
              >
                <Edit3 size={14} className={isRejected ? 'text-red-400' : isApprovedReadyForDispatch ? 'text-emerald-400' : 'text-amber-400'} />
                <span>{isApprovedReadyForDispatch ? 'View PDF' : 'View / Edit PDF'}</span>
              </button>
            )}

            {isRejected && canResubmit && (
              <button
                type="button"
                onClick={handleResubmit}
                disabled={loading}
                className="px-5 py-2 text-xs font-extrabold bg-gradient-to-r from-orange-600 via-amber-600 to-orange-500 hover:from-orange-500 hover:to-amber-500 text-white rounded-xl transition-all duration-200 shadow-lg shadow-orange-500/25 hover:shadow-orange-500/40 hover:scale-[1.03] active:scale-[0.98] flex items-center gap-2 disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Resubmitting…</span>
                  </>
                ) : (
                  <>
                    <RotateCcw size={14} />
                    <span>Resubmit for Authority Approval</span>
                  </>
                )}
              </button>
            )}

            {isPendingApproval && canApprove && (
              <>
                <button
                  type="button"
                  onClick={() => setSigModalOpen(true)}
                  className={`px-3.5 py-2 text-xs font-semibold border rounded-xl transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] flex items-center gap-1.5 shadow-sm ${
                    hasSignature
                      ? 'border-emerald-500/50 bg-emerald-500/25 text-emerald-300 dark:text-emerald-200 hover:bg-emerald-500/35 font-bold'
                      : 'border-amber-400/80 bg-amber-500/30 text-amber-200 dark:text-amber-100 hover:bg-amber-500/40 font-extrabold shadow-md shadow-amber-500/20 animate-pulse'
                  }`}
                >
                  {hasSignature ? (
                    <>
                      <Check size={14} className="text-emerald-400 font-bold" />
                      <span>Signature Attached</span>
                    </>
                  ) : (
                    <>
                      <Sparkles size={14} className="text-amber-400" />
                      <span>Attach Signature First</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setRejectModalOpen(true)}
                  disabled={loading}
                  className="px-3.5 py-2 text-xs font-semibold text-red-300 dark:text-red-200 bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 rounded-xl transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] flex items-center gap-1.5 disabled:opacity-50"
                >
                  <XCircle size={14} className="text-red-400" />
                  <span>Request Edits</span>
                </button>

                <button
                  type="button"
                  onClick={handleApprove}
                  disabled={loading}
                  title={!hasSignature ? 'Please attach digital signature first' : 'Approve Proposal'}
                  className={`px-4 py-2 text-xs font-bold rounded-xl transition-all duration-200 flex items-center gap-2 ${
                    hasSignature
                      ? 'bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white shadow-md shadow-emerald-500/20 hover:shadow-lg hover:shadow-emerald-500/30 hover:scale-[1.02] active:scale-[0.98]'
                      : 'bg-stone-800 text-stone-200 border border-stone-600/80 hover:bg-stone-700 hover:text-white shadow-sm cursor-pointer'
                  }`}
                >
                  {loading ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>Approving…</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={14} className={hasSignature ? 'text-white' : 'text-stone-400'} />
                      <span>Approve Proposal</span>
                    </>
                  )}
                </button>
              </>
            )}

            {isApprovedReadyForDispatch && canDispatch && (isCreator || !isApprover) && (
              <button
                type="button"
                onClick={handleDispatch}
                disabled={loading}
                className="px-5 py-2 text-xs font-extrabold bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl transition-all duration-200 shadow-lg shadow-emerald-500/25 hover:shadow-emerald-500/40 hover:scale-[1.03] active:scale-[0.98] flex items-center gap-2 disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Sending Email to Client…</span>
                  </>
                ) : (
                  <>
                    <Send size={14} className="animate-pulse" />
                    <span>Dispatch to Client via Email</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Reject / Revision Modal */}
      {rejectModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-card text-card-foreground border border-border rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4 animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-foreground flex items-center gap-2">
                <AlertCircle className="text-red-500" size={20} />
                <span>Request Revisions / Edits</span>
              </h3>
              <button
                type="button"
                onClick={() => setRejectModalOpen(false)}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <XCircle size={18} />
              </button>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              Send explicit instructions to <strong className="text-foreground">{proposal.created_by}</strong> on what needs adjustment prior to sign-off:
            </p>

            {/* Quick feedback tags */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Quick Presets</label>
              <div className="flex flex-wrap gap-1.5">
                {REVISION_PRESETS.map((preset, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setRejectReason((prev) => (prev ? `${prev}. ${preset}` : preset))}
                    className="text-[11px] px-2.5 py-1 rounded-lg border border-border surface hover:bg-muted text-muted-foreground hover:text-foreground transition-all"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Detailed Note</label>
              <textarea
                rows={4}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g. Adjust discount to 15% and verify payment milestone terms..."
                className="w-full p-3 text-xs rounded-xl border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all resize-y"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setRejectModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold border border-border rounded-xl hover:bg-muted transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRejectSubmit}
                disabled={loading}
                className="px-4 py-2 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-xl transition-all shadow-md shadow-red-600/20 disabled:opacity-50 flex items-center gap-1.5"
              >
                {loading ? <Loader2 size={13} className="animate-spin" /> : <MessageSquare size={13} />}
                <span>Send Feedback</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Signature Selector Modal */}
      <DigitalSignatureModal
        isOpen={sigModalOpen}
        onClose={() => setSigModalOpen(false)}
        onSelectSignature={(sig) => setSignatureUrl(sig)}
      />
    </>
  );
}
