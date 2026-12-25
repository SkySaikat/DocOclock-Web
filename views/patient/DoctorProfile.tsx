import {SerialFeeQuote,SerialCheckoutButton,FeeQuote} from '../../components/patient/SerialFeeQuote';
import {PatientLanguageToggle} from '../../components/ui/PatientLanguageToggle';
import {usePatientLanguage} from '../../hooks/usePatientLanguage';
import {validPatientPhone} from '../../utils/booking';
import {BookingDatePicker} from '../../components/ui/BookingDatePicker';
import {slotHasPassed,chamberSlots} from '../../utils/booking';
import { consultationMinutes, doctorDisplayName, queueEstimate } from '../../utils/appointments';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Doctor, Chamber, UserRole, Relationship, Appointment } from '../../types';
import { Button } from '../../components/ui/Button';
import { MapPin, Clock, Calendar, CalendarDays, ArrowLeft, ArrowRight, Star, GraduationCap, AlertCircle, CheckCircle, X, ChevronRight, Briefcase, Award, Users, Send, Loader2, ShieldCheck, Zap } from 'lucide-react';
import { fetchAppointments, getCurrentSession, fetchQueueSnapshot, fetchQueueSession, bookAppointment, fetchDoctorReviews, submitDoctorReview, createNotification } from '../../storage';
import { ChamberCard } from '../../components/ui/ChamberCard';
import { validateBooking } from '../../utils/bookingUtils';
import { getLocalISODate, displayDate, getWeekdayNumber } from '../../utils/date';
import {useDialogFocus} from '../../hooks/useDialogFocus';
import { useGoogleCalendar } from '../../hooks/useGoogleCalendar';

interface DoctorProfileProps {
  doctor?: Doctor;
  doctorId?: string;
  onBack: () => void;
  onBookSuccess: () => void;
  userRole?: UserRole;
  onLoginRequest: () => void;
  onNavigate?: (path: string) => void;
}

