import {SerialCheckoutButton} from '../../components/patient/SerialFeeQuote';
import {BookingDatePicker} from '../../components/ui/BookingDatePicker';
import {useUrlFilter} from '../../hooks/useUrlFilter';
import {dateSearchText,displayDate} from '../../utils/date';
import {chamberSlots} from '../../utils/booking';
import React, { useMemo, useState, useEffect, useRef } from 'react';
import { AlertCircle, Calendar, Filter } from 'lucide-react';
import { AppointmentCard, StatusChip } from '../../components/ui/AppointmentCard';
import { fetchAppointments, fetchDoctorChambers, fetchBookingAvailability, PatientStorage, cancelAppointment } from '../../storage';
import { ReviewModal } from '../../components/ReviewModal';
import { useToast } from '../../components/ToastProvider';
import { DashboardButton, DS_ICONS, SearchField, SortMenu, ViewToggleButton } from '../../components/dashboard';
import { useMenu, RowMenu, RowMenuItem, TableHead, TableCell, TableEnd, PersonCell, PaginationBar, FilterPill, formatLongDate } from '../../components/patient/DsTable';
import { downloadICS, generateGoogleCalendarLink } from '../../utils/calendar';
import {supabase} from '../../supabase';
import {clinicDate} from '../../utils/appointments';
import {useDialogFocus} from '../../hooks/useDialogFocus';
import { Appointment } from '../../types';

interface AppointmentsProps {
   onNavigate: (path: string) => void;
}

// --- Custom Hook: Filtering & Cancellation Logic ---
const useAppointmentsLogic = (onNavigate: (path: string) => void, overridePatientId?: string | null, overrideDoctorId?: string | null) => {
   const session = PatientStorage.get();
   const { showToast } = useToast();
   const [loadError,setLoadError]=useState(false);
   const [refresh, setRefresh] = useState(0);
   const [rawAppointments, setRawAppointments] = useState<any[]>([]);
   const [isLoading, setIsLoading] = useState(true);
   const [cancellingAppId, setCancellingAppId] = useState<string | null>(null);
   const [statusFilter, setStatusFilter] = useUrlFilter('status','upcoming',['all','upcoming','completed','cancelled','expired','no_show'] as const);
   const [timeFilter, setTimeFilter] = useUrlFilter('period','all',['today','week','month','year','all'] as const);

   // Scalability Preps: State Structured for Future UI
   const [searchQuery, setSearchQuery] = useState('');
   const [hospitalFilter, setHospitalFilter] = useState('all');
   const [pagination, setPagination] = useState({ currentPage: 1, itemsPerPage: 6 });

   React.useEffect(() => {
      const loadApps = async () => {
         if (!session && !overridePatientId && !overrideDoctorId) return;
         setIsLoading(true); setLoadError(false);
         try {
            const queryObj: any = {};
            if (overrideDoctorId) {
               queryObj.doctorId = overrideDoctorId;
            } else {
               queryObj.patientId = overridePatientId || session?.id;
            }
            const apps = await fetchAppointments(queryObj);
            setRawAppointments(apps);
         } catch (error) {
            setLoadError(true);
         } finally {
            setIsLoading(false);
         }
      };
      loadApps();
   }, [session?.id, overridePatientId, overrideDoctorId, refresh]);

   const filteredAppointments = useMemo(() => {
      let filtered = rawAppointments;

      // Status Filtering
      if (statusFilter !== 'all') {
         filtered = filtered.filter(a => statusFilter === 'upcoming' ? ['waiting', 'late', 'consulting'].includes(a.status) : a.status === statusFilter);
      }

      // Time Filtering
      if (timeFilter !== 'all') {
         const now = new Date();
         filtered = filtered.filter(a => {
            const appDate = new Date(a.date);
            if (timeFilter === 'today') return appDate.toDateString() === now.toDateString();
            if (timeFilter === 'week') {
               const weekAgo = new Date();
               weekAgo.setDate(now.getDate() - 7);
               return appDate >= weekAgo;
            }
            if (timeFilter === 'month') return appDate.getMonth() === now.getMonth() && appDate.getFullYear() === now.getFullYear();
            if (timeFilter === 'year') return appDate.getFullYear() === now.getFullYear();
            return true;
         });
      }

      // Search Filtering (Scalability)
      if (searchQuery.trim()) {
         const query = searchQuery.toLowerCase();
         filtered = filtered.filter(a => `${a.doctorName} ${a.hospitalName} ${dateSearchText(a.date)} ${a.serialNumber} ${a.status}`.toLowerCase().includes(query));
      }

      // Hospital/Chamber Filtering (Scalability)
      if (hospitalFilter !== 'all') {
         filtered = filtered.filter(a => a.hospitalId === hospitalFilter || a.chamberName === hospitalFilter);
      }

      return filtered.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
   }, [rawAppointments, session?.id, statusFilter, timeFilter, searchQuery, hospitalFilter]);

   const paginatedAppointments = useMemo(() => {
      const start = (pagination.currentPage - 1) * pagination.itemsPerPage;
      return filteredAppointments.slice(start, start + pagination.itemsPerPage);
   }, [filteredAppointments, pagination]);

   const handleCancel = async () => {
      if (cancellingAppId) {
         try {
            await cancelAppointment(cancellingAppId, "patient");
            setCancellingAppId(null);
            setRefresh(prev => prev + 1);
         } catch (error) {
            console.error('Failed to cancel appointment:', error);
            showToast('Could not cancel appointment. Please try again.', 'error');
         }
      }
   };

   return {
      session,
      cancellingAppointment:rawAppointments.find(a=>a.id===cancellingAppId),
      userAppointments: paginatedAppointments, // Switched to paginated view
      totalCount: filteredAppointments.length,
      statusFilter,
      setStatusFilter,
      timeFilter,
      setTimeFilter,
      searchQuery,
      setSearchQuery,
      hospitalFilter,
      setHospitalFilter,
      pagination,
      setPagination,
      cancellingAppId,
      setCancellingAppId,
      handleCancel,
      isLoading, loadError, retry:()=>setRefresh(n=>n+1),
   };
};

