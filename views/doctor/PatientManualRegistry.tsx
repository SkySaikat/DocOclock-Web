import {supabase} from '../../supabase';
import {validPatientPhone,walkInHours} from '../../utils/booking';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Appointment, Gender } from '../../types';
import { Loader2, Minus, Plus, X, CalendarCheck, UserSquare, FileText, ChevronDown } from 'lucide-react';
import { DashboardButton, MaskIcon } from '../../components/dashboard';
import { useToast } from '../../components/ToastProvider';
import {
    DoctorStorage,
    fetchDoctorChambers,
    upsertAppointment,
    fetchAppointments,
    PracticeChamber,
    fetchQueueSession,
    upsertQueueSession,
    QueueSession,
    DEFAULT_SESSION_META
} from '../../storage';
import { getLocalISODate, displayDate } from '../../utils/date';

interface PatientManualRegistryProps {
    onNavigate: (path: string) => void;
    overrideDoctorId?: string;
}

export const PatientManualRegistry: React.FC<PatientManualRegistryProps> = ({ onNavigate, overrideDoctorId }) => {
    const doctor = overrideDoctorId ? {id:overrideDoctorId} : DoctorStorage.get();
    const { showToast } = useToast();
    // Figma "Book an appointment" (255:12870 → 255:13068 → 255:14107): Appointment → Patient Details → Capacity slot.
    const [step, setStep] = useState<0 | 1 | 2>(0);
    const [bookingSource,setBookingSource]=useState<'walk_in'|'phone'>('walk_in');
    const [chambers, setChambers] = useState<PracticeChamber[]>([]);
    const [selectedChamberId, setSelectedChamberId] = useState<string>('');
    const [isLoading, setIsLoading] = useState(true);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [successMessage, setSuccessMessage] = useState(false);
    const [reservedSlotsCount, setReservedSlotsCount] = useState(0);
    const [isSavingReserved, setIsSavingReserved] = useState(false);
    const [queueSession, setQueueSession] = useState<QueueSession | null>(null);

    const [formData, setFormData] = useState({
        name: '',
        phone: '',
        age: '',
        gender: 'Male' as Gender,
        serialNumber: ''
    });

    const requestId=useRef(crypto.randomUUID());
    const [formError,setFormError]=useState('');
    const today = getLocalISODate();
    const [now,setNow]=useState(Date.now());
    useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),15000);return ()=>clearInterval(timer);},[]);

    useEffect(() => {
        const loadData = async () => {
            if (!doctor?.id) return;
            setIsLoading(true);
            try {
                const data = await fetchDoctorChambers(doctor.id);
                setChambers(data);

                if (data.length > 0) {
                    // Auto-select chamber based on today's schedule
                    const todayDay = new Date().getDay();
                    const scheduledChamber = data.find(c => c.scheduleDays?.includes(todayDay));
                    const initialChamberId = scheduledChamber ? scheduledChamber.id : data[0].id;
                    setSelectedChamberId(initialChamberId);

                    // Fetch Queue Session for Reserved count
                    const session = await fetchQueueSession(doctor.id, initialChamberId, today);
                    setQueueSession(session);
                    setReservedSlotsCount(session.reservedSlotsCount);
                }
            } catch (error) {
                console.error('Error loading chambers:', error);
            } finally {
                setIsLoading(false);
            }
        };
        loadData();
    }, [doctor?.id]);

    useEffect(()=>{
      if(!doctor?.id || !selectedChamberId)return;
      let active=true;
      fetchQueueSession(doctor.id,selectedChamberId,today).then(session=>{if(active){setQueueSession(session);setReservedSlotsCount(session.reservedSlotsCount);}}).catch(()=>setFormError('Chamber settings could not be loaded.'));
      setFormData(prev=>({...prev,serialNumber:''}));
      return ()=>{active=false;};
    },[doctor?.id,selectedChamberId,today]);

    const selectedChamber = useMemo(() =>
        chambers.find(c => c.id === selectedChamberId),
        [chambers, selectedChamberId]);

    const hours=walkInHours(selectedChamber,today,now);
    const handleSaveReservedCount = async (count: number) => {
        if (!doctor?.id || !selectedChamberId) return;
        setIsSavingReserved(true);
        try {
            const currentSession = queueSession || {
                doctorId: doctor.id,
                hospitalId: selectedChamberId,
                date: today,
                isDoctorArrived: false,
                sessionStatus: 'NOT_STARTED',
                reservedSlotsCount: 0,
                meta: DEFAULT_SESSION_META
            };

            const updatedSession = { ...currentSession, reservedSlotsCount: count };
            await upsertQueueSession(updatedSession);
            setQueueSession(updatedSession);
            setReservedSlotsCount(count);
        } catch (error) {
            console.error('Error saving reserved count:', error);
        } finally {
            setIsSavingReserved(false);
        }
    };

    const handleBooking = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!doctor || !selectedChamber || !formData.name || !formData.phone) return;

        if(isSubmitting)return;
        if(!walkInHours(selectedChamber,today).open){setFormError(hours.message);return;}
        if(formData.name.trim().length<2 || !validPatientPhone(formData.phone)) {setFormError('Enter a name and a valid Bangladesh mobile number.');return;}
        setIsSubmitting(true);setFormError('');
        try {
            const {data,error}=await supabase.rpc(bookingSource==='phone'?'register_phone_booking':'register_walk_in',{p_chamber_id:selectedChamber.id,p_request_id:requestId.current,p_name:formData.name.trim(),p_phone:formData.phone,p_age:formData.age?Number(formData.age):null,p_gender:formData.gender,...(bookingSource==='walk_in'?{p_slot:formData.serialNumber?Number(formData.serialNumber):null}:{})});
            if(error)throw error;
            showToast(`${formData.name} registered as serial #${data.booking_slot_number ?? data.serial_number} and added to today's queue.`,'success');
            requestId.current=crypto.randomUUID();setStep(0);
            setFormData({name:'',phone:'',age:'',gender:'Male',serialNumber:''});
        } catch(error:any) {
            const message=error?.code==='P0001'?error.message:'Registration could not be saved. Refresh and retry. Your request can safely be retried.';
            setFormError(message);showToast(message,'error');
        } finally {setIsSubmitting(false);}
    };

    const closeTo = () => onNavigate('/doctor/appointments');
    const maxCapacity = selectedChamber?.dailyBookingLimit || 30;
    const canNext = step === 0 ? !!selectedChamber : step === 1 ? formData.name.trim().length>=2 && validPatientPhone(formData.phone) : true;

    return (
        // Rendered as Figma's centred booking modal (612 wide) on the page; the route stays /doctor/manual-booking.
        <div className="flex animate-fade-in justify-center py-4 font-display md:py-10">
            <form
                onSubmit={step === 2 ? handleBooking : (e) => { e.preventDefault(); if (canNext) setStep((step + 1) as 1 | 2); }}
                className="flex w-full max-w-[612px] flex-col gap-6 rounded-ds-xl bg-white p-6 shadow-ds-modal md:p-6"
                aria-labelledby="book-title"
            >
                <div className="flex items-start justify-between gap-4">
                    <div className="flex flex-col gap-2">
                        <h1 id="book-title" className="text-ds-title-24 text-content-primary">Book an appointment</h1>
                        <p className="text-ds-body text-content-secondary">Walk-in patients join today's queue as soon as you confirm.</p>
                    </div>
                    <button type="button" onClick={closeTo} aria-label="Close" className="grid size-9 shrink-0 place-items-center rounded-full text-content-secondary transition-colors duration-ds-fast ease-ds-out hover:text-[#ed7272]"><X size={22} /></button>
                </div>

                <BookSteps step={step} />
                {!isLoading && <p role={hours.open?'note':'alert'} className="text-sm text-ink-700">{hours.message}</p>}
                {formError && <p role="alert" className="text-red-700">{formError}</p>}

                {isLoading ? (
                    <div className="flex min-h-[160px] items-center justify-center gap-3 text-ds-body text-content-tertiary">
                        <Loader2 className="size-5 animate-spin text-primary-500" /> Loading chambers...
                    </div>
                ) : step === 0 ? (
                    <div className="flex flex-col gap-4">
                        <Field label="Choose Hospital">
                            <Select value={selectedChamberId} onChange={setSelectedChamberId} placeholder="Select Hospital"
                                options={chambers.map(c => ({ value: c.id, label: c.hospitalName }))} />
                        </Field>
                        <div className="grid grid-cols-2 gap-2">
                            <Field label="Choose Date">
                                <div className={`${FIELD} flex items-center text-content-secondary`}>{new Date().toLocaleDateString('en-GB').replace(/\//g, '-')}</div>
                            </Field>
                            <Field label="Session Type">
                                <div className={`${FIELD} flex items-center text-content-secondary`}>Walk-in</div>
                            </Field>
                        </div>
                    </div>
                ) : step === 1 ? (
                    <div className="grid grid-cols-2 gap-x-2 gap-y-4">
                        <Field label="Name">
                            <input type="text" required value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })} className={FIELD} placeholder="Enter patient name" />
                        </Field>
                        <Field label="Age">
                            <input type="number" min="0" max="130" value={formData.age} onChange={e => setFormData({ ...formData, age: e.target.value })} className={FIELD} placeholder="Enter Age" />
                        </Field>
                        <Field label="Gender">
                            <Select value={formData.gender} onChange={v => setFormData({ ...formData, gender: v as Gender })} options={['Male', 'Female'].map(g => ({ value: g, label: g }))} />
                        </Field>
                        <div />
                        <div className="col-span-2">
                            <Field label="Phone Number">
                                <input type="tel" aria-label="Phone Number" required value={formData.phone} onChange={e => setFormData({ ...formData, phone: e.target.value })} className={`${FIELD} border border-ink-100 bg-white`} placeholder="01XXXXXXXXX" aria-describedby="walk-in-phone-hint" />
                                <span id="walk-in-phone-hint" className="text-sm text-ink-700">Use 01 followed by 9 digits, or +880 format.</span>
                            </Field>
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col gap-4">
                        <label className="block">Booking source<select value={bookingSource} onChange={e=>setBookingSource(e.target.value as 'walk_in'|'phone')} className={FIELD}><option value="walk_in">Walk-in — patient has arrived</option><option value="phone">Phone request — not yet arrived</option></select></label><section aria-label="Appointment review" className="rounded-xl bg-slate-50 p-4 space-y-2"><p>{formData.name} · {formData.age || 'Age not supplied'} · {formData.gender}</p><p>{formData.phone}</p><p>{selectedChamber?.hospitalName} · {displayDate(today)} · {bookingSource==='phone'?'Phone booking':'Walk-in'}</p><p>৳{selectedChamber?.feeNormal ?? 0} payable at the chamber</p></section>
                        <Field label="Reserved Slot">
                            <div className={`${FIELD} flex items-center justify-between`}>
                                <span className="text-content-secondary">{reservedSlotsCount>0?`${reservedSlotsCount} capacity places held for walk-ins`:'No slots reserved'}</span>
                                <span className="flex items-center gap-1">
                                    <button type="button" aria-label="Fewer reserved slots" onClick={() => handleSaveReservedCount(Math.max(0, reservedSlotsCount - 1))} disabled={isSavingReserved}
                                        className="grid size-7 place-items-center rounded-full bg-white text-content-secondary disabled:opacity-50"><Minus size={12} /></button>
                                    <button type="button" aria-label="More reserved slots" onClick={() => handleSaveReservedCount(reservedSlotsCount + 1)} disabled={isSavingReserved || (selectedChamber ? reservedSlotsCount >= selectedChamber.dailyBookingLimit : false)}
                                        className="grid size-7 place-items-center rounded-full bg-white text-content-secondary disabled:opacity-50"><Plus size={12} /></button>
                                </span>
                            </div>
                        </Field>
                        <Field label="Preferred capacity place (optional)">
                            <input type="number" min="1" max={maxCapacity} value={formData.serialNumber} onChange={e => setFormData({ ...formData, serialNumber: e.target.value })} className={FIELD} aria-describedby="slot-hint" />
                            <span id="slot-hint" className="text-ds-small text-content-tertiary">Leave blank for the first free capacity place. The patient joins behind all existing waiting patients; the public serial is assigned on registration.</span>
                        </Field>
                    </div>
                )}

                <div className="flex items-center gap-2">
                    {step > 0 && <DashboardButton type="button" variant="secondary" icon={false} onClick={() => setStep((step - 1) as 0 | 1)} className="flex-1 px-4">Back</DashboardButton>}
                    <DashboardButton type="submit" variant="primary" icon={false} disabled={!canNext || isSubmitting || isLoading || !hours.open} className={`${step > 0 ? 'flex-[2]' : 'w-full'} px-4`}>
                        {step < 2 ? 'Next' : isSubmitting ? 'Registering...' : 'Confirm'}
                    </DashboardButton>
                </div>
            </form>
        </div>
    );
};

