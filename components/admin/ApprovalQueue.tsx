import React, { useState } from 'react';
import { Check, X, User, Image, ExternalLink } from 'lucide-react';
import { useToast } from '../ToastProvider';

interface ApprovalQueueProps {
  pendingDoctors: any[];
  onApprove: (id: string, evidence:string, agreement:string) => Promise<{ success: boolean; error?: string }>;
  onReject: (id: string, reason: string) => Promise<{ success: boolean; error?: string }>;
}

export const ApprovalQueue: React.FC<ApprovalQueueProps> = ({ pendingDoctors, onApprove, onReject }) => {
  const { showToast } = useToast();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [verification,setVerification]=useState<string|null>(null);
  const [evidence,setEvidence]=useState(''),[agreement,setAgreement]=useState(''),[checked,setChecked]=useState(false),[busy,setBusy]=useState(false);
  const handleApprove = async (id: string) => {
    if(!checked || evidence.trim().length<10 || agreement.trim().length<4 || busy)return;
    setBusy(true);
    const result = await onApprove(id,evidence.trim(),agreement.trim());
    setBusy(false);
    if (result.success) {
      setVerification(null);setEvidence('');setAgreement('');setChecked(false);showToast('Verification recorded and doctor approved', 'success');
    } else {
      showToast(result.error || 'Failed to approve doctor', 'error');
    }
  };

  const [rejecting,setRejecting]=useState<string|null>(null);
  const [rejectReason,setRejectReason]=useState('');
  const handleReject = async (id: string) => {
    if (rejectReason.trim().length < 3) { showToast('Enter a rejection reason the doctor will see', 'error'); return; }
    const result = await onReject(id, rejectReason.trim());
    if (result.success) { setRejecting(null); setRejectReason(''); }
    if (result.success) {
      showToast('Doctor application rejected', 'warning');
    } else {
      showToast(result.error || 'Failed to reject doctor', 'error');
    }
  };

  return (
    <div className="bg-white rounded-ds-lg shadow-ds-soft overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-500 delay-100">
      <div className="p-6 border-b border-ink-50 bg-ink-50/50 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-display font-black text-ink-800">Pending Doctor Approvals</h2>
          <p className="text-xs font-bold text-ink-500 mt-1">Review new registrations before they go live on the platform.</p>
        </div>
        <div className="px-3 py-1 bg-amber-100 text-amber-700 rounded-full text-xs font-black">
          {pendingDoctors.length} Pending
        </div>
      </div>

      {verification && <form onSubmit={e=>{e.preventDefault();void handleApprove(verification);}} className="m-4 rounded-xl border p-4 space-y-3"><h3 className="font-bold">Record verification before publishing</h3><p>Check BMDC registration against the official register, identity documents and the actual chamber. Store evidence privately; enter its reference here.</p><label className="block">Evidence / checklist reference<input required minLength={10} value={evidence} onChange={e=>setEvidence(e.target.value)} className="block w-full rounded border p-2"/></label><label className="block">Signed chamber agreement reference<input required minLength={4} value={agreement} onChange={e=>setAgreement(e.target.value)} className="block w-full rounded border p-2"/></label><label className="block"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/> I checked current BMDC registration, matching identity and the chamber.</label><div className="flex gap-4"><button disabled={busy || !checked || evidence.trim().length<10 || agreement.trim().length<4} className="rounded bg-teal-700 px-4 py-2 text-white disabled:opacity-50">{busy?'Saving…':'Record verification and approve'}</button><button type="button" onClick={()=>setVerification(null)}>Cancel</button></div></form>}
      {pendingDoctors.length === 0 ? (
        <div className="p-12 text-center text-ink-400">
          <div className="w-16 h-16 bg-ink-50 rounded-full flex items-center justify-center mx-auto mb-4">
            <Check size={32} className="text-ink-300" />
          </div>
          <p className="font-bold text-ink-500">You're all caught up!</p>
          <p className="text-sm">There are no pending doctor applications.</p>
        </div>
      ) : (
        <div className="divide-y divide-ink-50">
          {pendingDoctors.map(doctor => (
            <div key={doctor.id} className="p-5">
              <div className="flex items-start gap-4">
                {/* Profile + ID photos */}
                <div className="flex gap-3 shrink-0">
                  <div className="w-14 h-14 rounded-xl bg-ink-100 overflow-hidden border border-ink-200">
                    {doctor.image_url ? (
                      <img src={doctor.image_url} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-ink-400"><User size={24} /></div>
                    )}
                  </div>
                  {doctor.id_photo_url && (
                    <a href={doctor.id_photo_url} target="_blank" rel="noreferrer" title="View ID photo" className="w-14 h-14 rounded-xl bg-medical-50 overflow-hidden border border-medical-200 relative group">
                      <img src={doctor.id_photo_url} alt="ID" className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-navy-900/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <ExternalLink size={14} className="text-white" />
                      </div>
                    </a>
                  )}
                </div>

                {/* Info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-black text-ink-800 text-base">{doctor.full_name}</p>
                      <p className="text-xs font-bold text-medical-600">{doctor.specialty || 'General'}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => { setRejecting(doctor.id); setRejectReason(''); }}
                        className="p-2 border border-ink-200 text-ink-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 rounded-full transition-all"
                        title="Reject"
                      >
                        <X size={18} />
                      </button>
                      <button
                        onClick={() => {setVerification(doctor.id);setChecked(false);setEvidence('');setAgreement('');}}
                        className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs rounded-full shadow-lg shadow-teal-500/20 active:scale-95 transition-all flex items-center gap-2"
                      >
                        <Check size={16} /> Verify
                      </button>
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap gap-2">
                    <span className="text-[10px] font-black text-ink-500 bg-ink-100 px-2 py-0.5 rounded-lg">BMDC: {doctor.bmdc_number}</span>
                    <span className="text-[10px] font-black text-ink-500 bg-ink-100 px-2 py-0.5 rounded-lg">{doctor.degrees || 'MBBS'}</span>
                    {doctor.email && <span className="text-[10px] font-black text-ink-500 bg-ink-100 px-2 py-0.5 rounded-lg">{doctor.email}</span>}
                    <span className="text-[10px] font-black text-ink-400 bg-ink-50 px-2 py-0.5 rounded-lg">{new Date(doctor.created_at).toLocaleDateString()}</span>
                  </div>

                  {rejecting === doctor.id && (
                    <form className="mt-3 space-y-2 rounded-xl border border-red-200 bg-red-50 p-3" onSubmit={e => { e.preventDefault(); void handleReject(doctor.id); }}>
                      <label className="block text-xs font-bold">Rejection reason (shown to the doctor at sign-in)
                        <textarea required minLength={3} maxLength={500} value={rejectReason} onChange={e => setRejectReason(e.target.value)} className="mt-1 block w-full rounded border p-2" placeholder="e.g. BMDC number does not match the uploaded ID" />
                      </label>
                      <div className="flex gap-3">
                        <button disabled={rejectReason.trim().length < 3} className="rounded bg-red-700 px-4 py-2 text-white disabled:opacity-50">Reject application</button>
                        <button type="button" onClick={() => setRejecting(null)}>Cancel</button>
                      </div>
                    </form>
                  )}
                  {/* ID photo expanded view */}
                  {doctor.id_photo_url && (
                    <div className="mt-3">
                      <button
                        onClick={() => setExpandedId(expandedId === doctor.id ? null : doctor.id)}
                        className="text-[11px] font-black text-medical-600 hover:underline flex items-center gap-1"
                      >
                        <Image size={12} /> {expandedId === doctor.id ? 'Hide ID Photo' : 'View Full ID Photo'}
                      </button>
                      {expandedId === doctor.id && (
                        <div className="mt-2 rounded-xl overflow-hidden border border-medical-100 max-w-sm">
                          <img src={doctor.id_photo_url} alt="Doctor ID" className="w-full object-contain max-h-48" />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
