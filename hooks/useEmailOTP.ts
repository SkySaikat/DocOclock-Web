import { useState, useCallback } from 'react';
import { supabase } from '../supabase';

interface OTPState {
  step: 'IDLE' | 'SENDING' | 'SENT' | 'VERIFYING' | 'VERIFIED' | 'ERROR';
  email: string;
  error: string | null;
}

export const useEmailOTP = () => {
  const [otpState, setOtpState] = useState<OTPState>({
    step: 'IDLE',
    email: '',
    error: null,
  });

  const sendOTP = useCallback(async (email: string) => {
    if (!email || !email.includes('@')) {
      setOtpState({ step: 'ERROR', email, error: 'Please enter a valid email address.' });
      return false;
    }

    setOtpState({ step: 'SENDING', email, error: null });

    try {
      const { error } = await supabase.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { shouldCreateUser: true, emailRedirectTo: window.location.origin + '/login' } });
      if (error) throw new Error('Could not send a verification email. Please wait and retry.');

      setOtpState({ step: 'SENT', email, error: null });
      return true;
    } catch (err: any) {
      setOtpState({
        step: 'ERROR',
        email,
        error: err.message || 'Failed to send verification code.',
      });
      return false;
    }
  }, []);

  const verifyOTP = useCallback(async (code: string) => {
    if (!/^\d{6,10}$/.test(code.trim())) {
      setOtpState(prev => ({ ...prev, error: 'Enter the full verification code from your email.' }));
      return false;
    }

    setOtpState(prev => ({ ...prev, step: 'VERIFYING', error: null }));

    try {
      const { data, error } = await supabase.auth.verifyOtp({ email: otpState.email.trim().toLowerCase(), token: code.trim(), type: 'email' });
      if (error) throw new Error('Invalid or expired code. Please try again.');
      if (data.session) {
        setOtpState(prev => ({ ...prev, step: 'VERIFIED', error: null }));
        return true;
      } else {
        setOtpState(prev => ({ ...prev, step: 'SENT', error: 'Invalid or expired code. Please try again.' }));
        return false;
      }
    } catch (err: any) {
      setOtpState(prev => ({
        ...prev,
        step: 'SENT',
        error: err.message || 'Verification failed.',
      }));
      return false;
    }
  }, [otpState.email]);

  const resetOTP = useCallback(() => {
    setOtpState({ step: 'IDLE', email: '', error: null });
  }, []);

  return {
    otpState,
    sendOTP,
    verifyOTP,
    resetOTP,
    isVerified: otpState.step === 'VERIFIED',
  };
};