const ICON = '/assets/figma/patient-live-appts/';

type StatusKey = 'all' | 'upcoming' | 'completed' | 'cancelled' | 'expired' | 'no_show';
type TimeKey = 'today' | 'week' | 'month' | 'year' | 'all';

const STATUS_OPTIONS: { id: StatusKey; label: string }[] = [
   { id: 'all', label: 'All' },
   { id: 'upcoming', label: 'Upcoming' },
   { id: 'completed', label: 'Completed' },
   { id: 'cancelled', label: 'Cancelled' },
   { id: 'expired', label: 'Expired' },
   { id: 'no_show', label: 'No-show' },
];
const TIME_OPTIONS: { id: TimeKey; label: string }[] = [
   { id: 'today', label: 'Today' },
   { id: 'week', label: 'This Week' },
   { id: 'month', label: 'This Month' },
   { id: 'year', label: 'This Year' },
   { id: 'all', label: 'All Time' },
];

// Row "…" menu: the old card's actions (Track Queue, calendar exports, Cancel, Share Feedback) for this appointment's status.
const RowActions: React.FC<{
   app: any;
   onTrack: () => void;
   onCancel: () => void;
   onReview: () => void;
   onReschedule: () => void;
}> = ({ app, onTrack, onCancel, onReview, onReschedule }) => {
   const items: RowMenuItem[] = [];
   if (app.status === 'waiting' && !app.paymentPending) {
      items.push({ label: 'Track Queue', onClick: onTrack });
      items.push({ label: 'Download ICS', onClick: () => downloadICS(app as Appointment) });
      items.push({ label: 'Add to Google Calendar', onClick: () => window.open(generateGoogleCalendarLink(app as Appointment), '_blank') });
   }
   if (app.status === 'waiting' || app.status === 'late') {
      items.push({label:'Reschedule',onClick:onReschedule});
      items.push({ label:'Cancel', onClick: onCancel, danger:true });
   }
   if (app.status === 'completed') items.push({ label: 'Share Feedback', onClick: onReview });
   return <RowMenu label={`Actions for appointment with ${app.doctorName}`} items={items} />;
};

