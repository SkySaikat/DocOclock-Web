import {WorkspaceNotice} from '../../components/layout/WorkspaceNotice';
import {HospitalAccounts} from '../../components/hospital-admin/HospitalAccounts';
import React, { useState } from 'react';
import { Building2, ActivitySquare, Users, Star, FileText, GitBranch, Tag, Clock, Check, X, Plus, Stethoscope, MapPin, Mail, CalendarDays, Wallet, CalendarClock, Pencil, Trash2 } from 'lucide-react';
import { useAuth } from '../../AuthContext';
import { useHospitalAdminData } from '../../hooks/useHospitalAdminData';
import { AdminLayout, AdminNavItem } from '../../components/layout/AdminLayout';

import { HospitalAnalytics } from '../../components/hospital-admin/HospitalAnalytics';
import { RosterManager } from '../../components/hospital-admin/RosterManager';
import { ReviewMonitor } from '../../components/hospital-admin/ReviewMonitor';
import { PrescriptionMetadata } from '../../components/admin/PrescriptionMetadata';
import { HospitalProfileSettings } from '../../components/hospital-admin/HospitalProfileSettings';
import { HospitalAppointments } from '../../components/hospital-admin/HospitalAppointments';
import { HospitalPatients } from '../../components/hospital-admin/HospitalPatients';
import { HospitalBilling } from '../../components/hospital-admin/HospitalBilling';
import { HospitalSchedules } from '../../components/hospital-admin/HospitalSchedules';

type TabType = 'PROFILE' | 'ANALYTICS' | 'APPOINTMENTS' | 'PATIENTS' | 'BILLING' | 'SCHEDULES' | 'ACCOUNTS' | 'ROSTER' | 'BRANCHES' | 'SECTORS' | 'REQUESTS' | 'REVIEWS' | 'PRESCRIPTIONS';