const FIELD = 'h-[43px] w-full rounded-2xl bg-ink-50 px-3 text-ds-body text-content-primary outline-none placeholder:text-content-tertiary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500';

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
    <label className="flex min-w-0 flex-col gap-3">
        <span className="text-ds-paragraph text-content-secondary">{label}</span>
        {children}
    </label>
);

const Select: React.FC<{ value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; placeholder?: string }> = ({ value, onChange, options, placeholder }) => (
    <span className="relative block">
        <select value={value} onChange={e => onChange(e.target.value)} className={`${FIELD} appearance-none pr-10`}>
            {placeholder && <option value="" disabled>{placeholder}</option>}
            {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <ChevronDown size={18} className="pointer-events-none absolute right-3 top-[12px] text-content-secondary" />
    </span>
);

// Step header: three labelled tabs over an 8px track filled up to the current step (same motif as the prescription wizard).
const BOOK_STEPS = [
    { label: 'Appointment', Icon: CalendarCheck },
    { label: 'Patient Details', Icon: UserSquare },
    { label: 'Review And Confirm', Icon: FileText },
] as const;
const BookSteps: React.FC<{ step: 0 | 1 | 2 }> = ({ step }) => {
    const pct = step === 0 ? 12.5 : step === 1 ? 39.5 : 79;
    return (
        <div className="flex flex-col gap-3" aria-label={`Step ${step + 1} of 3`}>
            <div className="flex justify-between gap-2">
                {BOOK_STEPS.map(({ label, Icon }, i) => (
                    <span key={label} aria-current={i === step ? 'step' : undefined} className={`flex items-center gap-1.5 text-ds-small ${i <= step ? 'text-primary-500' : 'text-content-secondary'}`}>
                        <Icon size={16} strokeWidth={1.5} /> <span className="max-sm:hidden">{label}</span>
                    </span>
                ))}
            </div>
            <div className="relative h-2 rounded-full bg-primary-50">
                <div className="h-full rounded-full bg-primary-500 transition-[width] duration-ds-slow ease-ds-out" style={{ width: `${pct}%` }} />
                <MaskIcon src="/assets/figma/patient-live-appts/progress-indicator.svg" size={7} className="absolute -top-[9px] -translate-x-1/2 text-primary-500 transition-[left] duration-ds-slow ease-ds-out" style={{ left: `${pct}%` }} />
            </div>
        </div>
    );
};