export const DoctorProfile: React.FC<DoctorProfileProps> = ({ doctor: initialDoctor, doctorId, onBack, onBookSuccess, userRole, onLoginRequest, onNavigate }) => {
  const [chamberError,setChamberError]=useState(false);
  const [availabilityLoading,setAvailabilityLoading]=useState(false);
  const [profileError, setProfileError] = useState(false);
  const [doctor, setDoctor] = useState<Doctor | null>(initialDoctor || null);
  const [activeTab, setActiveTab] = useState<'About' | 'Availability' | 'Experience' | 'Education' | 'Reviews'>('About');
  const { autoSync, isConnected: calConnected } = useGoogleCalendar();
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(()=>new URLSearchParams(window.location.search).get('book')==='1' && userRole===UserRole.PATIENT);
  useEffect(()=>{if(userRole===UserRole.PATIENT && new URLSearchParams(window.location.search).get('book')==='1')setIsBookingModalOpen(true);},[userRole]);
  const bookingDialogRef=useDialogFocus(isBookingModalOpen,()=>setIsBookingModalOpen(false));
  const [confirmedApp, setConfirmedApp] = useState<Appointment | null>(null);
  const [bookingStep, setBookingStep] = useState(1);

  const [chambers, setChambers] = useState<any[]>([]);
  const [isLoadingChambers, setIsLoadingChambers] = useState(true);

  useEffect(() => {
    const fetchDoctorById = async () => {
      if (initialDoctor) {
        setDoctor(initialDoctor);
        return;
      }
      if (!doctorId) return;

      try {
        const { supabase } = await import('../../supabase');
        const { data, error } = await supabase
          .from('public_doctors')
          .select('*')
          .eq('id', doctorId)
          .single();
        
        if (error) throw error;
        if (data) setDoctor({ ...data, name:doctorDisplayName(data.full_name || ''), experienceYears:data.experience_years || 0, totalPatients:data.total_patients || 0, imageUrl:data.image_url, bmdcNumber:data.bmdc_number } as any);
      } catch (err) {
        setProfileError(true);
      }
    };
    fetchDoctorById();
  }, [initialDoctor, doctorId]);

  useEffect(() => {
    const loadChambers = async () => {
      if (!doctor?.id) return;
      setIsLoadingChambers(true);setChamberError(false);
      try {
        const { fetchDoctorChambers } = await import('../../storage');
        const data = await fetchDoctorChambers(doctor.id);
        setChambers(data);
      } catch (error) {
        setChamberError(true);
        console.error('Error loading chambers:', error);
      } finally {
        setIsLoadingChambers(false);
      }
    };
    loadChambers();
  }, [doctor?.id]);

  useEffect(()=>{
    if(profileError){document.querySelector('meta[name="robots"]')?.setAttribute('content','noindex,follow');return;}
    if(doctor){document.title=`${doctorDisplayName(doctor.name)} | DocOclock`;document.querySelector('meta[property="og:title"]')?.setAttribute('content',document.title);}
  },[doctor,profileError]);
  const [selectedDate, setSelectedDate] = useState(()=>{const d=new URLSearchParams(window.location.search).get('date');return d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d>=getLocalISODate()?d:getLocalISODate();});

  const [selectedChamber, setSelectedChamber] = useState<Chamber | null>(null);

  const session = getCurrentSession();
  const [selectedPatientId, setSelectedPatientId] = useState<string>(session?.id || '');
  const [isAddingNew, setIsAddingNew] = useState(false);
  const {t}=usePatientLanguage();
  const [feeQuote,setFeeQuote]=useState<FeeQuote|null>(null);
  const [newPatientData, setNewPatientData] = useState({ name: '', phone:'', gender: 'Male' as const, relationship: 'Other' as Relationship });

  const bookingRequestId = useRef(crypto.randomUUID());
  const [isBooking, setIsBooking] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [bookingNow,setBookingNow]=useState(Date.now());
  useEffect(()=>{const timer=setInterval(()=>setBookingNow(Date.now()),15000);return ()=>clearInterval(timer);},[]);
  useEffect(()=>setBookingError(null),[selectedDate,selectedChamber?.id,isAddingNew,newPatientData.name]);

  const availableChambers=useMemo(()=>chambers.filter(c=>c.schedule.some((s:any)=>Number(s.day)===getWeekdayNumber(selectedDate) && !slotHasPassed(selectedDate,s.endTime,bookingNow))),[chambers,selectedDate,bookingNow]);
  const [existingBookings,setExistingBookings]=useState<Appointment[]>([]);
  const [checkingDuplicate,setCheckingDuplicate]=useState(false);
  const [duplicateError,setDuplicateError]=useState(false);
  useEffect(()=>{
    if(!session?.id || !doctor?.id || !isBookingModalOpen)return;
    let active=true;setCheckingDuplicate(true);setDuplicateError(false);
    fetchAppointments({patientId:session.id,doctorId:doctor.id,date:selectedDate}).then(data=>{if(active)setExistingBookings(data);}).catch(()=>{if(active)setDuplicateError(true);}).finally(()=>{if(active)setCheckingDuplicate(false);});
    return ()=>{active=false;};
  },[session?.id,doctor?.id,selectedDate,isBookingModalOpen]);
  const duplicate=existingBookings.find(a=>['waiting','late','consulting'].includes(a.status) && (a.familyMemberName || '').trim().toLowerCase()===(isAddingNew?newPatientData.name.trim().toLowerCase():''));

  // Time slot & visit details
  const [selectedTimeSlot, setSelectedTimeSlot] = useState<{ serial: number; time: string } | null>(null);
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [visitType, setVisitType] = useState('new_patient');
  const [takenSerials, setTakenSerials] = useState<Set<number>>(new Set());

  useEffect(()=>{if(userRole!==UserRole.PATIENT)return;const p=new URLSearchParams(window.location.search);if(isBookingModalOpen){p.set('book','1');p.set('date',selectedDate);}else{p.delete('book');p.delete('date');}window.history.replaceState({},'',window.location.pathname+(p.size?'?'+p.toString():''));},[isBookingModalOpen,selectedDate,userRole]);
  useEffect(()=>{const restore=()=>setIsBookingModalOpen(new URLSearchParams(window.location.search).get('book')==='1');window.addEventListener('popstate',restore);return ()=>window.removeEventListener('popstate',restore);},[]);

  // Reviews state
  const [reviews, setReviews] = useState<any[]>([]);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);

  useEffect(() => {
    if (doctor?.id) {
      fetchDoctorReviews(doctor.id).then(setReviews);
    }
  }, [activeTab, doctor?.id]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    if (selectedDate && isBookingModalOpen) {
      const dayNumeric = getWeekdayNumber(selectedDate);
      const matches = chambers.filter(c => c.schedule.some(s => Number(s.day)===dayNumeric && !slotHasPassed(selectedDate,s.endTime,bookingNow)));


      if (selectedChamber && !matches.some(m => m.id === selectedChamber.id)) {
        setSelectedChamber(null);
      } else if (matches.length === 1 && !selectedChamber) {
        setSelectedChamber(matches[0] as any);
      }
    }
  }, [selectedDate, chambers, isBookingModalOpen,bookingNow]);

  // Keep stale responses from another date out of the slot picker.
  useEffect(() => {
    if (!selectedChamber || !selectedDate || !isBookingModalOpen) return;
    let active=true;setAvailabilityLoading(true);setTakenSerials(new Set());setSelectedTimeSlot(null);
    import('../../storage').then(({fetchBookingAvailability})=>fetchBookingAvailability(selectedChamber.id,selectedDate))
      .then(data=>{if(active) setTakenSerials(new Set(data.takenSerials));})
      .catch((error)=>{if(active) setBookingError(error instanceof Error?error.message:'Availability could not be loaded. Please retry.');})
      .finally(()=>{if(active) setAvailabilityLoading(false);});
    return ()=>{active=false;};
  }, [selectedChamber?.id, selectedDate,isBookingModalOpen]);

  const [confirmationEstimate,setConfirmationEstimate]=useState<ReturnType<typeof queueEstimate>>(null);
  useEffect(()=>{
    let active=true;setConfirmationEstimate(null);
    if(confirmedApp && confirmedApp.date===getLocalISODate()) {
      Promise.all([fetchQueueSnapshot(confirmedApp.id),fetchQueueSession(confirmedApp.doctorId,confirmedApp.hospitalId,confirmedApp.date)]).then(([queue,session])=>{
        if(active) setConfirmationEstimate(queueEstimate({appointment:confirmedApp,queue,duration:consultationMinutes(selectedChamber?.consultationDurationMinutes),delayMinutes:session.meta.delayMinutes,delayStartedAt:session.meta.delayStartedAt,paused:['BREAK','DELAYED'].includes(session.meta.status)}));
      }).catch(()=>{});
    }
    return ()=>{active=false;};
  },[confirmedApp?.id]);
  const handleBookClick = () => {
    if (userRole === UserRole.PATIENT) {
      bookingRequestId.current = crypto.randomUUID();
      setBookingStep(1);
      setConfirmedApp(null);
      setIsBookingModalOpen(true);
    } else {
      onLoginRequest();
    }
  };

  const BOOKING_STEPS = [
    { label: 'Hospital', icon: '/assets/figma/booking-icon-hospital.svg' },
    { label: 'Appointment', icon: '/assets/figma/booking-icon-appointment.svg' },
    { label: 'Patient Details', icon: '/assets/figma/booking-icon-patient.svg' },
    { label: 'Review And Confirm', icon: '/assets/figma/booking-icon-patient.svg' },
  ];

  const canAdvanceFromStep = (step: number) => {
    if (step === 1) return !!selectedChamber && !isLoadingChambers;
    if(step===2 && (checkingDuplicate || duplicateError || duplicate))return false;
    if(step === 2 && selectedChamber && Number((selectedChamber as any).consultationDurationMinutes)>0) return !availabilityLoading && !bookingError && chamberSlots(selectedChamber as any,selectedDate,bookingNow).some(s=>!s.elapsed && !takenSerials.has(s.serial)) && !!selectedTimeSlot && !slotHasPassed(selectedDate,selectedTimeSlot.time,bookingNow);
    if (step === 3) return !isAddingNew || (newPatientData.name.trim().length > 1 && validPatientPhone(newPatientData.phone));
    if(step===4)return !!feeQuote && !checkingDuplicate && !duplicateError && !duplicate;
    return true;
  };

  const handleConfirmBooking = async () => {
    if (!selectedChamber || !selectedDate || !session || isBooking) return;
    if(Number((selectedChamber as any).consultationDurationMinutes)>0 && !selectedTimeSlot){setBookingStep(2);setBookingError('Choose an available time slot.');return;}
    if(duplicate){setBookingError('You already have an active booking with this doctor on this date. Open My Appointments to change it.');return;}
    if(selectedTimeSlot && slotHasPassed(selectedDate,selectedTimeSlot.time)){setBookingError("That appointment time has passed. Choose a later slot.");setBookingStep(2);return;}
    setIsBooking(true);
    setBookingError(null);

    try {
      const validation = await validateBooking({
        doctorId: doctor.id,
        chamberId: selectedChamber.id,
        selectedDate
      });

      if (!validation.success) {
        setBookingError(validation.reason || 'UNKNOWN');
        return;
      }

      const finalPatientId = session.id;
      const appointmentTime = selectedTimeSlot?.time || (selectedChamber as any).schedule[0]?.startTime || 'N/A';

      const doctorName = doctor.name || (doctor as any).full_name || '';
      const newApp = await bookAppointment(
        doctor.id,
        doctorName,
        selectedChamber.id,
        (selectedChamber as any).hospitalName || '',
        (selectedChamber as any).address || '',
        (selectedChamber as any).feeNormal || 0,
        selectedDate,
        appointmentTime,
        finalPatientId,
        isAddingNew ? newPatientData.name : session.name,
        session.phone || '',
        {
          requestId: bookingRequestId.current,
          preferredSerial: selectedTimeSlot?.serial,
          chiefComplaint: chiefComplaint || undefined,
          visitType: visitType || undefined,
          familyPhone:isAddingNew ? newPatientData.phone : undefined,
          familyMemberName: isAddingNew ? newPatientData.name.trim() : undefined,
        }
      );

      // Sync to patient's Google Calendar if connected (non-blocking)
      if (newApp && !newApp.paymentPending && calConnected) {
        autoSync([{
          id: newApp.id,
          patientName: isAddingNew ? newPatientData.name : session.name,
          patientEmail: session.email,
          date: selectedDate,
          time: newApp.time,
          chamberName: (selectedChamber as any).hospitalName || '',
          chamberLocation: (selectedChamber as any).address || '',
          fee: (selectedChamber as any).feeNormal || 0,
          serialNumber: newApp.serialNumber || 0,
        }]);
      }

      setConfirmedApp(newApp);
    } catch (err: any) {
      setBookingError(err.message || 'UNKNOWN');
    } finally {
      setIsBooking(false);
    }
  };

  const getBookingErrorMessage = (reason: string) => {
    switch (reason) {
      case "LIMIT_REACHED":
        return "Booking limit reached for this date. Please try another day.";
      case "NO_SCHEDULE":
        return "Doctor is not available at this hospital on selected date.";
      case "DOCTOR_OFF":
        return "Doctor is unavailable on selected date.";
      default:
        // Show actual error for non-standard codes (e.g. Supabase column errors)
        return reason && reason.length < 200 ? reason : "Unable to complete booking. Please try again.";
    }
  };

  const finishAndGoToAppointments = () => {
    setIsBookingModalOpen(false);
    if (onNavigate) {
      onNavigate('/patient/appointments');
    } else {
      onBookSuccess();
    }
  };

  if (!doctor) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-6">
        <div className="w-12 h-12 border-4 border-medical-100 border-t-medical-600 rounded-full animate-spin mb-4" />
        <p className="font-bold text-slate-400">Loading Specialist Profile...</p>
      </div>
    );
  }

  const consultFee = chambers[0]?.feeNormal;
  const followUpFee = chambers[0]?.feeReport;
  const infoRows: [string, React.ReactNode][] = [
    ['BMDC Number', doctor.bmdcNumber || (doctor as any).bmdc_number || '—'],
    ['Specialty', doctor.specialty || '—'],
    ['Consultation Fee', consultFee != null ? <>৳{consultFee} <span className="ml-2 text-content-tertiary">payable at chamber</span></> : isLoadingChambers ? 'Loading fee…' : 'Confirm with chamber'],
    ['Follow-Up Fee', isLoadingChambers ? 'Loading fee…' : followUpFee != null ? <>৳{followUpFee}</> : 'Confirm the follow-up fee with the chamber'],
    ['Experience', `${doctor.experienceYears || (doctor as any).experience_years || 0}+ years`],

  ];

  const minFee = chambers.length ? Math.min(...chambers.map((c: any) => Number(c.feeNormal) || 0)) : null;
  const feesDiffer = chambers.length > 1 && new Set(chambers.map((c: any) => c.feeNormal)).size > 1;
  const expYears = doctor.experienceYears || (doctor as any).experience_years || 0;
  const patientsCount = doctor.totalPatients || (doctor as any).total_patients || 0;
  const bmdc = doctor.bmdcNumber || (doctor as any).bmdc_number || '—';
  const initials = (doctor.name || 'Dr').replace(/^Dr\.?\s*/i, '').split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();

  const stats: { label: string; value: React.ReactNode }[] = [
    { label: 'Experience', value: `${expYears}+ Years` },
    { label: 'BMDC Number', value: bmdc },
    { label: 'Rating', value: <span className="flex items-center gap-1"><Star size={15} className="fill-amber-400 text-amber-400" />{reviews.length ? (reviews.reduce((sum,r)=>sum+Number(r.rating),0)/reviews.length).toFixed(1) : 'No reviews yet'}</span> },
    { label: 'Reviews', value: String(reviews.length) },
  ];

  // The big, focused call to action — used in the hero card (desktop) and the sticky bar (phone).
  const renderBook = (className = '') => (
    <button
      type="button"
      onClick={handleBookClick}
      className={`btn-sheen group relative inline-flex items-center justify-center gap-3 rounded-2xl bg-gradient-to-b from-primary-400 to-primary-600 font-semibold text-white shadow-[0_12px_28px_-8px_rgb(var(--color-primary-600)/0.7)] transition-all duration-300 ease-out hover:-translate-y-0.5 hover:shadow-[0_16px_34px_-8px_rgb(var(--color-primary-600)/0.85)] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 active:translate-y-0 active:scale-[0.98] motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${className}`}
    >
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 animate-ping rounded-2xl bg-primary-500/20 [animation-duration:2.8s] motion-reduce:hidden" />
      <CalendarDays size={20} />
      Book Appointment
      <ArrowRight size={18} className="transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transition-none" />
    </button>
  );

  return (
    // Hero card (portrait + identity + stats | fee + Book Appointment), then tabs/content with an "At a Glance" side card.
    <div className="mx-auto w-full max-w-[1312px] px-4 pb-40 pt-6 font-display md:px-6 md:pb-12">
      {/* Breadcrumb (desktop) / back (phone) */}
      <nav aria-label="Breadcrumb" className="mb-5 flex items-center gap-2 text-[14px] text-content-secondary">
        <button onClick={onBack} aria-label="Back" className="grid size-9 place-items-center rounded-full bg-white shadow-sm transition-colors hover:text-primary-600 md:hidden"><ArrowLeft size={18} /></button>
        <button onClick={() => onNavigate?.('/')} className="hidden hover:text-primary-600 md:inline">Home</button>
        <span className="hidden text-ink-300 md:inline">/</span>
        <button onClick={() => onNavigate?.('/patient/doctors')} className="hover:text-primary-600">Find Doctors</button>
        <span className="text-ink-300">/</span>
        <span className="truncate font-medium text-content-primary">{doctor.name}</span>
      </nav>

      {/* Hero */}
      <section className="dc-rise overflow-hidden rounded-[28px] border border-ink-100 bg-white shadow-sm">
        <div className="grid lg:grid-cols-[1fr_360px]">
          <div className="flex flex-col gap-6 p-5 sm:flex-row sm:p-8">
            <div className="relative mx-auto shrink-0 sm:mx-0">
              {doctor.imageUrl ? (
                <img src={doctor.imageUrl} alt={doctor.name} className="size-[132px] rounded-[26px] object-cover object-top shadow-md ring-4 ring-primary-50 sm:h-[200px] sm:w-[170px]" />
              ) : (
                <span className="grid size-[132px] place-items-center rounded-[26px] bg-primary-100 font-display text-[40px] font-bold text-primary-700 ring-4 ring-primary-50 sm:h-[200px] sm:w-[170px]">{initials}</span>
              )}
              <span className="absolute -bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary-500 px-3 py-1 text-[12px] font-semibold text-white shadow-md">
                <ShieldCheck size={13} /> BMDC details
              </span>
            </div>

            <div className="flex min-w-0 flex-1 flex-col gap-4 text-center sm:text-left">
              <div className="flex flex-col gap-1.5">
                <h1 className="font-display text-[28px] font-bold leading-tight text-ink-900 md:text-[34px]">{doctor.name}</h1>
                {doctor.degrees && <p className="text-[16px] text-content-secondary">{doctor.degrees}</p>}
                {doctor.specialty && (
                  <p className="mx-auto w-fit rounded-full bg-primary-50 px-3 py-1 text-[14px] font-medium text-primary-700 sm:mx-0">{doctor.specialty}</p>
                )}
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4 sm:gap-0 sm:divide-x sm:divide-ink-100">
                {stats.map((st) => (
                  <div key={st.label} className="flex flex-col gap-1 sm:px-4 sm:first:pl-0">
                    <dt className="text-[13px] text-content-secondary">{st.label}</dt>
                    <dd className="flex justify-center text-[16px] font-semibold text-ink-900 sm:justify-start">{st.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          {/* Fee + booking panel (desktop; phones get the sticky bar below) */}
          <div className="hidden flex-col justify-center gap-5 border-l border-ink-100 bg-gradient-to-b from-primary-50/70 to-white p-8 lg:flex">
            <div>
              <p className="text-[15px] font-semibold text-ink-700">Consultation Fee</p>
              <p className="mt-1 flex items-baseline gap-2">
                <span className="font-display text-[44px] font-extrabold leading-none text-primary-600">{minFee != null ? `৳${minFee}` : '—'}</span>
                <span className="text-[14px] text-content-secondary">{feesDiffer ? 'starting fee' : 'payable at chamber'}</span>
              </p>
            </div>
            {renderBook('h-14 w-full text-[17px]')}
            <ul className="flex flex-col gap-2 text-[14px] text-content-secondary">
              <li className="flex items-center gap-2"><Zap size={15} className="text-primary-500" /> Serial confirmed instantly</li>
              <li className="flex items-center gap-2"><Clock size={15} className="text-primary-500" /> About {consultationMinutes(chambers[0]?.consultationDurationMinutes)} minutes per visit (estimate)</li>
            </ul>
          </div>
        </div>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          {/* Tabs */}
          <div role="tablist" className="no-scrollbar flex gap-2 overflow-x-auto px-2">
            {(['About', 'Availability', 'Experience', 'Education', 'Reviews'] as const).map((tab) => (
              <button
                key={tab}
                role="tab"
                aria-selected={activeTab === tab}
                onClick={() => setActiveTab(tab)}
                className={`relative whitespace-nowrap px-4 py-2 text-[14px] transition-colors duration-ds-fast ease-ds-out ${activeTab === tab ? 'text-primary-500' : 'text-content-secondary hover:text-content-primary'}`}
              >
                {tab}
                {activeTab === tab && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-primary-500" />}
              </button>
            ))}
          </div>

          {/* Info Box */}
          <section className="flex min-h-[240px] flex-col gap-6 rounded-ds-lg bg-white p-6">
            {activeTab === 'About' && (
              <>
                <div className="flex items-center justify-between">
                  <h2 className="text-ds-title-24 text-content-primary">Personal Information</h2>
                  <Users size={22} strokeWidth={1.5} className="text-content-secondary" />
                </div>
                {doctor.about && <p className="text-ds-paragraph leading-relaxed text-content-secondary">{doctor.about}</p>}
                <dl className="flex flex-col gap-4">
                  {infoRows.map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-4 text-ds-paragraph">
                      <dt className="text-content-secondary">{k}</dt>
                      <dd className="text-right text-content-secondary">{v}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}

            {activeTab === 'Availability' && (
              chambers.length === 0 ? (
                <p className="py-16 text-center text-ds-body text-content-tertiary">No chamber schedule set</p>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {chambers.map(c => (
                    <ChamberCard
                      key={c.id}
                      chamber={{ hospitalName: c.hospitalName, location: c.address, schedule: c.schedule, fee: c.feeNormal, availableToday: true }}
                      onSelect={handleBookClick}
                    />
                  ))}
                </div>
              )
            )}

            {activeTab === 'Experience' && (
              <div className="flex items-start gap-4">
                <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary-50 text-primary-500"><Briefcase size={22} /></span>
                <div className="flex flex-col gap-1">
                  <h3 className="text-ds-title-20 text-content-primary">{doctor.specialty}</h3>
                  <p className="text-ds-small text-content-tertiary">Over {doctor.experienceYears || (doctor as any).experience_years || 0} years of practice</p>
                  <p className="text-ds-paragraph leading-relaxed text-content-secondary">
                    Clinical practice focused on {doctor.specialty}. Contact the chamber to confirm experience and available services.
                  </p>
                </div>
              </div>
            )}

            {activeTab === 'Education' && (
              <div className="flex flex-col gap-3">
                {(doctor.degrees || '').split(',').map(d => d.trim()).filter(Boolean).map((degree, idx) => (
                  <div key={idx} className="flex items-center gap-3 rounded-[20px] bg-page p-4">
                    <GraduationCap size={18} className="text-primary-500" />
                    <span className="text-ds-paragraph text-content-primary">{degree}</span>
                  </div>
                ))}
                {!doctor.degrees && <p className="text-ds-body text-content-tertiary">No degrees listed.</p>}
              </div>
            )}

            {activeTab === 'Reviews' && (
              <div className="flex flex-col gap-6">
                {userRole === UserRole.PATIENT && !reviewSubmitted && (
                  <div className="flex flex-col gap-4 rounded-2xl bg-primary-50 p-5">
                    <h4 className="text-ds-title-20 text-content-primary">Leave a Review</h4>
                    <div className="flex items-center gap-2">
                      {[1, 2, 3, 4, 5].map(star => (
                        <button key={star} onClick={() => setReviewRating(star)} aria-label={`${star} star${star > 1 ? 's' : ''}`} className="transition-transform duration-ds-fast ease-ds-out hover:scale-110">
                          <Star size={26} className={star <= reviewRating ? 'fill-amber-400 text-amber-400' : 'text-ink-300'} />
                        </button>
                      ))}
                      <span className="ml-2 text-ds-body text-content-secondary">{reviewRating}/5</span>
                    </div>
                    <textarea
                      rows={3}
                      placeholder="Share your experience with this doctor..."
                      className="w-full resize-none rounded-2xl bg-white px-4 py-3 text-ds-body text-content-primary outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500"
                      value={reviewComment}
                      onChange={e => setReviewComment(e.target.value)}
                    />
                    <button
                      disabled={submittingReview || !reviewComment.trim()}
                      onClick={async () => {
                        if (!session || !doctor?.id) return;
                        setSubmittingReview(true);
                        try {
                          await submitDoctorReview(doctor.id, session.id, session.name, reviewRating, reviewComment);
                          setReviewSubmitted(true);
                          fetchDoctorReviews(doctor.id).then(setReviews);
                        } catch { }
                        setSubmittingReview(false);
                      }}
                      className="btn-sheen relative flex w-fit items-center gap-2 overflow-hidden rounded-full bg-primary-500 px-5 py-2.5 text-ds-body text-white disabled:opacity-50"
                    >
                      {submittingReview ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                      Submit Review
                    </button>
                  </div>
                )}
                {reviewSubmitted && (
                  <p className="flex items-center gap-3 rounded-2xl bg-primary-50 p-4 text-ds-body text-primary-700"><CheckCircle size={18} /> Review submitted! Thank you.</p>
                )}
                {reviews.length === 0 ? (
                  <div className="flex flex-col items-center gap-3 py-12">
                    <Star size={30} className="text-ink-300" />
                    <p className="text-ds-body text-content-tertiary">No reviews yet. Be the first!</p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    {reviews.map((r, i) => (
                      <div key={i} className="flex flex-col gap-2 rounded-[20px] bg-page p-4">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-2">
                            <span className="grid size-8 place-items-center rounded-full bg-primary-100 text-ds-small text-primary-700">{r.patient_name?.charAt(0) || 'P'}</span>
                            <span className="text-ds-body text-content-primary">{r.patient_name || 'Patient'}</span>
                          </span>
                          <span className="flex">
                            {[1, 2, 3, 4, 5].map(st => <Star key={st} size={14} className={st <= r.rating ? 'fill-amber-400 text-amber-400' : 'text-ink-300'} />)}
                          </span>
                        </div>
                        <p className="text-ds-body leading-relaxed text-content-secondary">{r.comment}</p>
                        <p className="text-ds-small text-content-tertiary">{new Date(r.created_at).toLocaleDateString()}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* At a Glance — where and when the doctor sits, and what it costs */}
        <aside className="flex flex-col gap-4 lg:sticky lg:top-24">
          <div className="rounded-[24px] border border-ink-100 bg-white p-6 shadow-sm">
            <h2 className="mb-4 font-display text-[20px] font-bold text-primary-700">At a Glance</h2>
            {isLoadingChambers ? (
              <div role="status" className="min-h-24 rounded-2xl bg-ink-50 p-4 text-ink-700">Loading chamber times and fees…</div>
            ) : chamberError ? (<p role="alert">Chamber details could not be loaded. Please reload to retry.</p>) : chambers.length === 0 ? (
              <p className="text-[15px] text-content-tertiary">No chamber schedule has been set yet.</p>
            ) : (
              <div className="flex flex-col gap-4">
                {chambers.map((c: any) => (
                  <div key={c.id} className="flex flex-col gap-3 rounded-2xl bg-page p-4">
                    <div>
                      <p className="flex items-center gap-2 font-semibold text-ink-900"><MapPin size={15} className="shrink-0 text-primary-500" />{c.hospitalName}</p>
                      {c.address && <p className="ml-[23px] text-[13px] text-content-secondary">{c.address}</p>}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((label, idx) => {
                        const on = c.schedule?.some((sc: any) => Number(sc.day) === idx);
                        return <span key={label} className={`rounded-lg px-2 py-0.5 text-[12px] font-medium ${on ? 'bg-primary-100 text-primary-700' : 'bg-white text-ink-300'}`}>{label}</span>;
                      })}
                    </div>
                    <div className="flex items-center justify-between text-[14px]">
                      <span className="flex items-center gap-1.5 text-content-secondary"><Clock size={14} />{c.schedule?.[0] ? `${c.schedule[0].startTime} - ${c.schedule[0].endTime}` : 'By appointment'}</span>
                      <span className="font-semibold text-ink-900">৳{c.feeNormal}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Phone: sticky fee + booking bar (desktop has the hero panel) */}
      <div className={`pointer-events-none fixed inset-x-0 z-50 px-3 lg:hidden ${userRole === UserRole.PATIENT ? 'bottom-[calc(84px+env(safe-area-inset-bottom))]' : 'bottom-[calc(12px+env(safe-area-inset-bottom))]'}`}>
        <div className="pointer-events-auto flex items-center gap-3 rounded-[22px] border border-ink-100 bg-white/95 p-2.5 pl-5 shadow-[0_12px_40px_-8px_rgba(0,0,0,0.25)] backdrop-blur">
          <div className="min-w-0 flex-1">
            <p className="whitespace-nowrap text-[12px] text-content-secondary">Consultation Fee</p>
            <p className="font-display text-[22px] font-extrabold leading-none text-primary-600">{minFee != null ? `৳${minFee}` : '—'}</p>
          </div>
          {renderBook('h-12 shrink-0 gap-2 px-4 text-[14px] sm:px-5 sm:text-[15px]')}
        </div>
      </div>

      {/* BOOKING MODAL — 4-step wizard matching Figma "Get an Appointment" stepper */}
      {isBookingModalOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div ref={bookingDialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Book appointment" className="w-full max-w-[560px] bg-[#fdfdfd] p-0 overflow-hidden relative max-h-[92dvh] flex flex-col rounded-[20px] shadow-[0px_-4px_24px_0px_rgba(0,0,0,0.08)] animate-fade-in-up">
            {confirmedApp?.paymentPending ? <div className="p-6 space-y-4"><h2 className="text-2xl font-bold">{t('Payment required','পেমেন্ট প্রয়োজন')}</h2><p>{t('Your place is held for up to 10 minutes. The serial is confirmed only after payment validation.','আপনার স্থান সর্বোচ্চ ১০ মিনিট ধরে রাখা হবে। পেমেন্ট যাচাইয়ের পর সিরিয়াল নিশ্চিত হবে।')}</p><SerialCheckoutButton appointmentId={confirmedApp.id} /><button className="underline" onClick={finishAndGoToAppointments}>My Appointments</button></div> : confirmedApp ? (
              <div className="flex min-h-0 flex-col p-4 text-center animate-fade-in sm:p-6">
                <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-3 shadow-inner">
                  <CheckCircle size={26} />
                </div>
                <h2 className="font-display text-3xl font-black text-ink-800 mb-2 tracking-tight">Booking Confirmed!</h2>
                <p className="text-slate-600 mb-3 font-medium">Your appointment is scheduled with <br /><span className="text-medical-600 font-bold">{doctor.name}</span></p>

                <div className="bg-slate-50 rounded-ds-xl p-3 mb-3 border border-slate-100 flex flex-col items-center">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-3">Your Serial No.</p>
                  <p className="font-stat text-5xl font-black text-ink-800 leading-none">#{confirmedApp.serialNumber ?? "-"}</p>
                </div>

                <dl className="min-h-0 overflow-y-auto text-left mb-3 space-y-2 text-sm text-content-secondary">
                  <div><dt className="font-semibold">Date and chamber time</dt><dd>{displayDate(confirmedApp.date)} · {confirmedApp.time}</dd></div>
                  <div><dt className="font-semibold">Chamber</dt><dd>{confirmedApp.hospitalName} · {confirmedApp.chamberLocation}</dd></div>
                  <div><dt className="font-semibold">Payment</dt><dd>৳{confirmedApp.fee} payable at the chamber. No online payment has been collected.</dd></div>
                  <div><dt className="font-semibold">Queue estimate</dt><dd>{confirmationEstimate ? `${confirmationEstimate.patientsAhead} people ahead · estimated start ${confirmationEstimate.estimatedTime.toLocaleTimeString('en-BD',{timeZone:'Asia/Dhaka',hour:'numeric',minute:'2-digit'})}. Times may change.` : confirmedApp.date===getLocalISODate() ? 'Loading today’s estimate. Track Serial has the latest queue status.' : 'Live estimates become available on your appointment date.'} Open Track Serial for updates; allow 15 minutes to arrive.</dd></div>
                </dl>
                <p className="text-xs mb-3">Your confirmation is saved in My Appointments. Email and SMS delivery are not guaranteed.</p>
                <Button fullWidth className="h-12 shrink-0 text-sm font-bold" onClick={finishAndGoToAppointments}>View My Schedule</Button>
              </div>
            ) : (
              <>
                {/* Blue header banner — exact Figma treatment */}
                <div className="shrink-0 sticky top-0 z-20 bg-medical-500 overflow-hidden py-3 px-5">
                  <PatientLanguageToggle />
                  <img src="/assets/figma/booking-vector25.svg" alt="" className="absolute -top-2 right-6 w-24 opacity-90 pointer-events-none" />
                  <img src="/assets/figma/booking-vector26.svg" alt="" className="absolute top-8 right-24 w-16 opacity-70 pointer-events-none" />
                  <div className="relative flex items-start justify-between">
                    <h3 className="font-sans font-medium text-white text-[28px] sm:text-[32px] tracking-[0.64px] leading-tight max-w-[240px]">Get an Appointment</h3>
                    <button onClick={() => setIsBookingModalOpen(false)} className="w-10 h-10 bg-white/15 hover:bg-white/25 transition-colors flex items-center justify-center rounded-full shrink-0" aria-label="Close"><X size={18} className="text-white" /></button>
                  </div>
                </div>

                {/* Floating stepper card */}
                <div className="mx-3.5 mt-4 relative bg-medical-50 border-8 border-white rounded-[20px] py-6 px-4 sm:px-6 shadow-[0px_8px_20px_rgb(var(--color-primary-700)_/_8%)]">
                  <div className="flex items-center w-full">
                    {BOOKING_STEPS.map((step, i) => {
                      const idx = i + 1;
                      const isActive = idx === bookingStep;
                      const isDone = idx < bookingStep;
                      const isOn = isActive || isDone;
                      return (
                        <React.Fragment key={step.label}>
                          {i > 0 && <div className={`flex-1 h-px min-w-[8px] transition-colors duration-500 ${idx <= bookingStep ? 'bg-medical-400' : 'bg-medical-200'}`} />}
                          <div className="flex flex-col items-center gap-1 shrink-0">
                            <div className={`w-9 h-9 rounded-full flex items-center justify-center transition-all duration-300 ${isOn ? 'bg-medical-400 shadow-[0_0_0_4px_rgb(var(--color-primary-400)_/_15%)]' : 'bg-white border border-medical-200'} ${isActive ? 'scale-110' : ''}`}>
                              <img src={step.icon} alt="" className={`w-4 h-4 ${isOn ? 'brightness-0 invert' : 'opacity-50'}`} />
                            </div>
                            <p className={`text-[10px] sm:text-[12px] font-medium text-center leading-tight max-w-[74px] transition-colors duration-300 ${isOn ? 'text-medical-400' : 'text-[#595959]'}`}>{step.label}</p>
                          </div>
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>

                {/* STEP BODY */}
                <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
                  {bookingStep === 1 && (
                    <div className="space-y-6 animate-fade-in-up">
                      <div className="space-y-2.5">
                        <p className="font-sans text-[15px] text-[#171717]">Choose Date</p>
                        <BookingDatePicker value={selectedDate} onChange={setSelectedDate} />
                      </div>

                      {selectedDate && (
                        <div className="space-y-2.5 animate-fade-in-up">
                          <p className="font-sans text-[15px] text-[#171717]">Choose Hospital</p>
                          {isLoadingChambers ? <p role="status">Loading chamber availability…</p> : chamberError ? <p role="alert">Chambers could not be loaded. Close and reopen this profile to retry.</p> : availableChambers.length === 0 ? (
                            <div className="bg-rose-50 p-5 rounded-[8px] border border-rose-100 flex items-center gap-3 text-rose-600">
                              <AlertCircle size={20} className="shrink-0" />
                              <p className="text-sm font-bold">{chambers.some(c=>c.schedule.some((s:any)=>Number(s.day)===getWeekdayNumber(selectedDate)))?'This chamber session has ended. Choose another date.':'No chamber session is scheduled on this date.'}</p>
                            </div>
                          ) : (
                            <div className="space-y-2.5">
                              {availableChambers.map((c: any) => (
                                <button
                                  key={c.id}
                                  onClick={() => setSelectedChamber(c)}
                                  className={`w-full text-left bg-white drop-shadow-[0px_0px_0.5px_rgba(0,0,0,0.25)] rounded-[8px] px-4 py-3 flex items-center justify-between transition-all ${selectedChamber?.id === c.id ? 'ring-2 ring-medical-400' : 'hover:ring-1 ring-medical-200'}`}
                                >
                                  <div>
                                    <h4 className="font-semibold text-[#171717] text-[14px]">{c.hospitalName}</h4>
                                    <p className="text-[12px] text-[#595959] mt-0.5">{c.schedule[0]?.startTime} - {c.schedule[0]?.endTime}</p>
                                  </div>
                                  <span className="text-[15px] font-semibold text-medical-500 shrink-0">৳ {c.feeNormal}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {bookingStep===2 && checkingDuplicate && <p role="status">Checking your existing bookings…</p>}
                  {bookingStep===2 && duplicateError && <p role="alert">Could not check existing bookings. Close and reopen booking to retry.</p>}
                  {bookingStep>=2 && duplicate && <div role="alert" className="rounded-xl bg-amber-50 p-4 text-amber-900"><p>You already have an active booking on this date. Change it in My Appointments.</p><button className="underline p-2" onClick={()=>onNavigate?.('/patient/appointments')}>My Appointments</button><button className="underline p-2" onClick={()=>{setIsAddingNew(true);setBookingStep(3);}}>Book for a family member</button></div>}
                  {bookingStep === 2 && selectedChamber && (
                    <div className="space-y-6 animate-fade-in-up">
                      <div className="flex items-center justify-between bg-medical-50 rounded-[8px] px-4 py-3">
                        <span className="text-[13px] font-medium text-[#171717]">{(selectedChamber as any).hospitalName}</span>
                        <span className="text-[12px] text-[#595959]">{displayDate(selectedDate)}</span>
                      </div>
                      {(selectedChamber as any).consultationDurationMinutes > 0 ? (() => {
                        const dur = (selectedChamber as any).consultationDurationMinutes as number;
                        const daySchedule=(selectedChamber as any).schedule.find((s:any)=>Number(s.day)===getWeekdayNumber(selectedDate));
                        const startTime: string = daySchedule?.startTime || '09:00';
                        const endTime: string = daySchedule?.endTime || '17:00';
                        const limit: number = Math.min((selectedChamber as any).dailyBookingLimit || 20,daySchedule?.dailyLimit || 20);
                        const [startH, startM] = startTime.split(':').map(Number);
                        const [endH, endM] = endTime.split(':').map(Number);
                        const totalMins = (endH * 60 + endM) - (startH * 60 + startM);
                        const maxSlots = Math.min(limit, Math.floor(totalMins / dur));
                        const slots = Array.from({ length: maxSlots }, (_, i) => {
                          const totalOffset = startH * 60 + startM + i * dur;
                          const h = Math.floor(totalOffset / 60);
                          const m = totalOffset % 60;
                          const period = h >= 12 ? 'PM' : 'AM';
                          const h12 = h > 12 ? h - 12 : h === 0 ? 12 : h;
                          return { serial: i + 1, time: `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`, label: `${h12}:${String(m).padStart(2,'0')} ${period}` };
                        });
                        return (
                          <div className="space-y-2.5">
                            <p className="font-sans text-[15px] text-[#171717]">Choose estimated time slot</p>{availabilityLoading && <p role="status">Refreshing available slots…</p>}
                            <div className="grid grid-cols-3 gap-2">
                              {slots.map(slot => {
                                const elapsed=slotHasPassed(selectedDate,slot.time,bookingNow);
                                const taken = takenSerials.has(slot.serial);
                                const selected = selectedTimeSlot?.serial === slot.serial;
                                return (
                                  <button
                                    key={slot.serial}
                                    disabled={taken || elapsed || availabilityLoading}
                                    onClick={() => setSelectedTimeSlot(selected ? null : slot)}
                                    className={`p-3 rounded-[8px] text-center transition-all ${taken || elapsed ? 'bg-slate-100 text-slate-600 cursor-not-allowed' : selected ? 'bg-medical-100 ring-2 ring-medical-500 text-medical-500' : 'bg-white drop-shadow-[0px_0px_0.5px_rgba(0,0,0,0.25)] hover:ring-1 ring-medical-200 text-[#171717]'}`}
                                  >
                                    <p className="text-xs font-semibold">{slot.label}</p>
                                    <p className="text-[9px] text-[#595959] mt-0.5">Slot {slot.serial}</p>
                                    {(taken || elapsed) && <p className="text-xs font-semibold text-slate-700 mt-0.5">{elapsed?"Time passed":"Taken"}</p>}
                                  </button>
                                );
                              })}
                            </div>
                            {!selectedTimeSlot && <p className="text-[11px] text-[#595959]">Choose a time slot to continue. Your serial stays fixed; queue order follows confirmed bookings and explicit chamber priority. Cancelled capacity places can be reused. This is an estimated time, not a guaranteed consultation start.</p>}
                          </div>
                        );
                      })() : (
                        <div className="bg-medical-50 rounded-[8px] p-6 text-center">
                          <p className="text-sm font-medium text-[#171717]">You'll be assigned the next available serial</p>
                          <p className="text-[12px] text-[#595959] mt-1">This doctor doesn't use fixed time slots</p>
                        </div>
                      )}
                    </div>
                  )}

                  {bookingStep === 3 && (
                    <div className="space-y-6 animate-fade-in-up">
                      <div className="space-y-2.5">
                        <p className="font-sans text-[15px] text-[#171717]">Who is this appointment for?</p>
                        <select
                          value={isAddingNew ? 'ADD_NEW' : selectedPatientId}
                          onChange={e => {
                            if (e.target.value === 'ADD_NEW') setIsAddingNew(true);
                            else { setIsAddingNew(false); setSelectedPatientId(e.target.value); }
                          }}
                          className="w-full bg-white drop-shadow-[0px_0px_0.5px_rgba(0,0,0,0.25)] rounded-[8px] px-4 py-3 font-medium text-[#171717] outline-none"
                        >
                          {session && <option value={session.id}>{session.name} (Self)</option>}
                          <option value="ADD_NEW">+ Family Member</option>
                        </select>
                      </div>

                      {isAddingNew && (
                        <div className="p-5 bg-medical-50 rounded-[12px] space-y-3 animate-fade-in">
                          <input aria-label="Family patient full name" placeholder="Full Name" value={newPatientData.name} onChange={e => setNewPatientData({ ...newPatientData, name: e.target.value })} className="w-full bg-white drop-shadow-[0px_0px_0.5px_rgba(0,0,0,0.25)] rounded-[8px] px-4 py-3 font-medium outline-none" />
<label className="block">Family patient mobile<input type="tel" value={newPatientData.phone} onChange={e=>setNewPatientData({...newPatientData,phone:e.target.value})} className="block w-full rounded-lg border p-3" /></label>
                          <div className="flex gap-2">
                            <select className="flex-1 bg-white drop-shadow-[0px_0px_0.5px_rgba(0,0,0,0.25)] rounded-[8px] px-4 py-3 font-medium outline-none" onChange={e => setNewPatientData({ ...newPatientData, gender: e.target.value as any })}>
                              <option>Male</option><option>Female</option>
                            </select>
                            <select className="flex-1 bg-white drop-shadow-[0px_0px_0.5px_rgba(0,0,0,0.25)] rounded-[8px] px-4 py-3 font-medium outline-none" onChange={e => setNewPatientData({ ...newPatientData, relationship: e.target.value as any })}>
                              <option>Child</option><option>Spouse</option><option>Parent</option>
                            </select>
                          </div>
                        </div>
                      )}

                      <div className="space-y-2.5">
                        <p className="font-sans text-[15px] text-[#171717]">Visit Type</p>
                        <select value={visitType} onChange={e => setVisitType(e.target.value)} className="w-full bg-white drop-shadow-[0px_0px_0.5px_rgba(0,0,0,0.25)] rounded-[8px] px-4 py-3 font-medium text-[#171717] outline-none">
                          <option value="new_patient">New Patient</option>
                          <option value="follow_up">Follow-up</option>
                          <option value="report_discussion">Report Discussion</option>
                          <option value="chronic_condition">Chronic Condition</option>
                          <option value="emergency">Emergency</option>
                        </select>
                      </div>
                      <div className="space-y-2.5">
                        <p className="font-sans text-[15px] text-[#171717]">Reason for visit <span className="text-[#595959] text-[12px]">(optional)</span></p>
                        <textarea rows={2} placeholder="e.g. Chest pain, shortness of breath..." value={chiefComplaint} onChange={e => setChiefComplaint(e.target.value)} className="w-full px-4 py-3 bg-white drop-shadow-[0px_0px_0.5px_rgba(0,0,0,0.25)] rounded-[8px] text-sm font-medium text-[#171717] outline-none resize-none focus:ring-2 ring-medical-400/30 transition-all" />
                      </div>
                    </div>
                  )}

                  {bookingStep === 4 && selectedChamber && (
                    <div className="space-y-5 animate-fade-in-up">
                      <p className="font-sans text-[15px] text-[#171717] mb-1">{t('Review and confirm','দেখে নিশ্চিত করুন')}</p><p className="text-sm text-ink-700">Your serial stays the same after confirmation. A capacity slot does not give queue priority.</p>
                      <div className="bg-medical-50 rounded-[16px] p-5 space-y-3.5">
                        <div className="flex justify-between items-center"><span className="text-[12px] text-[#595959]">Doctor</span><span className="font-semibold text-[#171717] text-[13px]">{doctor.name}</span></div>
                        <div className="flex justify-between items-center"><span className="text-[12px] text-[#595959]">Hospital</span><span className="font-semibold text-[#171717] text-[13px]">{(selectedChamber as any).hospitalName}</span></div>
                        <div className="flex justify-between items-center"><span className="text-[12px] text-[#595959]">Date</span><span className="font-semibold text-[#171717] text-[13px]">{displayDate(selectedDate)}</span></div>
                        <div className="flex justify-between items-center"><span className="text-[12px] text-[#595959]">Patient</span><span className="font-semibold text-[#171717] text-[13px]">{isAddingNew ? newPatientData.name || '—' : session?.name}</span></div>
                        {selectedTimeSlot && <div className="flex justify-between items-center"><span className="text-[12px] text-[#595959]">Time Slot</span><span className="font-semibold text-medical-500 text-[13px]">{selectedTimeSlot.time} · Slot {selectedTimeSlot.serial}</span></div>}
                        <div className="border-t border-medical-200 pt-3.5 flex justify-between items-center"><span className="text-[13px] font-semibold text-[#171717]">Fee payable at the chamber</span><span className="text-xl font-bold text-medical-500">৳ {(selectedChamber as any).feeNormal}</span></div>
                      </div>

                      <SerialFeeQuote chamberId={selectedChamber.id} visitType={visitType} onChange={setFeeQuote} />
                      {bookingError && (
                        <div className="p-4 bg-rose-50 rounded-[12px] border border-rose-100 text-rose-600 flex items-center gap-3 animate-shake">
                          <AlertCircle size={20} className="shrink-0" />
                          <p className="text-[11px] sm:text-sm font-bold">{getBookingErrorMessage(bookingError)}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Footer — exact Figma pill buttons */}
                <div className="shrink-0 flex gap-2 items-center border-t bg-white p-4">
                  <button
                    onClick={() => bookingStep === 1 ? setIsBookingModalOpen(false) : setBookingStep(s => s - 1)}
                    className="bg-white hover:bg-slate-50 border border-[#eee] flex items-center justify-center rounded-full shrink-0 w-[110px] h-12 text-[15px] text-[#202020] font-medium transition-colors active:scale-[0.98]"
                  >
                    {bookingStep===1?t('Cancel','বাতিল'):t('Back','পেছনে')}
                  </button>
                  <button
                    onClick={() => bookingStep === 4 ? handleConfirmBooking() : (canAdvanceFromStep(bookingStep) && setBookingStep(s => s === 3 && Number((selectedChamber as any)?.consultationDurationMinutes)>0 && !selectedTimeSlot ? 2 : s + 1))}
                    disabled={!canAdvanceFromStep(bookingStep) || (bookingStep === 4 && (isBooking || !!bookingError?.includes("already have an active booking")))}
                    className="bg-medical-500 hover:bg-medical-600 flex-1 min-w-0 flex items-center justify-center gap-2 rounded-full h-12 text-[15px] text-white font-medium transition-all active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {bookingStep === 4 && isBooking && <Loader2 size={16} className="animate-spin" />}
                    {bookingStep===4?(isBooking?t('Finalizing…','নিশ্চিত হচ্ছে…'):feeQuote?.method==='pending'?t('Continue to payment','পেমেন্টে যান'):t('Confirm','নিশ্চিত করুন')):t('Continue','পরবর্তী')}
                    {bookingStep < 4 && <ChevronRight size={16} className="transition-transform group-hover:translate-x-0.5" />}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
