import {PolicyPage,POLICY_PATHS} from './views/marketing/PolicyPage';
import {SupportLinks} from './components/SupportLinks';
import { SeoMetadata } from './components/SeoMetadata';
import { AccountRecovery } from './views/patient/AccountRecovery';
import { adminPortals, normalizePath, routeRedirect, roleHome, isDoctorProfilePath as matchesDoctorProfile } from './utils/routes';
import React, { useState, useEffect, Suspense, lazy } from 'react';
import { Layout } from './components/Layout';
import { LoginModal } from './components/auth/LoginModal';
import { ProtectedRoute } from './components/auth/ProtectedRoute';

// --- Lazy Loaded Views ---
// Patient Views
const Home = lazy(() => import('./views/patient/Home').then(m => ({ default: m.Home })));
const DoctorProfile = lazy(() => import('./views/patient/DoctorProfile').then(m => ({ default: m.DoctorProfile })));
const LiveSerial = lazy(() => import('./views/patient/LiveSerial').then(m => ({ default: m.LiveSerial })));
const Appointments = lazy(() => import('./views/patient/Appointments').then(m => ({ default: m.Appointments })));
const Rewards = lazy(() => import('./views/patient/Rewards').then(m => ({ default: m.Rewards })));
const More = lazy(() => import('./views/patient/More').then(m => ({ default: m.More })));
const Prescriptions = lazy(() => import('./views/patient/Prescriptions').then(m => ({ default: m.Prescriptions })));
const Consultations = lazy(() => import('./views/patient/Consultations').then(m => ({ default: m.Consultations })));
const MedicineTracker = lazy(() => import('./views/patient/MedicineTracker').then(m => ({ default: m.MedicineTracker })));
const DoctorSearch = lazy(() => import('./views/patient/DoctorSearchView').then(m => ({ default: m.DoctorSearchView })));

// Doctor Views
const DoctorLanding = lazy(() => import('./views/doctor/DoctorLanding').then(m => ({ default: m.DoctorLanding })));
const DoctorDashboard = lazy(() => import('./views/doctor/Dashboard').then(m => ({ default: m.DoctorDashboard })));
const DoctorAnalytics = lazy(() => import('./views/doctor/Analytics').then(m => ({ default: m.DoctorAnalytics })));
const DoctorAppointments = lazy(() => import('./views/doctor/DoctorAppointments').then(m => ({ default: m.DoctorAppointments })));
const PrescriptionEditor = lazy(() => import('./views/doctor/PrescriptionEditor').then(m => ({ default: m.PrescriptionEditor })));
const SerialManager = lazy(() => import('./views/doctor/SerialManager').then(m => ({ default: m.SerialManager })));
const PatientManualRegistry = lazy(() => import('./views/doctor/PatientManualRegistry').then(m => ({ default: m.PatientManualRegistry })));
const DoctorPracticeSettings = lazy(() => import('./views/doctor/DoctorPracticeSettings').then(m => ({ default: m.DoctorPracticeSettings })));
const DoctorMore = lazy(() => import('./views/doctor/DoctorMore').then(m => ({ default: m.DoctorMore })));
const DoctorProfileEditor = lazy(() => import('./views/doctor/DoctorProfileEditor').then(m => ({ default: m.DoctorProfileEditor })));
const PaymentSubscription = lazy(() => import('./views/doctor/PaymentSubscription').then(m => ({ default: m.PaymentSubscription })));

// Assistant Views
const AssistantDashboard = lazy(() => import('./views/assistant/AssistantDashboard').then(m => ({ default: m.AssistantDashboard })));
import { AdminLayout, AdminNavItem } from './components/layout/AdminLayout';
import { LayoutDashboard as AssistantOverviewIcon, Users as AssistantAppointmentsIcon, Clock as AssistantQueueIcon } from 'lucide-react';

// Marketing Views (public nav pages)
const AboutUsPage = lazy(() => import('./views/marketing/AboutUsPage').then(m => ({ default: m.AboutUsPage })));
const ContactUsPage = lazy(() => import('./views/marketing/ContactUsPage').then(m => ({ default: m.ContactUsPage })));
const BlogsPage = lazy(() => import('./views/marketing/BlogsPage').then(m => ({ default: m.BlogsPage })));
const HospitalsPage = lazy(() => import('./views/marketing/HospitalsPage').then(m => ({ default: m.HospitalsPage })));
const HospitalRegistration = lazy(() => import('./views/marketing/HospitalRegistration').then(m => ({ default: m.HospitalRegistration })));
const LabDiagnosticsPage = lazy(() => import('./views/marketing/LabDiagnosticsPage').then(m => ({ default: m.LabDiagnosticsPage })));