// --- Sub-Component: Cancellation Modal (Figma modal look: white, r32, shadow-ds-modal) ---
const CancelModal: React.FC<{
   isOpen: boolean;
   onClose: () => void;
   onConfirm: () => void;
   appointment?: Appointment;
}> = ({ isOpen, onClose, onConfirm, appointment }) => {
   const dialogRef=useDialogFocus(isOpen,onClose);
   if (!isOpen) return null;
   return (
      <div ref={dialogRef} tabIndex={-1} className="fixed inset-0 z-[100] flex items-center justify-center bg-black/30 p-4 ds-fade-in" role="dialog" aria-modal="true" aria-labelledby="cancel-appt-title">
         <div className="flex w-full max-w-[420px] flex-col gap-6 rounded-ds-xl bg-white p-8 font-display shadow-ds-modal">
            <div className="mx-auto grid size-14 place-items-center rounded-full bg-[#fdecec] text-[#ed7272]">
               <AlertCircle size={28} />
            </div>
            <div className="flex flex-col gap-2 text-center">
               <h3 id="cancel-appt-title" className="text-ds-title-24 text-content-primary">Cancel Appointment</h3>
               <p className="text-ds-body text-content-secondary">
                  {appointment && <span className="block font-semibold">{appointment.patientName} · {appointment.doctorName} · {displayDate(appointment.date)} · {appointment.time} · Queue #{appointment.serialNumber}</span>}Cancel this appointment?<br />
                  <span className="text-[#ed7272]">This action cannot be undone.</span>
               </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row-reverse">
               <button type="button" onClick={onConfirm} className="h-12 flex-1 rounded-full bg-[#ed7272] font-inter text-[16px] tracking-[-0.32px] text-white transition-opacity duration-ds-fast ease-ds-out hover:opacity-90">
                  Confirm Cancel
               </button>
               <DashboardButton variant="monochrome" icon={false} onClick={onClose} className="flex-1 px-4">Keep Appointment</DashboardButton>
            </div>
         </div>
      </div>
   );
};

// --- Main View Component ---
interface AppointmentsProps {
  onNavigate: (path: string) => void;
  overridePatientId?: string | null;
  overrideDoctorId?: string | null;
}

export const Appointments: React.FC<AppointmentsProps> = ({ onNavigate, overridePatientId, overrideDoctorId }) => {
   const {
      session,
      userAppointments,
      cancellingAppointment,
      totalCount,
      statusFilter,
      setStatusFilter,
      timeFilter,
      setTimeFilter,
      searchQuery,
      setSearchQuery,
      pagination,
      setPagination,
      cancellingAppId,
      setCancellingAppId,
      handleCancel,
      isLoading, loadError, retry,
   } = useAppointmentsLogic(onNavigate, overridePatientId, overrideDoctorId);
   const { showToast } = useToast();

   const [rescheduleApp,setRescheduleApp]=useState<any>(null);
   const [newDate,setNewDate]=useState('');
   const [saving,setSaving]=useState(false);
   const [newSlot,setNewSlot]=useState('');
   const [moveSlots,setMoveSlots]=useState<{serial:number;time:string;unavailable:boolean}[]>([]);
   const [moveLoading,setMoveLoading]=useState(false),[moveError,setMoveError]=useState('');
   const [fixedSlots,setFixedSlots]=useState(false);
   const moveRequest=useRef(crypto.randomUUID());
   useEffect(()=>{
     if(!rescheduleApp || !newDate)return;
     let active=true;setMoveLoading(true);setMoveError('');setNewSlot('');
     Promise.all([fetchDoctorChambers(rescheduleApp.doctorId),fetchBookingAvailability(rescheduleApp.hospitalId,newDate)]).then(([chambers,availability])=>{
       const chamber=chambers.find(c=>c.id===rescheduleApp.hospitalId);
       if(!chamber)throw new Error('Chamber unavailable');
       if(active){setFixedSlots(!!chamber.consultationDurationMinutes);setMoveSlots(chamberSlots(chamber,newDate).map(s=>({...s,unavailable:s.elapsed || availability.takenSerials.includes(s.serial)})));}
     }).catch(()=>{if(active)setMoveError('Availability could not be loaded. Select the date again.');}).finally(()=>{if(active)setMoveLoading(false);});
     return ()=>{active=false;};
   },[rescheduleApp?.id,newDate]);
   const rescheduleRef=useDialogFocus(!!rescheduleApp,()=>setRescheduleApp(null));
   const startReschedule=(app:any)=>{setRescheduleApp(app);setNewDate(app.date>=clinicDate()?app.date:clinicDate());setNewSlot('');setMoveError('');moveRequest.current=crypto.randomUUID();};
   const reschedule=async()=>{
      setSaving(true);
      const {error}=await supabase.rpc('reschedule_appointment',{p_id:rescheduleApp.id,p_date:newDate,p_request_id:moveRequest.current,p_preferred_serial:newSlot?Number(newSlot):null});
      setSaving(false);
      if(error){showToast('That date is unavailable or already booked. Your original appointment is unchanged.','error');return;}
      showToast('Appointment rescheduled. Open Track Queue for the new serial.','success');setRescheduleApp(null);retry();
   };
   const [activeReviewApp, setActiveReviewApp] = useState<any>(null);
   const [view, setView] = useUrlFilter('view','list',['list','grid'] as const);
   const statusMenu = useMenu();

   const pageCount = Math.max(1, Math.ceil(totalCount / pagination.itemsPerPage));
   const goToPage = (page: number) => setPagination(p => ({ ...p, currentPage: Math.min(pageCount, Math.max(1, page)) }));
   const clearFilters=()=>{setStatusFilter('all');setTimeFilter('all');setSearchQuery('');setPagination(p=>({...p,currentPage:1}));};
   const resetPage = () => setPagination(p => ({ ...p, currentPage: 1 }));

   const openReview = (app: any) => setActiveReviewApp({
      id: app.id,
      doctor_id: app.doctorId,
      doctor_name: app.doctorName,
      patient_id: session?.id
   });

   const cardGrid = (className: string) => (
               <div className={`grid grid-cols-1 gap-4 p-2 md:grid-cols-2 xl:grid-cols-3 ${className}`}>
                  {userAppointments.map(app => (
                     <div key={app.id}><AppointmentCard
                        appointment={{
                           id: app.id,
                           patientName: app.patientName,
                           doctorName: app.doctorName,
                           doctorSpecialty: 'Specialist Consultation',
                           hospitalName: app.chamberName,
                           chamberLocation: app.chamberLocation,
                           category: app.category,
                           date: app.date,
                           time: app.time,
                           serialNumber: app.serialNumber,
                           fee: app.fee,
                           status: app.status
                        }}
                        onTrack={app.paymentPending?undefined:()=>onNavigate('/live-serial',app.id)}
                        onAction={() => setCancellingAppId(app.id)}
                        onReview={() => openReview(app)}
                        onReschedule={app.paymentPending?undefined:()=>startReschedule(app)}
                     />{app.paymentPending && <div className="rounded-xl border border-amber-300 p-3"><p>Payment required — this serial is not yet confirmed.</p><SerialCheckoutButton appointmentId={app.id}/></div>}{app.noPrescription && <p className="p-3 text-sm">Completed without a prescription.</p>}</div>
                  ))}
               </div>
   );

   const timeLabel = TIME_OPTIONS.find(o => o.id === timeFilter)?.label ?? 'All Time';

   return (
      // Figma "Appointments" 191:5570 (Patient Dashboard). Page background + gutters come from Layout.
      <div className="flex animate-fade-in flex-col gap-6 font-display">{new URLSearchParams(window.location.search).get('payment')==='unconfirmed' && <p role="alert" className="rounded-xl bg-amber-50 p-4">Payment is not confirmed. Check the booking status below before paying again. If your account was charged, contact support with your transaction reference.</p>}
         {/* Dashboard Header (326:15091): title + subtitle | date pill + "Add Appointment" */}
         <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-col gap-2">
               <h1 className="text-[24px] font-normal leading-[normal] text-content-primary lg:text-ds-h36">Appointments</h1>
               <p className="text-ds-subtitle text-content-tertiary max-lg:text-ds-small">Track your serials and history.</p>
            </div>
            <div className="flex items-stretch gap-1">
               {/* Date "Action" pill → the old Day / Week / Month / Year / All time filter. */}
               <FilterPill label={timeLabel} icon={DS_ICONS.calendar} chevron={DS_ICONS.dropdown} options={TIME_OPTIONS} value={timeFilter} onSelect={id => { setTimeFilter(id as TimeKey); resetPage(); }} />
               <DashboardButton variant="gradient" onClick={() => onNavigate('/patient/doctors')} className="pr-3">
                  <span className="relative z-[1] px-3">Add Appointment</span>
               </DashboardButton>
            </div>
         </div>

         {loadError && <div role="alert">Appointments could not be loaded. <button onClick={retry}>Retry</button></div>}
         {rescheduleApp && <div ref={rescheduleRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Reschedule appointment" className="fixed inset-0 z-[100] bg-black/30 p-4 flex items-center justify-center">
            <div className="bg-white rounded-2xl p-6 space-y-4 max-w-md w-full">
               <h2 className="text-xl">Reschedule appointment</h2><p>The original appointment is cancelled only after the new booking succeeds.</p>
               <BookingDatePicker label="New appointment date" value={newDate} min={clinicDate()} onChange={setNewDate} />
               {moveLoading && <p role="status">Loading available times…</p>}
               {moveError && <p role="alert">{moveError}</p>}
               {newDate && !moveLoading && !moveError && fixedSlots && <label className="block">New time slot<select aria-label="New time slot" value={newSlot} onChange={e=>setNewSlot(e.target.value)} className="block border rounded p-2 w-full"><option value="">Choose an available time</option>{moveSlots.map(s=><option key={s.serial} value={s.serial} disabled={s.unavailable}>{s.time} · Slot {s.serial}{s.unavailable?' · Unavailable':''}</option>)}</select>{!moveSlots.some(s=>!s.unavailable) && <p>No available times on this date.</p>}</label>}
               <p className="text-sm">Your new serial is assigned when the change succeeds. The previous booking stays in history as rescheduled.</p>
               <button disabled={saving || !newDate || moveLoading || !!moveError || (fixedSlots && !newSlot)} onClick={reschedule} className="rounded bg-primary-600 text-white p-3">{saving?'Saving…':'Confirm new date'}</button>
               <button disabled={saving} onClick={()=>setRescheduleApp(null)} className="p-3">Keep original appointment</button>
            </div>
         </div>}
         {/* Body (339:17048): white r16 panel, p8 */}
         <div className="flex flex-col gap-2 rounded-2xl bg-white p-2">
            <div className="flex items-center justify-between gap-3">
               <SearchField
                  value={searchQuery}
                  onChange={v => { setSearchQuery(v); resetPage(); }}
                  placeholder="Search Anything"
                  onFilterClick={() => statusMenu.setOpen(o => !o)}
                  filterLabel="Filter by status"
                  filterExpanded={statusMenu.open}
                  filterSlot={statusMenu.open && (
                     <div ref={statusMenu.ref}>
                        <SortMenu options={STATUS_OPTIONS} value={statusFilter} onSelect={id => { setStatusFilter(id as StatusKey); resetPage(); }} onClose={statusMenu.close} />
                     </div>
                  )}
               />
               <div className="flex shrink-0 items-center gap-1 rounded-[64px] bg-ink-50 max-md:hidden" role="group" aria-label="View">
                  <ViewToggleButton icon="grid" label="Grid view" active={view === 'grid'} onClick={() => setView('grid')} />
                  <ViewToggleButton icon="list" label="List view" active={view === 'list'} onClick={() => setView('list')} />
               </div>
            </div>

            {statusFilter !== 'all' && (
               <div className="flex items-center gap-2 px-2 text-ds-small text-content-tertiary">
                  Showing <span className="text-content-primary">{STATUS_OPTIONS.find(o => o.id === statusFilter)?.label}</span>
                  <button type="button" onClick={() => { setStatusFilter('all'); resetPage(); }} className="text-primary-500 hover:underline">Show all</button>
               </div>
            )}

            {isLoading ? (
               <div className="flex flex-col items-center justify-center gap-4 py-32">
                  <div className="size-10 animate-spin rounded-full border-4 border-primary-100 border-t-primary-500" />
                  <p className="animate-pulse text-ds-body text-content-tertiary">Syncing your appointments...</p>
               </div>
            ) : userAppointments.length === 0 ? (
               <div className="flex flex-col items-center gap-3 px-6 py-20 text-center">
                  <div className="grid size-16 place-items-center rounded-full bg-primary-50 text-primary-500">
                     {statusFilter === 'all' ? <Calendar size={28} /> : <Filter size={28} />}
                  </div>
                  <h3 className="text-ds-title-24 text-content-primary">
                     {statusFilter === 'all' ? 'No appointments' : `No ${statusFilter} appointments`}
                  </h3>
                  <p className="max-w-xs text-ds-body text-content-tertiary">
                     {statusFilter === 'all'
                        ? "You haven't booked any consultations yet."
                        : `There are no consultations matching "${statusFilter}" for this period.`}
                  </p>
                  <DashboardButton variant="primary" icon={false} className="mt-4 px-6" onClick={clearFilters}>
                     Clear Filters
                  </DashboardButton>
               </div>
            ) : view === 'grid' ? (
               cardGrid('')
            ) : (
               // List (339:17054): #f6f6f6 head, 5 columns (min 200), rows gap 24, px16. Below md the table would need sideways
               // scrolling (which would also clip the row menus), so phones get the card grid instead.
               <>
               {cardGrid('xl:hidden')}
               <div className="hidden xl:block">
                  <table className="w-full min-w-[760px] border-separate border-spacing-0 text-left">
                     <TableHead columns={['Doctor', 'Date', 'Serial', 'Status', 'Action']} />
                     <tbody className="text-[14px] text-[#505050]">
                        {userAppointments.map((app, i) => (
                           <tr key={app.id}>
                              <TableCell first={i === 0}><PersonCell name={app.doctorName} /></TableCell>
                              <TableCell first={i === 0}>{formatLongDate(app.date)}</TableCell>
                              <TableCell first={i === 0}>{app.serialNumber ?? '—'}</TableCell>
                              <TableCell first={i === 0}><StatusChip status={app.status} />{app.noPrescription && <p className="text-sm">No prescription for this visit</p>}{app.paymentPending && <div><p>Payment required</p><SerialCheckoutButton appointmentId={app.id}/></div>}</TableCell>
                              <TableCell first={i === 0}>
                                 <RowActions
                                    app={app}
                                    onTrack={() => onNavigate('/live-serial', app.id)}
                                    onCancel={() => setCancellingAppId(app.id)}
                                    onReview={() => openReview(app)}
                                    onReschedule={() => startReschedule(app)}
                                 />
                              </TableCell>
                           </tr>
                        ))}
                        <TableEnd span={5} />
                     </tbody>
                  </table>
               </div>
               </>
            )}

            {/* Pagination bar (339:17166) */}
            {!isLoading && totalCount > 0 && (
               <PaginationBar
                  page={pagination.currentPage}
                  pageCount={pageCount}
                  perPage={pagination.itemsPerPage}
                  onPage={goToPage}
                  onPerPage={n => setPagination({ currentPage: 1, itemsPerPage: n })}
               />
            )}
         </div>

         {/* Modal Layer */}
         <CancelModal
            isOpen={!!cancellingAppId}
            onClose={() => setCancellingAppId(null)}
            onConfirm={handleCancel}
            appointment={cancellingAppointment}
         />

         {activeReviewApp && (
            <ReviewModal
               isOpen={!!activeReviewApp}
               onClose={() => setActiveReviewApp(null)}
               onSuccess={() => {
                  showToast('Thank you for your feedback!', 'success');
               }}
               appointment={activeReviewApp}
            />
         )}
      </div>
   );
};