export const HospitalAdminDashboard: React.FC<{ onNavigate: (path: string) => void }> = ({ onNavigate }) => {
  const { logout, profile } = useAuth();
  const {
    loading, loadError, workspaceError, hospital, roster, branches, sectors, doctorRequests, stats, analytics, reviews,
    searchResults, searchDoctors, addDoctorToRoster,
    createBranch, updateBranch, deleteBranch, assignBranchManager, createSector, updateSector, deleteSector,
    approveRequest, rejectRequest, refreshData,
  } = useHospitalAdminData();

  const [activeTab, setActiveTab] = useState<TabType>('ANALYTICS');
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [saving, setSaving] = useState(false);

  // Branch form
  const [showBranchForm, setShowBranchForm] = useState(false);
  const [branchForm, setBranchForm] = useState({ name: '', address: '', contact_info: '' });

  // Branch manager assignment
  const [assigningBranch, setAssigningBranch] = useState<string | null>(null);
  const [managerForm, setManagerForm] = useState({ email: '', full_name: '', password: '' });

  // Branch/sector edit + delete (named two-step confirmations)
  const [editingBranch, setEditingBranch] = useState<string | null>(null);
  const [branchEditForm, setBranchEditForm] = useState({ name: '', address: '', contact_info: '' });
  const [deletingBranch, setDeletingBranch] = useState<any | null>(null);
  const [editingSector, setEditingSector] = useState<string | null>(null);
  const [sectorEditForm, setSectorEditForm] = useState({ name: '', branch_id: '' });
  const [deletingSector, setDeletingSector] = useState<any | null>(null);

  // Sector form
  const [sectorName, setSectorName] = useState('');
  const [sectorBranchId, setSectorBranchId] = useState('');

  const handleLogout = () => { logout(); onNavigate('/hospital-admin/login'); };

  const handleApproveRequest = async (id: string) => {
    setSaving(true);
    const result=await approveRequest(id);if(!result.success)alert(result.error);
    setSaving(false);
  };

  const handleRejectRequest = async (id: string) => {
    if (!rejectNote.trim()) { alert('Please provide a reason.'); return; }
    setSaving(true);
    const result=await rejectRequest(id, rejectNote);if(!result.success){alert(result.error);setSaving(false);return;}
    setSaving(false);
    setRejectingId(null);
    setRejectNote('');
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const result = await createBranch(branchForm.name, branchForm.address, branchForm.contact_info);
    setSaving(false);
    if (result.success) { setBranchForm({ name: '', address: '', contact_info: '' }); setShowBranchForm(false); }
    else alert('Failed: ' + result.error);
  };

  const handleAssignManager = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigningBranch) return;
    setSaving(true);
    const result = await assignBranchManager(assigningBranch, managerForm.email, managerForm.full_name, managerForm.password);
    setSaving(false);
    if (result.success) { setManagerForm({ email: '', full_name: '', password: '' }); setAssigningBranch(null); }
    else alert('Failed: ' + result.error);
  };

  const handleCreateSector = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sectorName.trim()) return;
    setSaving(true);
    const result=await createSector(sectorName.trim(), sectorBranchId || undefined);
    if(!result.success){setSaving(false);alert(result.error);return;}
    setSaving(false);
    setSectorName('');
    setSectorBranchId('');
  };

  const handleUpdateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBranch) return;
    setSaving(true);
    const result = await updateBranch(editingBranch, branchEditForm.name, branchEditForm.address, branchEditForm.contact_info);
    setSaving(false);
    if (result.success) setEditingBranch(null);
    else alert('Failed: ' + result.error);
  };

  const handleDeleteBranch = async () => {
    if (!deletingBranch) return;
    setSaving(true);
    const result = await deleteBranch(deletingBranch.id);
    setSaving(false);
    if (result.success) setDeletingBranch(null);
    else alert('Failed: ' + result.error);
  };

  const handleUpdateSector = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSector) return;
    setSaving(true);
    const result = await updateSector(editingSector, sectorEditForm.name.trim(), sectorEditForm.branch_id || undefined);
    setSaving(false);
    if (result.success) setEditingSector(null);
    else alert('Failed: ' + result.error);
  };

  const handleDeleteSector = async () => {
    if (!deletingSector) return;
    setSaving(true);
    const result = await deleteSector(deletingSector.id);
    setSaving(false);
    if (result.success) setDeletingSector(null);
    else alert('Failed: ' + result.error);
  };

  const inputCls = "w-full p-3 rounded-ds-sm border border-ink-200 bg-ink-50 font-bold text-ink-800 outline-none focus:ring-2 focus:ring-medical-500/20 focus:border-medical-500 focus:bg-white transition-all text-sm";
  const labelCls = "block text-[10px] font-black text-ink-400 uppercase tracking-widest mb-1.5";

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <div className="w-12 h-12 border-4 border-medical-200 border-t-medical-500 rounded-full animate-spin mb-4" />
        <p className="font-bold text-ink-500 animate-pulse">Loading Facility Data...</p>
      </div>
    );
  }

  if(loadError)return <WorkspaceNotice message={loadError} retry={refreshData} signOut={handleLogout}/>;

  if (!hospital) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center px-4">
        <Building2 size={64} className="text-ink-300 mb-4" />
        <h2 className="font-display text-2xl font-black text-ink-800 mb-2">No Hospital Facility Found</h2>
        <p className="text-ink-500 font-bold max-w-md">Your account is not linked to any hospital. Please contact Super Admin to configure your facility.</p>
        <button onClick={handleLogout} className="mt-8 px-6 py-2 bg-navy-900 text-white font-bold rounded-ds-sm active:scale-95 transition-all">Select Different Account</button>
      </div>
    );
  }

  const navItems: AdminNavItem[] = [
    { id: 'PROFILE',      label: 'Profile',        icon: Building2 },
    { id: 'ANALYTICS',    label: 'Analytics',      icon: ActivitySquare },
    { id: 'APPOINTMENTS', label: 'Appointments',   icon: CalendarDays },
    { id: 'PATIENTS',     label: 'Patients',       icon: Users },
    { id: 'BILLING',      label: 'Billing',        icon: Wallet },
    { id: 'SCHEDULES',    label: 'Schedules',      icon: CalendarClock },
    { id:'ACCOUNTS', label:'Accounts', icon:Users },
    { id: 'ROSTER',       label: 'Roster',         icon: Users,     badge: roster.length },
    { id: 'BRANCHES',     label: 'Branches',       icon: GitBranch, badge: branches.length },
    { id: 'SECTORS',      label: 'Sectors',        icon: Tag,       badge: sectors.length },
    { id: 'REQUESTS',     label: 'Requests',       icon: Clock,     badge: doctorRequests.length },
    { id: 'REVIEWS',      label: 'Reviews',        icon: Star },
    { id: 'PRESCRIPTIONS',label: 'Prescriptions',  icon: FileText },
  ];

  return (
    <AdminLayout
      title="Hospital Admin"
      subtitle={hospital.name}
      navItems={navItems}
      activeId={activeTab}
      onSelect={(id) => setActiveTab(id as TabType)}
      onLogout={handleLogout}
      recipientId={profile?.id}
      onNavigateNotification={onNavigate}
    >
      {workspaceError && !['BRANCHES','SECTORS','PROFILE','APPOINTMENTS','PATIENTS','BILLING','SCHEDULES','PRESCRIPTIONS'].includes(activeTab) ? <WorkspaceNotice message={workspaceError} retry={refreshData}/> : (
        <div className="space-y-8">
          {activeTab === 'ACCOUNTS' && <HospitalAccounts hospitalId={hospital.id} branches={branches} onChange={()=>void refreshData()} />}
          {activeTab === 'PROFILE' && <HospitalProfileSettings hospital={hospital} onSaved={() => void refreshData()} />}
          {activeTab === 'ANALYTICS' && <HospitalAnalytics stats={stats} analytics={analytics} />}
          {activeTab === 'APPOINTMENTS' && <HospitalAppointments hospitalId={hospital.id} />}
          {activeTab === 'PATIENTS' && <HospitalPatients hospitalId={hospital.id} />}
          {activeTab === 'BILLING' && <HospitalBilling hospitalId={hospital.id} />}
          {activeTab === 'SCHEDULES' && <HospitalSchedules hospitalId={hospital.id} />}

          {activeTab === 'ROSTER' && (
            <RosterManager roster={roster} searchResults={searchResults} onSearch={searchDoctors} onAddDoctor={addDoctorToRoster} />
          )}

          {/* BRANCHES */}
          {activeTab === 'BRANCHES' && (
            <div className="space-y-4">
              <div className="flex justify-between items-center">
                <h3 className="font-display text-lg font-black text-ink-800">Hospital Branches ({branches.length})</h3>
                <button onClick={() => setShowBranchForm(true)} className="flex items-center gap-2 px-4 py-2 bg-medical-500 text-white text-sm font-black rounded-ds-sm">
                  <Plus size={16} /> Add Branch
                </button>
              </div>
              {showBranchForm && (
                <form onSubmit={handleCreateBranch} className="bg-ink-50 border border-ink-200 rounded-ds-md p-5 space-y-3">
                  <p className="text-xs font-black text-medical-600 uppercase tracking-widest">New Branch</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div><label className={labelCls}>Branch Name</label><input required className={inputCls} placeholder="e.g., North Wing" value={branchForm.name} onChange={e => setBranchForm(p => ({ ...p, name: e.target.value }))} /></div>
                    <div><label className={labelCls}>Address</label><input required className={inputCls} placeholder="Full address" value={branchForm.address} onChange={e => setBranchForm(p => ({ ...p, address: e.target.value }))} /></div>
                    <div><label className={labelCls}>Contact Info</label><input className={inputCls} placeholder="Phone / email" value={branchForm.contact_info} onChange={e => setBranchForm(p => ({ ...p, contact_info: e.target.value }))} /></div>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <button type="submit" disabled={saving} className="px-5 py-2 bg-medical-500 text-white text-sm font-black rounded-ds-sm disabled:opacity-50">{saving ? 'Creating...' : 'Create Branch'}</button>
                    <button type="button" onClick={() => setShowBranchForm(false)} className="px-5 py-2 bg-ink-200 text-ink-700 text-sm font-black rounded-ds-sm">Cancel</button>
                  </div>
                </form>
              )}
              {branches.length === 0 ? (
                <div className="text-center py-16 bg-white rounded-ds-md border border-ink-100">
                  <GitBranch size={48} className="mx-auto mb-3 text-ink-200" />
                  <p className="font-bold text-ink-400">No branches yet. Add your first branch above.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {branches.map(br => (
                    <div key={br.id} className="bg-white border border-ink-100 rounded-ds-md p-5 shadow-sm">
                      <div className="flex items-start justify-between">
                        <div className="flex items-start gap-4">
                          <div className="w-10 h-10 bg-medical-50 rounded-ds-sm flex items-center justify-center shrink-0">
                            <GitBranch size={18} className="text-medical-500" />
                          </div>
                          <div>
                            <p className="font-black text-ink-800">{br.name}</p>
                            <p className="text-xs text-ink-500 flex items-center gap-1 mt-0.5"><MapPin size={10} /> {br.address}</p>
                            {br.manager ? (
                              <p className="text-xs text-medical-500 font-bold mt-1">Manager: {br.manager.full_name}</p>
                            ) : (
                              <p className="text-xs text-orange-500 font-bold mt-1">No manager assigned</p>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2 shrink-0">
                          <button
                            onClick={() => { setAssigningBranch(br.id); setManagerForm({ email: '', full_name: '', password: '' }); }}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-medical-500 text-white text-xs font-black rounded-ds-sm"
                          >
                            <Mail size={12} /> {br.manager ? 'Reassign Manager' : 'Assign Manager'}
                          </button>
                          <button
                            onClick={() => { setEditingBranch(br.id); setBranchEditForm({ name: br.name, address: br.address, contact_info: br.contact_info || '' }); }}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-ink-100 text-ink-700 text-xs font-black rounded-ds-sm"
                          >
                            <Pencil size={12} /> Edit
                          </button>
                          <button
                            onClick={() => setDeletingBranch(br)}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 text-red-600 text-xs font-black rounded-ds-sm border border-red-100"
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </div>
                      </div>
                      {editingBranch === br.id && (
                        <form onSubmit={handleUpdateBranch} className="mt-4 pt-4 border-t border-ink-100 space-y-3">
                          <p className="text-xs font-black text-medical-600 uppercase tracking-widest">Edit Branch</p>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div><label className={labelCls}>Branch Name</label><input required className={inputCls} value={branchEditForm.name} onChange={e => setBranchEditForm(p => ({ ...p, name: e.target.value }))} /></div>
                            <div><label className={labelCls}>Address</label><input required className={inputCls} value={branchEditForm.address} onChange={e => setBranchEditForm(p => ({ ...p, address: e.target.value }))} /></div>
                            <div><label className={labelCls}>Contact Info</label><input className={inputCls} value={branchEditForm.contact_info} onChange={e => setBranchEditForm(p => ({ ...p, contact_info: e.target.value }))} /></div>
                          </div>
                          <div className="flex gap-2">
                            <button type="submit" disabled={saving} className="px-4 py-2 bg-medical-500 text-white text-xs font-black rounded-ds-sm disabled:opacity-50">{saving ? 'Saving...' : 'Save Branch'}</button>
                            <button type="button" onClick={() => setEditingBranch(null)} className="px-4 py-2 bg-ink-200 text-ink-700 text-xs font-black rounded-ds-sm">Cancel</button>
                          </div>
                        </form>
                      )}
                      {deletingBranch?.id === br.id && (
                        <div role="alertdialog" aria-label={`Confirm deleting branch ${br.name}`} className="mt-4 pt-4 border-t border-red-100 space-y-3">
                          <p className="text-sm font-bold text-red-700">
                            Delete branch “{br.name}”? Its sectors are removed and chambers/doctors are
                            unlinked from the branch. Deletion is refused while a manager is assigned
                            or patients are still queued there. This is audit-logged.
                          </p>
                          <div className="flex gap-2">
                            <button onClick={handleDeleteBranch} disabled={saving} className="px-4 py-2 bg-red-600 text-white text-xs font-black rounded-ds-sm disabled:opacity-50">{saving ? 'Deleting...' : `Delete ${br.name}`}</button>
                            <button onClick={() => setDeletingBranch(null)} className="px-4 py-2 bg-ink-200 text-ink-700 text-xs font-black rounded-ds-sm">Keep Branch</button>
                          </div>
                        </div>
                      )}
                      {assigningBranch === br.id && (
                        <form onSubmit={handleAssignManager} className="mt-4 pt-4 border-t border-ink-100 space-y-3">
                          <p className="text-xs font-black text-medical-600 uppercase tracking-widest">Assign Branch Manager</p>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div><label className={labelCls}>Full Name</label><input required className={inputCls} placeholder="Manager name" value={managerForm.full_name} onChange={e => setManagerForm(p => ({ ...p, full_name: e.target.value }))} /></div>
                            <div><label className={labelCls}>Email</label><input required type="email" className={inputCls} placeholder="manager@hospital.com" value={managerForm.email} onChange={e => setManagerForm(p => ({ ...p, email: e.target.value }))} /></div>
                            <div><label className={labelCls}>Password</label><input required type="password" className={inputCls} minLength={12} placeholder="At least 12 characters" value={managerForm.password} onChange={e => setManagerForm(p => ({ ...p, password: e.target.value }))} /></div>
                          </div>
                          <div className="flex gap-2">
                            <button type="submit" disabled={saving} className="px-4 py-2 bg-medical-500 text-white text-xs font-black rounded-ds-sm disabled:opacity-50">{saving ? 'Saving...' : 'Assign'}</button>
                            <button type="button" onClick={() => setAssigningBranch(null)} className="px-4 py-2 bg-ink-200 text-ink-700 text-xs font-black rounded-ds-sm">Cancel</button>
                          </div>
                        </form>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SECTORS */}
          {activeTab === 'SECTORS' && (
            <div className="space-y-4">
              <h3 className="font-display text-lg font-black text-ink-800">Sectors / Departments ({sectors.length})</h3>
              <form onSubmit={handleCreateSector} className="bg-ink-50 border border-ink-200 rounded-ds-md p-5 space-y-3">
                <p className="text-xs font-black text-ink-500 uppercase tracking-widest">Create Sector</p>
                <div className="flex flex-wrap gap-3">
                  <input value={sectorName} onChange={e => setSectorName(e.target.value)} placeholder="e.g., Cardiology, Neurology..." className={inputCls + ' flex-1'} />
                  <select value={sectorBranchId} onChange={e => setSectorBranchId(e.target.value)} className={inputCls + ' flex-1'}>
                    <option value="">Hospital-wide</option>
                    {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                  <button type="submit" disabled={saving || !sectorName.trim()} className="px-5 py-2 bg-medical-500 text-white text-sm font-black rounded-ds-sm disabled:opacity-50 whitespace-nowrap flex items-center gap-2">
                    <Plus size={16} /> Add
                  </button>
                </div>
              </form>
              {sectors.length === 0 ? (
                <div className="text-center py-16 bg-white rounded-ds-md border border-ink-100">
                  <Tag size={48} className="mx-auto mb-3 text-ink-200" />
                  <p className="font-bold text-ink-400">No sectors yet.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  {sectors.map(sector => (
                    <div key={sector.id} className="bg-white border border-medical-100 rounded-ds-sm p-4">
                      <p className="font-black text-ink-800">{sector.name}</p>
                      <p className="text-xs text-medical-500 font-medium mt-0.5">
                        {sector.branch_id ? (branches.find(b => b.id === sector.branch_id)?.name || 'Branch sector') : 'Hospital-wide'}
                      </p>
                      <div className="flex gap-2 mt-3">
                        <button
                          onClick={() => { setEditingSector(sector.id); setSectorEditForm({ name: sector.name, branch_id: sector.branch_id || '' }); }}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-ink-100 text-ink-700 text-xs font-black rounded-ds-sm"
                        >
                          <Pencil size={12} /> Edit
                        </button>
                        <button
                          onClick={() => setDeletingSector(sector)}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 text-red-600 text-xs font-black rounded-ds-sm border border-red-100"
                        >
                          <Trash2 size={12} /> Delete
                        </button>
                      </div>
                      {editingSector === sector.id && (
                        <form onSubmit={handleUpdateSector} className="mt-3 pt-3 border-t border-ink-100 space-y-3">
                          <div><label className={labelCls}>Sector Name</label><input required className={inputCls} value={sectorEditForm.name} onChange={e => setSectorEditForm(p => ({ ...p, name: e.target.value }))} /></div>
                          <div>
                            <label className={labelCls}>Branch</label>
                            <select className={inputCls} value={sectorEditForm.branch_id} onChange={e => setSectorEditForm(p => ({ ...p, branch_id: e.target.value }))}>
                              <option value="">Hospital-wide</option>
                              {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                            </select>
                          </div>
                          <div className="flex gap-2">
                            <button type="submit" disabled={saving} className="px-4 py-2 bg-medical-500 text-white text-xs font-black rounded-ds-sm disabled:opacity-50">{saving ? 'Saving...' : 'Save'}</button>
                            <button type="button" onClick={() => setEditingSector(null)} className="px-4 py-2 bg-ink-200 text-ink-700 text-xs font-black rounded-ds-sm">Cancel</button>
                          </div>
                        </form>
                      )}
                      {deletingSector?.id === sector.id && (
                        <div role="alertdialog" aria-label={`Confirm deleting sector ${sector.name}`} className="mt-3 pt-3 border-t border-red-100 space-y-3">
                          <p className="text-sm font-bold text-red-700">
                            Delete sector “{sector.name}”? Doctors and chambers keep working but lose
                            this sector label. Refused while patients are queued in it. Audit-logged.
                          </p>
                          <div className="flex gap-2">
                            <button onClick={handleDeleteSector} disabled={saving} className="px-4 py-2 bg-red-600 text-white text-xs font-black rounded-ds-sm disabled:opacity-50">{saving ? 'Deleting...' : `Delete ${sector.name}`}</button>
                            <button onClick={() => setDeletingSector(null)} className="px-4 py-2 bg-ink-200 text-ink-700 text-xs font-black rounded-ds-sm">Keep Sector</button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* DOCTOR REQUESTS */}
          {activeTab === 'REQUESTS' && (
            <div className="space-y-4">
              <h3 className="font-display text-lg font-black text-ink-800">Doctor Chamber Requests</h3>
              {doctorRequests.length === 0 ? (
                <div className="text-center py-16 bg-white rounded-ds-md border border-ink-100">
                  <Clock size={48} className="mx-auto mb-3 text-ink-200" />
                  <p className="font-bold text-ink-400">No pending requests.</p>
                </div>
              ) : (
                doctorRequests.map(req => (
                  <div key={req.id} className="bg-white border border-ink-100 rounded-ds-md p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-start gap-4">
                        <div className="w-10 h-10 rounded-ds-sm bg-teal-50 flex items-center justify-center shrink-0">
                          <Stethoscope size={18} className="text-teal-600" />
                        </div>
                        <div>
                          <p className="font-black text-ink-800">{req.doctor?.full_name}</p>
                          <p className="text-xs text-ink-500 font-medium">{req.doctor?.specialty} — {req.doctor?.bmdc_number}</p>
                          <div className="mt-2 space-y-1">
                            {req.branch && <p className="text-xs text-ink-500 font-medium">Branch: {req.branch.name}</p>}
                            {req.sector && <p className="text-xs text-ink-500 font-medium">Sector: {req.sector.name}</p>}
                            <p className="text-xs font-bold text-teal-600">Proposed Fee: ৳{req.proposed_fee}</p>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-col gap-2 shrink-0">
                        <button onClick={() => handleApproveRequest(req.id)} disabled={saving} className="flex items-center gap-1.5 px-4 py-2 bg-green-600 text-white text-xs font-black rounded-ds-sm disabled:opacity-50">
                          <Check size={14} /> Approve
                        </button>
                        <button onClick={() => setRejectingId(req.id)} className="flex items-center gap-1.5 px-4 py-2 bg-red-50 text-red-600 text-xs font-black rounded-ds-sm border border-red-100">
                          <X size={14} /> Reject
                        </button>
                      </div>
                    </div>
                    {rejectingId === req.id && (
                      <div className="mt-4 pt-4 border-t border-ink-100 space-y-3">
                        <input className="w-full p-3 rounded-ds-sm border border-ink-200 bg-ink-50 text-sm font-bold outline-none focus:border-red-400" placeholder="Rejection reason" value={rejectNote} onChange={e => setRejectNote(e.target.value)} />
                        <div className="flex gap-2">
                          <button onClick={() => handleRejectRequest(req.id)} disabled={saving} className="px-4 py-2 bg-red-600 text-white text-xs font-black rounded-ds-sm">{saving ? '...' : 'Confirm Reject'}</button>
                          <button onClick={() => { setRejectingId(null); setRejectNote(''); }} className="px-4 py-2 bg-ink-200 text-ink-700 text-xs font-black rounded-ds-sm">Cancel</button>
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'REVIEWS' && <ReviewMonitor reviews={reviews} />}
          {activeTab === 'PRESCRIPTIONS' && <PrescriptionMetadata hospitalId={hospital.id} />}
        </div>
    )}
    </AdminLayout>
  );
};
