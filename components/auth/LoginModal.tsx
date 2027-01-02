import {useDialogFocus} from '../../hooks/useDialogFocus';
import React, { useState } from 'react';
import { GlassCard } from '../ui/GlassCard';
import { Button } from '../ui/Button';
import { X, Phone, KeyRound, ArrowRight, User, Hash, ShieldCheck, Mail, Check, Loader2 } from 'lucide-react';
import { UserRole, Gender } from '../../types';
import { useAuth } from '../../AuthContext';
import { useEmailOTP } from '../../hooks/useEmailOTP';
import { useGoogleAuth } from '../../hooks/useGoogleAuth';
import { PatientStorage } from '../../storage';
import { validatePatientRegistration } from '../../utils/registration';

interface LoginModalProps {
  onClose: () => void;
  onLoginSuccess: (role: UserRole, email?: string) => void;
  onDoctorLoginClick: () => void;
  initialMode?: 'login' | 'signup';
}

export const LoginModal: React.FC<LoginModalProps> = ({ onClose, onLoginSuccess, onDoctorLoginClick, initialMode = 'login' }) => {
  const dialogRef=useDialogFocus(true,onClose);
  const { login, signup, refreshProfile } = useAuth();
  const { signInWithGoogle, findOrCreateGooglePatient, isConfigured: googleConfigured } = useGoogleAuth();
  const [mode, setMode] = useState<'login' | 'signup' | 'assistant-login'>(initialMode);
  const [step, setStep] = useState<'email' | 'password'>('email');

  // Login State
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPhone, setLoginPhone] = useState('');
  const [password, setPassword] = useState('');

  // Signup State
  const [signupStep, setSignupStep] = useState<'EMAIL' | 'OTP' | 'DETAILS'>('EMAIL');
  const [signupEmail, setSignupEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [signupData, setSignupData] = useState({
    name: '',
    age: '',
    gender: 'Male' as Gender,
    phone: '',
    password: '',
    email: ''
  });

  const { otpState, sendOTP, verifyOTP, resetOTP, isVerified } = useEmailOTP();

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginEmail.includes('@')) return;
    setStep('password');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || (mode==='assistant-login' && !loginPhone.trim())) {setError('Enter your phone number and password.');return;}

    setIsLoading(true);
    setError(null);

    const isAssistant = mode === 'assistant-login';
    const identifier = isAssistant ? loginPhone : loginEmail;
    const role = isAssistant ? UserRole.ASSISTANT : UserRole.PATIENT;

    const result = await login(identifier, password, role);

    if (result.success) {
      onLoginSuccess(role, identifier);
    } else {
      setError(result.error || "Login failed.");
    }
    setIsLoading(false);
  };

  // ── EMAIL OTP FLOW ──────────────────────────────────────────
  const handleSendOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signupEmail || !signupEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    setError(null);
    setIsLoading(true);

    const sent = await sendOTP(signupEmail);
    if (sent) {
      setSignupStep('OTP');
      setSignupData(prev => ({ ...prev, email: signupEmail }));
    } else {
      setError(otpState.error || 'Failed to send verification code.');
    }
    setIsLoading(false);
  };

  const handleVerifyOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    const verified = await verifyOTP(otpCode);
    if (verified) {
      setSignupStep('DETAILS');
    } else {
      setError(otpState.error || 'Invalid or expired code.');
    }
    setIsLoading(false);
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    const { name, password: signupPassword } = signupData;

    if (!name || !signupPassword) {
      setError("Please fill in your name and password.");
      return;
    }
    const invalid = validatePatientRegistration({ name, email: signupEmail, phone: signupData.phone || '', age: signupData.age || '' });
    if (invalid) { setError(invalid); return; }
    if (signupPassword.length < 12) { setError('Use a password with at least 12 characters.'); return; }

    if (!isVerified) {
      setError("Please verify your email first.");
      return;
    }

    setError(null);
    setIsLoading(true);

    const result = await signup({ ...signupData, email: signupEmail }, UserRole.PATIENT);

    if (result.success) {
      if (result.error === 'PENDING_APPROVAL') {
        setSuccessMessage('Registration successful! Your account is pending admin approval.');
      } else {
        onLoginSuccess(UserRole.PATIENT, signupEmail);
      }
    } else {
      setError(result.error || "Signup failed.");
    }
    setIsLoading(false);
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setIsLoading(true);
    try {
      const googleUser = await signInWithGoogle();
      const { profile } = await findOrCreateGooglePatient(googleUser);

      // Role/profile come from the server (ensure_my_profile), never set locally.
      await refreshProfile();
      onLoginSuccess(UserRole.PATIENT, profile.email);
    } catch (err: any) {
      setError(err.message || 'Google sign-in failed. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  // Reset everything when switching modes
  const switchMode = (newMode: 'login' | 'signup' | 'assistant-login') => {
    setMode(newMode);
    setStep('email');
    setError(null);
    setSuccessMessage(null);
    setSignupStep('EMAIL');
    setOtpCode('');
    setSignupEmail('');
    resetOTP();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 md:p-6 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-300">
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Sign in or register" className="w-full max-w-[400px] max-h-[calc(100vh-2rem)] bg-white rounded-ds-xl shadow-2xl relative flex flex-col animate-in zoom-in-95 duration-300">

        {/* Close Button */}
        <button
          aria-label="Close sign-in"
          onClick={onClose}
          className="absolute top-5 right-5 text-slate-400 hover:text-slate-600 z-50 p-2 bg-white/80 backdrop-blur-md rounded-xl shadow-sm border border-slate-100 transition-all hover:scale-110 active:scale-95"
        >
          <X size={20} />
        </button>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          {/* Login / Register Tabs */}
          {mode !== 'assistant-login' && !successMessage && (
            <div className="flex items-end gap-8 px-8 pt-8 border-b-2 border-ink-100">
              {(['login', 'signup'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => switchMode(tab)}
                  className={`pb-3 text-[15px] font-display font-semibold border-b-2 -mb-0.5 transition-colors ${
                    mode === tab
                      ? 'text-ink-800 border-medical-500'
                      : 'text-ink-400 border-transparent hover:text-ink-600'
                  }`}
                >
                  {tab === 'login' ? 'Login' : 'Register'}
                </button>
              ))}
            </div>
          )}
          {/* Header */}
          <div className="px-8 pt-8 pb-6 text-center">
            <div className="w-12 h-12 bg-medical-50 rounded-2xl flex items-center justify-center text-medical-600 mx-auto mb-4 border border-medical-100/50">
              <ShieldCheck size={24} />
            </div>
            <h2 className="font-display text-xl md:text-2xl font-bold text-ink-800 tracking-tight leading-tight mb-1">
              {mode === 'login' ? (step === 'email' ? 'Welcome Back' : 'Enter Password') : 
               mode === 'assistant-login' ? 'Assistant Portal' : (
                signupStep === 'EMAIL' ? 'Verify Your Email' :
                signupStep === 'OTP' ? 'Enter OTP Code' :
                'Create Account'
              )}
            </h2>
            <p className="text-[13px] text-slate-500 font-medium leading-relaxed max-w-[280px] mx-auto">
              {mode === 'login' ? (step === 'email' ? 'Login with your email to book appointments.' : `Signing in as ${loginEmail}`) : 
               mode === 'assistant-login' ? 'Login with your phone number' : (
                signupStep === 'EMAIL' ? 'We\'ll send a verification code to verify your email.' :
                signupStep === 'OTP' ? `Code sent to ${signupEmail}` :
                'Fill in your details to get started.'
              )}
            </p>
          </div>

          <div className="px-8 pb-10">
            {error && (
              <div className="mb-6 p-3.5 bg-red-50 border border-red-100 text-red-600 text-[12px] font-bold rounded-xl animate-in shake duration-500 flex items-start gap-3 shadow-sm shadow-red-50">
                <div className="w-4 h-4 rounded-full bg-red-100 flex items-center justify-center shrink-0 mt-0.5 font-black text-[9px]">!</div>
                <span className="leading-tight">{error}</span>
              </div>
            )}

            {successMessage && (
              <div className="mb-6 p-4 bg-emerald-50 border border-emerald-100 text-emerald-700 text-[13px] font-bold rounded-xl animate-in fade-in duration-500 flex items-start gap-3">
                <Check size={18} className="shrink-0 mt-0.5 text-emerald-500" />
                <div>
                  <p className="leading-tight">{successMessage}</p>
                  <button
                    onClick={() => { switchMode('login'); setSuccessMessage(null); }}
                    className="mt-3 text-emerald-600 underline font-black text-xs"
                  >
                    Go to Login →
                  </button>
                </div>
              </div>
            )}

            {!successMessage && mode === 'login' ? (
              step === 'email' ? (
                <form onSubmit={handleNextStep} className="space-y-5">
                  {/* Google Sign-In */}
                  {googleConfigured && (
                    <>
                      <button
                        type="button"
                        onClick={handleGoogleSignIn}
                        disabled={isLoading}
                        className="w-full h-12 flex items-center justify-center gap-3 border border-slate-200 bg-white hover:bg-slate-50 rounded-xl font-bold text-[14px] text-slate-700 transition-all active:scale-[0.98] disabled:opacity-60 shadow-sm"
                      >
                        {isLoading ? <Loader2 size={18} className="animate-spin text-slate-400" /> : (
                          <svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.08 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.18 1.48-4.97 2.35-8.16 2.35-6.26 0-11.57-3.59-13.46-8.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/><path fill="none" d="M0 0h48v48H0z"/></svg>
                        )}
                        Continue with Google
                      </button>
                      <div className="flex items-center gap-3">
                        <div className="flex-1 h-px bg-slate-100" />
                        <span className="text-[11px] font-black text-slate-300 uppercase tracking-widest">or</span>
                        <div className="flex-1 h-px bg-slate-100" />
                      </div>
                    </>
                  )}
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-1">Email Address</label>
                    <div className="relative group">
                      <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-medical-600 transition-colors" size={16} />
                      <input
                        type="email"
                        placeholder="your@email.com"
                        className="w-full pl-11 pr-4 py-4 bg-white border border-[#f2f2f2] rounded-2xl focus:border-medical-500 outline-none font-medium text-base transition-colors placeholder:text-ink-400"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        autoFocus
                      />
                    </div>
                  </div>
                  <Button
                    type="submit"
                    fullWidth
                    disabled={isLoading || !loginEmail.includes('@')}
                    className="h-12 text-[15px] font-black rounded-xl shadow-lg shadow-medical-500/10 bg-gradient-to-b from-medical-500 to-medical-700 active:scale-[0.98] transition-all"
                  >
                    {isLoading ? 'Checking...' : 'Continue'}
                  </Button>
                  <div className="text-center">
                    <button type="button" onClick={() => switchMode('signup')} className="text-[13px] font-bold text-slate-400 hover:text-medical-600 transition-colors">
                      Don't have an account? <span className="text-medical-600">Sign Up</span>
                    </button>
                  </div>
                  <div className="text-center">
                    <button type="button" onClick={() => switchMode('assistant-login')} className="text-[12px] font-bold text-slate-400 hover:text-medical-600 transition-colors">
                      Clinic Assistant? <span className="text-medical-600">Login here</span>
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleLogin} className="space-y-5 animate-in slide-in-from-right duration-300">
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-1">Password</label>
                    <div className="relative group">
                      <KeyRound className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-medical-600 transition-colors" size={16} />
                      <input
                        type="password"
                        placeholder="••••••••"
                        className="w-full pl-11 pr-4 py-4 bg-white border border-[#f2f2f2] rounded-2xl focus:border-medical-500 outline-none font-medium text-base transition-colors placeholder:text-ink-400"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoFocus
                      />
                    </div>
                    <a href="/forgot-password" className="block mt-3 underline text-primary-700">Forgot password?</a>
                    <p className="text-[11px] text-slate-400 mt-3 font-bold flex items-center gap-1">
                      Email: <span className="text-medical-600 font-black tracking-tight">{loginEmail}</span> • <button type="button" onClick={() => setStep('email')} className="text-medical-600 hover:underline">Change</button>
                    </p>
                  </div>
                  <Button
                    type="submit"
                    fullWidth
                    disabled={isLoading || !password}
                    className="h-12 text-[15px] font-black rounded-xl shadow-lg shadow-medical-500/10 bg-gradient-to-b from-medical-500 to-medical-700 active:scale-[0.98] transition-all"
                  >
                    {isLoading ? 'Verifying...' : 'Login Now'}
                  </Button>
                </form>
              )
            ) : !successMessage && mode === 'signup' && (
              <>
                {/* ── STEP 1: Email Input ── */}
                {signupStep === 'EMAIL' && (
                  <form onSubmit={handleSendOTP} className="space-y-5 animate-in slide-in-from-right duration-300">
                    {/* Google Sign-Up */}
                    {googleConfigured && (
                      <>
                        <button
                          type="button"
                          onClick={handleGoogleSignIn}
                          disabled={isLoading}
                          className="w-full h-12 flex items-center justify-center gap-3 border border-slate-200 bg-white hover:bg-slate-50 rounded-xl font-bold text-[14px] text-slate-700 transition-all active:scale-[0.98] disabled:opacity-60 shadow-sm"
                        >
                          {isLoading ? <Loader2 size={18} className="animate-spin text-slate-400" /> : (
                            <svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.08 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.18 1.48-4.97 2.35-8.16 2.35-6.26 0-11.57-3.59-13.46-8.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/><path fill="none" d="M0 0h48v48H0z"/></svg>
                          )}
                          Sign up with Google
                        </button>
                        <div className="flex items-center gap-3">
                          <div className="flex-1 h-px bg-slate-100" />
                          <span className="text-[11px] font-black text-slate-300 uppercase tracking-widest">or use email</span>
                          <div className="flex-1 h-px bg-slate-100" />
                        </div>
                      </>
                    )}
                    <div>
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-1">Email Address</label>
                      <div className="relative group">
                        <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-medical-600 transition-colors" size={16} />
                        <input
                          required
                          type="email"
                          placeholder="your@email.com"
                          className="w-full pl-11 pr-4 py-4 bg-white border border-[#f2f2f2] rounded-2xl focus:border-medical-500 outline-none font-medium text-base transition-colors placeholder:text-ink-400"
                          value={signupEmail}
                          onChange={e => setSignupEmail(e.target.value)}
                          autoFocus
                        />
                      </div>
                    </div>
                    <Button
                      type="submit"
                      fullWidth
                      disabled={isLoading || !signupEmail.includes('@')}
                      className="h-12 text-[15px] font-black rounded-xl shadow-lg shadow-medical-500/10 bg-gradient-to-b from-medical-500 to-medical-700 active:scale-[0.98] transition-all"
                    >
                      {isLoading ? (
                        <span className="flex items-center justify-center gap-2"><Loader2 size={18} className="animate-spin" /> Sending Code...</span>
                      ) : 'Send Verification Code'}
                    </Button>
                    <div className="text-center">
                      <button type="button" onClick={() => switchMode('login')} className="text-[13px] font-bold text-slate-400 hover:text-medical-600 transition-colors">
                        Already have an account? <span className="text-medical-600">Login</span>
                      </button>
                    </div>
                  </form>
                )}

                {/* ── STEP 2: OTP Verification ── */}
                {signupStep === 'OTP' && (
                  <form onSubmit={handleVerifyOTP} className="space-y-5 animate-in slide-in-from-right duration-300">
                    <div>
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-1">Verification Code</label>
                      <input
                        required
                        type="text"
                        maxLength={10}
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        aria-label="Email verification code"
                        placeholder="Enter code"
                        className="w-full text-center text-3xl font-stat font-bold tracking-[16px] py-4 bg-slate-50 border border-slate-200 rounded-ds-sm focus:ring-4 focus:ring-medical-500/5 focus:border-medical-500 outline-none transition-all placeholder:text-slate-200 placeholder:tracking-[16px]"
                        value={otpCode}
                        onChange={e => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 10))}
                        autoFocus
                      />
                      <div className="flex items-center justify-between mt-3">
                        <p className="text-[11px] text-slate-400 font-bold">
                          Sent to <span className="text-medical-600">{signupEmail}</span>
                        </p>
                        <button
                          type="button"
                          onClick={() => { sendOTP(signupEmail); setError(null); }}
                          className="text-[11px] font-bold text-medical-600 hover:underline"
                        >
                          Resend Code
                        </button>
                      </div>
                    </div>
                    <Button
                      type="submit"
                      fullWidth
                      disabled={isLoading || !/^\d{6,10}$/.test(otpCode)}
                      className="h-12 text-[15px] font-black rounded-xl shadow-lg shadow-medical-500/10 bg-gradient-to-b from-medical-500 to-medical-700 active:scale-[0.98] transition-all"
                    >
                      {isLoading ? (
                        <span className="flex items-center justify-center gap-2"><Loader2 size={18} className="animate-spin" /> Verifying...</span>
                      ) : 'Verify Code'}
                    </Button>
                  </form>
                )}

                {/* ── STEP 3: Profile Details ── */}
                {signupStep === 'DETAILS' && (
                  <form onSubmit={handleSignup} className="space-y-4 animate-in slide-in-from-right duration-300">
                    {/* Verified Badge */}
                    <div className="flex items-center gap-2 p-3 bg-emerald-50 border border-emerald-100 rounded-xl mb-2">
                      <div className="w-6 h-6 bg-emerald-500 rounded-full flex items-center justify-center">
                        <Check size={14} className="text-white" />
                      </div>
                      <span className="text-xs font-bold text-emerald-700">{signupEmail} — Verified ✓</span>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="col-span-2">
                        <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-1">Full Name</label>
                        <div className="relative group">
                          <User className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-medical-600 transition-colors" size={16} />
                          <input
                            required
                            placeholder="Enter Name"
                            className="w-full pl-11 pr-4 py-4 bg-white border border-[#f2f2f2] rounded-2xl focus:border-medical-500 outline-none font-medium text-base transition-colors placeholder:text-ink-400"
                            value={signupData.name}
                            onChange={e => setSignupData({ ...signupData, name: e.target.value })}
                            autoFocus
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-1">Age</label>
                        <div className="relative group">
                          <Hash className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-medical-600 transition-colors" size={16} />
                          <input
                            required
                            type="number"
                            placeholder="Age"
                            className="w-full pl-11 pr-4 py-4 bg-white border border-[#f2f2f2] rounded-2xl focus:border-medical-500 outline-none font-medium text-base transition-colors placeholder:text-ink-400"
                            value={signupData.age}
                            onChange={e => setSignupData({ ...signupData, age: e.target.value })}
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-1">Gender</label>
                        <select
                          className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-ds-sm focus:ring-4 focus:ring-medical-500/5 focus:border-medical-500 outline-none font-bold text-base cursor-pointer appearance-none transition-all"
                          value={signupData.gender}
                          onChange={e => setSignupData({ ...signupData, gender: e.target.value as Gender })}
                        >
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                          <option value="Other">Other</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-1">Mobile Number <span className="text-slate-300">(Optional)</span></label>
                      <div className="relative group">
                        <Phone className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-medical-600 transition-colors" size={16} />
                        <input
                          type="tel"
                          placeholder="017xxxxxxxx"
                          className="w-full pl-11 pr-4 py-4 bg-white border border-[#f2f2f2] rounded-2xl focus:border-medical-500 outline-none font-medium text-base transition-colors placeholder:text-ink-400"
                          value={signupData.phone}
                          onChange={e => setSignupData({ ...signupData, phone: e.target.value })}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-1">Password</label>
                      <div className="relative group">
                        <KeyRound className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-medical-600 transition-colors" size={16} />
                        <input
                          required
                          type="password"
                          placeholder="••••••••"
                          className="w-full pl-11 pr-4 py-4 bg-white border border-[#f2f2f2] rounded-2xl focus:border-medical-500 outline-none font-medium text-base transition-colors placeholder:text-ink-400"
                          minLength={12}
                          aria-label="Password (at least 12 characters)"
                          value={signupData.password}
                          onChange={e => setSignupData({ ...signupData, password: e.target.value })}
                        />
                      </div>
                    </div>
                    <Button
                      type="submit"
                      fullWidth
                      disabled={isLoading}
                      className="h-12 text-[15px] font-black rounded-xl shadow-lg shadow-medical-500/10 bg-gradient-to-b from-medical-500 to-medical-700 active:scale-[0.98] transition-all mt-2"
                    >
                      {isLoading ? 'Creating...' : 'Create Account'}
                    </Button>
                    <div className="text-center space-y-3">
                      <button type="button" onClick={() => switchMode('login')} className="text-[13px] font-bold text-slate-400 hover:text-medical-600 transition-colors">
                        Already have an account? <span className="text-medical-600">Login</span>
                      </button>
                      <div className="pt-2">
                        <button type="button" onClick={onClose} className="text-[11px] font-black text-slate-400 uppercase tracking-widest hover:text-red-500 transition-colors">
                          Cancel & Go Back
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </>
            )}

            {/* Assistant Login Form */}
            {!successMessage && mode === 'assistant-login' && (
              <form onSubmit={handleLogin} className="space-y-5">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-1">Phone Number</label>
                  <div className="relative group">
                    <Phone className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-indigo-600 transition-colors" size={16} />
                    <input
                      type="tel"
                      required
                      placeholder="+880..."
                      className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-ds-sm focus:ring-4 focus:ring-indigo-500/5 focus:border-indigo-500 outline-none font-bold text-base transition-all placeholder:text-slate-300"
                      value={loginPhone}
                      onChange={e => setLoginPhone(e.target.value)}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-1">Password</label>
                  <div className="relative group">
                    <KeyRound className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-indigo-600 transition-colors" size={16} />
                    <input
                      required
                      type="password"
                      placeholder="••••••••"
                      className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-ds-sm focus:ring-4 focus:ring-indigo-500/5 focus:border-indigo-500 outline-none font-bold text-base transition-all placeholder:text-slate-300"
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                    />
                  </div>
                </div>
                <Button
                  type="submit"
                  fullWidth
                  disabled={isLoading}
                  className="h-12 text-[15px] font-black rounded-xl shadow-lg shadow-indigo-500/10 bg-gradient-to-r from-indigo-600 to-indigo-700 active:scale-[0.98] transition-all mt-2"
                >
                  {isLoading ? 'Authenticating...' : 'Login to Portal'}
                </Button>
                <div className="text-center pt-2">
                  <button type="button" onClick={() => switchMode('login')} className="text-[12px] font-bold text-slate-400 hover:text-indigo-600 transition-colors">
                    Back to Patient Login
                  </button>
                </div>
              </form>
            )}

            {/* Doctor Portal Link */}
            {mode !== 'assistant-login' && (
              <div className="mt-8 pt-6 border-t border-slate-100/80 text-center">
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4">Are you a healthcare provider?</p>
                <button
                  onClick={onDoctorLoginClick}
                  className="w-full h-11 border border-slate-200 text-slate-600 hover:text-teal-600 hover:border-teal-500 hover:bg-teal-50/30 font-bold rounded-xl transition-all flex items-center justify-center gap-2 text-[13px] group"
                >
                  Doctor Portal Login <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