// Admin Views
const AdminLogin = lazy(() => import('./views/admin/AdminLogin').then(m => ({ default: m.AdminLogin })));
const SuperAdminDashboard = lazy(() => import('./views/admin/SuperAdminDashboard').then(m => ({ default: m.SuperAdminDashboard })));
const HospitalAdminDashboard = lazy(() => import('./views/hospital-admin/HospitalAdminDashboard').then(m => ({ default: m.HospitalAdminDashboard })));
const BranchManagerDashboard = lazy(() => import('./views/branch-manager/BranchManagerDashboard').then(m => ({ default: m.BranchManagerDashboard })));
import { UserRole, Doctor, Patient } from './types';

import { PatientStorage, DoctorStorage } from './storage';
import { leavingPrescriptionPage } from './utils/prescriptionMedicine';

import { useAuth } from './AuthContext';
import { useToast } from './components/ToastProvider';

const App: React.FC = () => {
  const { profile, userRole: authRole, loading: authLoading, logout: authLogout, login: authLogin } = useAuth();
  // Initialize from the actual browser URL so direct navigation (e.g. /admin-login) works
  const getInitialPath = () => {
    const path = normalizePath(window.location.pathname);
    // Capacitor/index.html fallback
    return (!path || path === '/index.html') ? '/' : path;
  };
  const [currentPath, setCurrentPath] = useState(getInitialPath);
  const userRole = authRole;
  const [sessionUser, setSessionUser] = useState<any>(null);
  const [selectedDoctor, setSelectedDoctor] = useState<Doctor | null>(null);
  const [activeAppointmentId, setActiveAppointmentId] = useState<string | null>(()=>new URLSearchParams(window.location.search).get('appointment'));
  const [selectedSearchCategory, setSelectedSearchCategory] = useState<string>('All');
  const [focusSearchTrigger, setFocusSearchTrigger] = useState<number>(0);
  const [browsePublicSite, setBrowsePublicSite] = useState(false);
  const { showToast } = useToast();

  // [P7] Listen for session expiration events from storage
  useEffect(() => {
    const handleSessionExpired = () => {
      showToast('Your session has expired. Please log in again.', 'warning', 6000);
      authLogout();
      window.history.replaceState({}, '', '/');
      setCurrentPath('/');
    };
    window.addEventListener('session-expired', handleSessionExpired);
    return () => window.removeEventListener('session-expired', handleSessionExpired);
  }, [showToast, authLogout]);

  // Handle browser back/forward buttons
  useEffect(() => {
    const handlePopState = () => {
      setIsLoginModalOpen(false);
      setSelectedDoctor(null);
      setActiveAppointmentId(new URLSearchParams(window.location.search).get('appointment'));
      const path = normalizePath(window.location.pathname);
      const nextPath = !path || path === '/index.html' ? '/' : path;
      // Leaving the prescription page unsaved drops the bound patient (finding 5).
      setCurrentPath(prev => { if (leavingPrescriptionPage(prev, nextPath)) setActiveRxPatient(null); return nextPath; });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Auth & Modal State
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(() => getInitialPath()==='/login');
  const [loginModalMode, setLoginModalMode] = useState<'login' | 'signup'>('login');
  const [pendingAction, setPendingAction] = useState<'NONE' | 'BOOKING'>('NONE');
  const [loginError, setLoginError] = useState<string | null>(null);

  // Shared state for passing patient data to prescription
  const [activeRxPatient, setActiveRxPatient] = useState<{ id: string; name: string; age?: number; gender: string; phone: string; appointmentId: string; hospitalId: string } | null>(null);

  // Initialize AuthContext sync
  useEffect(() => {

    if (!authLoading) {
      setSessionUser(profile);

      // Auto-navigation on first load if already logged in
      // [M7] Use currentPath state instead of window.location.pathname for Capacitor safety
      if (profile && (currentPath === '/' || currentPath === '/index.html')) {
        if (authRole === UserRole.DOCTOR) {
          setCurrentPath('/doctor/dashboard');
        } else if (authRole === UserRole.PATIENT) {
          setCurrentPath('/patient/home');
        } else if (authRole === UserRole.ASSISTANT) {
          setCurrentPath('/assistant/dashboard');
        }
      }
    }
  }, [profile, authRole, authLoading]);

  const navigate = (path: string, appointmentId?: string, category: string = 'All') => {
    if (leavingPrescriptionPage(currentPath, path)) setActiveRxPatient(null);
    if ((path === '/' || path === '/patient/home') && (currentPath === '/' || currentPath === '/patient/home')) {
      setFocusSearchTrigger(Date.now());
    }

    if (appointmentId) {
      setActiveAppointmentId(appointmentId);
    } else if (path !== '/live-serial') {
      setActiveAppointmentId(null);
    }

    if (path === '/patient/doctors') {
      setSelectedSearchCategory(category);
    }

    setCurrentPath(path);
    // Sync browser URL bar so the address reflects the current view
    window.history.pushState({}, '', path+(path==='/live-serial' && appointmentId?'?appointment='+encodeURIComponent(appointmentId):''));
    window.scrollTo(0, 0);
  };


  const handleSelectDoctor = (doctor: Doctor) => {
    setSelectedDoctor(doctor);
    navigate(`/doctor/${doctor.id}`);
  };

  const handleLoginSuccess = (role: UserRole = UserRole.PATIENT) => {
    setIsLoginModalOpen(false);
    const returnTo=new URLSearchParams(window.location.search).get('returnTo') || sessionStorage.getItem('dococlock-return-to');
    sessionStorage.removeItem('dococlock-return-to');
    if(role===UserRole.PATIENT && returnTo && /^\/(?:live-serial(?:\?|$)|doctor\/[0-9a-f-]{36}(?:\?|$)|patient\/(?:appointments|prescriptions)(?:\?|$))/.test(returnTo) && !returnTo.includes('://')){const target=new URL(returnTo,window.location.origin);navigate(target.pathname,target.searchParams.get('appointment')||undefined);window.history.replaceState({},'',target.pathname+target.search);}
    else navigate(roleHome(role));
    setPendingAction('NONE');
  };

  const handleBookSuccess = () => {
    navigate('/live-serial');
  };

  const handleDoctorLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget as HTMLFormElement);
    const bmdc = formData.get('bmdc') as string;
    const password = formData.get('password') as string;

    setLoginError(null);
    const result = await authLogin(bmdc, password, UserRole.DOCTOR);

    if (result.success) {
      navigate('/doctor/dashboard');
    } else {
      setLoginError(result.error || 'Invalid BMDC Number or Password.');
    }
  };

  const handleLogout = async () => {
    await authLogout();
    navigate('/');
  };

  const openLoginModal = (role: UserRole = UserRole.PATIENT) => {
    if (role === UserRole.DOCTOR) {
      navigate('/doctor/login');
    } else {
      setLoginModalMode('login');
      setIsLoginModalOpen(true);
    }
  };

  const openRegisterModal = () => {
    setLoginModalMode('signup');
    setIsLoginModalOpen(true);
  };

  const handleSavePrescription = (newRx: any) => {
    setActiveRxPatient(null);
    navigate('/doctor/serial-manager');
  };

  useEffect(()=>{if(!authLoading && !authRole && currentPath==='/login') {setLoginModalMode('login');setIsLoginModalOpen(true);}},[currentPath,authLoading,authRole]);

  const redirect = !authLoading ? routeRedirect(currentPath, authRole) : null;
  useEffect(() => {
    if (!redirect) return;
    const returnTo=window.location.pathname+window.location.search;
    if(redirect==='/login')sessionStorage.setItem('dococlock-return-to',returnTo);
    window.history.replaceState({}, '', redirect+(redirect==='/login'?'?returnTo='+encodeURIComponent(returnTo):''));
    setCurrentPath(redirect);
    setSelectedDoctor(null);
    setIsLoginModalOpen(redirect === '/login');
    if(authRole) showToast('You have been returned to your own dashboard.', 'info');
  }, [redirect, authRole]);

  useEffect(() => {
    if (!authLoading && profile && currentPath === '/') {
      const home = roleHome(authRole);
      window.history.replaceState({}, '', home);
      setCurrentPath(home);
    }
  }, [profile, authRole, authLoading]);

  const publicPage=[...POLICY_PATHS,'/pilot-feedback','/','/index.html','/patient/home','/patient/doctors','/about-us','/for-doctors','/contact-us','/hospitals','/hospitals/register','/doctor/login','/login','/forgot-password'].includes(currentPath) || matchesDoctorProfile(currentPath);
  const renderView = () => {
    if ((authLoading && (!publicPage || ['/doctor/login','/admin-login','/login','/patient/home'].includes(currentPath))) || redirect) return <PageLoader />;
    if (currentPath === '/reset-password') return <AccountRecovery reset />;
    if (currentPath === '/forgot-password') return <AccountRecovery />;
    if(POLICY_PATHS.includes(currentPath))return <PolicyPage path={currentPath}/>;
    if(currentPath==='/pilot-feedback')return <ContactUsPage feedback/>;
    const handleRoleRedirect = (path: string, message: string) => { showToast(message, 'info'); navigate(path); };
    const isPatient = userRole === UserRole.PATIENT;
    const isDoctor = userRole === UserRole.DOCTOR;
    const isSuperAdmin = userRole === UserRole.SUPER_ADMIN;
    const isHospitalAdmin = userRole === UserRole.HOSPITAL_ADMIN;
    const isBranchManager = userRole === UserRole.BRANCH_MANAGER;
    const isAssistant = userRole === UserRole.ASSISTANT;

    // Allow all non-patient roles to browse the public site
    if (browsePublicSite && (isSuperAdmin || isHospitalAdmin || isBranchManager || isDoctor || isAssistant)) {
      return <Home onNavigate={navigate} onSelectDoctor={handleSelectDoctor} userRole={undefined} focusSearchTrigger={focusSearchTrigger} onLoginClick={() => openLoginModal(UserRole.PATIENT)} onRegisterClick={openRegisterModal} />;
    }

    if (isSuperAdmin) {
      return (
        <ProtectedRoute expectedRole={UserRole.SUPER_ADMIN} onRedirect={handleRoleRedirect}>
          <SuperAdminDashboard onNavigate={navigate} onBrowsePublicSite={() => setBrowsePublicSite(true)} />
        </ProtectedRoute>
      );
    }

    if (isHospitalAdmin) {
      return (
        <ProtectedRoute expectedRole={UserRole.HOSPITAL_ADMIN} onRedirect={handleRoleRedirect}>
          <HospitalAdminDashboard onNavigate={navigate} />
        </ProtectedRoute>
      );
    }

    if (isBranchManager) {
      return (
        <ProtectedRoute expectedRole={UserRole.BRANCH_MANAGER} onRedirect={handleRoleRedirect}>
          <BranchManagerDashboard onNavigate={navigate} />
        </ProtectedRoute>
      );
    }

    if (isDoctor) {
      return (
        <ProtectedRoute expectedRole={UserRole.DOCTOR} onRedirect={handleRoleRedirect}>
          {(() => {
            switch (currentPath) {
              case '/doctor/dashboard': return <DoctorDashboard onNavigate={navigate} />;
              case '/doctor/analytics': return <DoctorAnalytics onNavigate={navigate} />;
              case '/doctor/appointments': return <DoctorAppointments onNavigate={navigate} />;
              case '/doctor/serial-manager': return <SerialManager onNavigate={navigate} onStartPrescription={setActiveRxPatient} />;
              case '/doctor/manual-booking': return <PatientManualRegistry onNavigate={navigate} />;
              case '/doctor/practice-settings': return <DoctorPracticeSettings onNavigate={navigate} />;
              case '/doctor/payment': return <PaymentSubscription onNavigate={navigate} />;
              case '/doctor/profile': return <DoctorMore onNavigate={navigate} onLogout={handleLogout} />;
              case '/doctor/profile-editor': return <DoctorProfileEditor onBack={() => navigate('/doctor/profile')} />;
              case '/doctor/prescription': return (
                <PrescriptionEditor
                  initialPatient={activeRxPatient}
                  onClearInitial={() => setActiveRxPatient(null)}
                  onSave={handleSavePrescription}
                />
              );
              default: return <DoctorDashboard onNavigate={navigate} />;
            }
          })()}
        </ProtectedRoute>
      );
    }

    if (isAssistant) {
      const assistantNavItems: AdminNavItem[] = [
        { id: '/assistant/dashboard', label: 'Overview', icon: AssistantOverviewIcon },
        { id: '/assistant/appointments', label: 'Reservations', icon: AssistantAppointmentsIcon },
        { id: '/assistant/queue', label: 'Queue', icon: AssistantQueueIcon },
      ];
      return (
        <ProtectedRoute expectedRole={UserRole.ASSISTANT} onRedirect={handleRoleRedirect}>
          <AdminLayout
            title="Assistant Portal"
            subtitle={profile?.name}
            navItems={assistantNavItems}
            activeId={currentPath}
            onSelect={navigate}
            onLogout={handleLogout}
            recipientId={profile?.id}
            onNavigateNotification={navigate}
          >
            <AssistantDashboard currentPath={currentPath} onNavigate={navigate} />
          </AdminLayout>
        </ProtectedRoute>
      );
    }

    const isDoctorProfilePath = matchesDoctorProfile(currentPath);
    const doctorIdFromPath = isDoctorProfilePath ? currentPath.split('/doctor/')[1] : null;

    const portal = adminPortals.find(item => item.path === currentPath);
    if (portal) return <AdminLogin key={portal.path} portal={portal} onNavigate={navigate} />;

    switch (true) {
      case currentPath === '/login':
      case currentPath === '/':
      case currentPath === '/patient/home':
        return <Home onNavigate={navigate} onSelectDoctor={handleSelectDoctor} userRole={userRole} focusSearchTrigger={focusSearchTrigger} onLoginClick={() => openLoginModal(UserRole.PATIENT)} onRegisterClick={openRegisterModal} />;
      case currentPath === '/for-doctors': return <DoctorLanding onNavigate={navigate} />;
      case currentPath === '/hospitals': return <HospitalsPage />;
      case currentPath === '/hospitals/register': return <HospitalRegistration onNavigate={navigate} />;
      case currentPath === '/lab-diagnostics': return <LabDiagnosticsPage />;
      case currentPath === '/blogs': return <BlogsPage />;
      case currentPath === '/about-us': return <AboutUsPage />;
      case currentPath === '/contact-us': return <ContactUsPage />;
      case currentPath === '/patient/profile':
      case isDoctorProfilePath:
        return (selectedDoctor || doctorIdFromPath) ? (
          <DoctorProfile key={currentPath}
            doctor={selectedDoctor!}
            doctorId={doctorIdFromPath || undefined}
            onBack={() => navigate('/patient/home')}
            onBookSuccess={handleBookSuccess}
            userRole={userRole}
            onLoginRequest={() => { sessionStorage.setItem('dococlock-return-to',currentPath+'?book=1');setPendingAction('BOOKING'); setIsLoginModalOpen(true); }}
            onNavigate={navigate}
          />
        ) : <Home onNavigate={navigate} onSelectDoctor={handleSelectDoctor} userRole={userRole} focusSearchTrigger={focusSearchTrigger} onLoginClick={() => openLoginModal(UserRole.PATIENT)} onRegisterClick={openRegisterModal} />;
      case currentPath === '/patient/appointments': return isPatient ? <ProtectedRoute expectedRole={UserRole.PATIENT} onRedirect={handleRoleRedirect}><Appointments onNavigate={navigate} /></ProtectedRoute> : <Home onNavigate={navigate} onSelectDoctor={handleSelectDoctor} userRole={userRole} onLoginClick={() => openLoginModal(UserRole.PATIENT)} onRegisterClick={openRegisterModal} />;
      case currentPath === '/patient/rewards': return isPatient ? <ProtectedRoute expectedRole={UserRole.PATIENT} onRedirect={handleRoleRedirect}><Rewards /></ProtectedRoute> : <Home onNavigate={navigate} onSelectDoctor={handleSelectDoctor} userRole={userRole} onLoginClick={() => openLoginModal(UserRole.PATIENT)} onRegisterClick={openRegisterModal} />;
      case currentPath === '/patient/more': return isPatient ? <ProtectedRoute expectedRole={UserRole.PATIENT} onRedirect={handleRoleRedirect}><More onNavigate={navigate} onLogout={handleLogout} /></ProtectedRoute> : <Home onNavigate={navigate} onSelectDoctor={handleSelectDoctor} userRole={userRole} onLoginClick={() => openLoginModal(UserRole.PATIENT)} onRegisterClick={openRegisterModal} />;
      case currentPath === '/patient/prescriptions': return isPatient ? <ProtectedRoute expectedRole={UserRole.PATIENT} onRedirect={handleRoleRedirect}><Prescriptions onNavigate={navigate} /></ProtectedRoute> : <Home onNavigate={navigate} onSelectDoctor={handleSelectDoctor} userRole={userRole} onLoginClick={() => openLoginModal(UserRole.PATIENT)} onRegisterClick={openRegisterModal} />;
      case currentPath === '/patient/consultations': return isPatient ? <ProtectedRoute expectedRole={UserRole.PATIENT} onRedirect={handleRoleRedirect}><Consultations onNavigate={navigate} /></ProtectedRoute> : <Home onNavigate={navigate} onSelectDoctor={handleSelectDoctor} userRole={userRole} onLoginClick={() => openLoginModal(UserRole.PATIENT)} onRegisterClick={openRegisterModal} />;
      case currentPath === '/patient/medicine-tracker': return isPatient ? <ProtectedRoute expectedRole={UserRole.PATIENT} onRedirect={handleRoleRedirect}><MedicineTracker /></ProtectedRoute> : <Home onNavigate={navigate} onSelectDoctor={handleSelectDoctor} userRole={userRole} onLoginClick={() => openLoginModal(UserRole.PATIENT)} onRegisterClick={openRegisterModal} />;
      case currentPath === '/live-serial': return isPatient ? <ProtectedRoute expectedRole={UserRole.PATIENT} onRedirect={handleRoleRedirect}><LiveSerial appointmentId={activeAppointmentId} /></ProtectedRoute> : <Home onNavigate={navigate} onSelectDoctor={handleSelectDoctor} userRole={userRole} onLoginClick={() => openLoginModal(UserRole.PATIENT)} onRegisterClick={openRegisterModal} />;
      case currentPath === '/patient/doctors': return <DoctorSearch onNavigate={navigate} onSelectDoctor={handleSelectDoctor} initialCategory={selectedSearchCategory} />;

      case currentPath === '/admin-login': return <AdminLogin onNavigate={navigate} />;
      case currentPath === '/doctor/login': return (
        <div className="max-w-[1200px] mx-auto my-6 md:my-10 px-4 animate-in fade-in zoom-in-95 duration-300">
          <div className="bg-white rounded-[32px] shadow-2xl overflow-hidden flex flex-col lg:flex-row">
            {/* LEFT — login form, exact Figma "Login" node */}
            <div className="flex-1 flex flex-col items-center justify-center gap-10 px-8 py-14 md:px-16 md:py-20">
              <div className="w-full max-w-[400px] flex flex-col gap-10">
                <p className="font-sans font-medium text-2xl text-black text-center">Welcome Back</p>

                {loginError && (
                  <div className="p-3.5 bg-red-50 border border-red-100 text-red-600 text-[13px] font-medium rounded-xl flex items-start gap-3">
                    <div className="w-4 h-4 rounded-full bg-red-100 flex items-center justify-center shrink-0 mt-0.5 font-bold text-[9px]">!</div>
                    <span className="leading-tight">{loginError}</span>
                  </div>
                )}

                <form onSubmit={handleDoctorLogin} className="flex flex-col gap-8">
                  <div className="flex flex-col gap-4">
                    <div className="flex flex-col gap-3">
                      <label className="text-[16px] text-[#262837]">BMDC Number</label>
                      <input
                        name="bmdc"
                        required
                        placeholder="BMDC-XXXXX"
                        className="w-full p-4 rounded-2xl border border-[#f2f2f2] outline-none text-[16px] text-ink-800 focus:border-medical-500 transition-colors placeholder:text-ink-400"
                      />
                    </div>
                    <div className="flex flex-col gap-3">
                      <label className="text-[16px] text-[#262837]">Password</label>
                      <input
                        name="password"
                        type="password"
                        required
                        placeholder="Type Your Password"
                        className="w-full p-4 rounded-2xl border border-[#f2f2f2] outline-none text-[16px] text-ink-800 focus:border-medical-500 transition-colors placeholder:text-ink-400"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="btn-sheen w-full bg-medical-500 hover:bg-medical-600 text-white h-14 rounded-full font-display font-medium text-[16px] transition-colors"
                  >
                    Login Now
                  </button>
                </form>

                <button className="underline text-primary-700" onClick={() => navigate('/forgot-password')}>Forgot password?</button>
                <p className="text-center text-[14px] text-ink-500">
                  New to Dococlock?{' '}
                  <button onClick={() => navigate('/for-doctors')} className="font-bold text-medical-500 underline underline-offset-2">
                    Apply for a doctor account
                  </button>
                </p>
              </div>
            </div>

            {/* RIGHT — exact Figma brand-blue hero panel */}
            <div className="hidden lg:flex flex-1 relative bg-medical-500 overflow-hidden p-16 flex-col justify-between">
              <img src="/assets/figma/hero-vector-25.svg" alt="" className="absolute left-0 top-0 w-[482px] h-[503px] pointer-events-none opacity-80" />
              <img src="/assets/figma/hero-vector-26.svg" alt="" className="absolute left-[-30px] top-[220px] w-[500px] h-[520px] pointer-events-none opacity-80" />
              <div className="absolute right-0 top-0 h-full w-[55%] overflow-hidden">
                <img src="/assets/figma/auth-hero-photo.png" alt="" className="w-full h-full object-cover object-top -scale-x-100 opacity-90" />
              </div>
              <div className="relative z-10 flex flex-col gap-8 max-w-[380px]">
                <span className="bg-white px-3 py-2 rounded-full text-[#282828] text-[14px] w-fit">Welcome to Dococlock</span>
                <h2 className="font-sans font-medium text-white text-[44px] leading-[1.1] tracking-[0.5px]">
                  Your Time.Your<br />Health.<br />Fully Controlled.
                </h2>
              </div>
              <p className="relative z-10 text-[#d7d2d2] text-[16px] max-w-[340px]">
                Manage your live queue, prescriptions, and patients from one verified doctor account.
              </p>
            </div>
          </div>
        </div>
      );
      default: return <Home onNavigate={navigate} onSelectDoctor={handleSelectDoctor} userRole={userRole} focusSearchTrigger={focusSearchTrigger} onLoginClick={() => openLoginModal(UserRole.PATIENT)} onRegisterClick={openRegisterModal} />;
    }
  };

  const PageLoader = () => (
    <div role="status" aria-label="Loading page" className="mx-auto w-full max-w-6xl min-h-[60vh] p-6 space-y-6">
      <p className="text-ink-700">Loading page…</p><div aria-hidden="true" className="h-8 w-2/3 rounded-lg bg-slate-200"/><div aria-hidden="true" className="grid sm:grid-cols-2 gap-6"><div className="h-56 rounded-2xl bg-slate-100"/><div className="h-56 rounded-2xl bg-slate-100"/></div>
    </div>
  );

  const handleReturnToDashboard = () => {
    setBrowsePublicSite(false);
    if (userRole === UserRole.DOCTOR) navigate('/doctor/dashboard');
    else if (userRole === UserRole.SUPER_ADMIN || userRole === UserRole.HOSPITAL_ADMIN) navigate('/');
    else if (userRole === UserRole.BRANCH_MANAGER) navigate('/');
  };

  if(authLoading && (!publicPage || matchesDoctorProfile(currentPath) || currentPath==='/patient/home')) return <PageLoader/>;
  return (
    <Layout
      userRole={userRole}
      onLogout={handleLogout}
      onNavigate={navigate}
      onLoginClick={openLoginModal}
      onRegisterClick={openRegisterModal}
      hideMobileBottomNav={currentPath === '/patient/profile'}
      currentPath={currentPath}
      browseMode={browsePublicSite}
      onBrowsePublicSite={() => setBrowsePublicSite(true)}
      onReturnToDashboard={handleReturnToDashboard}
    >
      <SeoMetadata path={currentPath} />
      <Suspense fallback={<PageLoader />}>
        {renderView()}
      </Suspense>
      <SupportLinks/>
      {isLoginModalOpen && (
        <LoginModal
          initialMode={loginModalMode}
          onClose={() => { setIsLoginModalOpen(false); setPendingAction('NONE'); }}
          onLoginSuccess={handleLoginSuccess}
          onDoctorLoginClick={() => { setIsLoginModalOpen(false); navigate('/doctor/login'); }}
        />
      )}
    </Layout>
  );
};

export default App;
