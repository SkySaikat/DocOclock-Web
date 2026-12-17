// @vitest-environment jsdom
import React from 'react';
import {it,expect,vi} from 'vitest';
import {render,fireEvent,act} from '@testing-library/react';
const emailFlow=vi.hoisted(()=>({sendOTP:vi.fn().mockResolvedValue(true),verifyOTP:vi.fn().mockResolvedValue(true)}));
vi.mock('../AuthContext',()=>({useAuth:()=>({login:vi.fn(),signup:vi.fn(),setProfile:vi.fn(),setUserRole:vi.fn()})}));
vi.mock('../storage',()=>({PatientStorage:{set:vi.fn()}}));
vi.mock('../hooks/useGoogleAuth',()=>({useGoogleAuth:()=>({signInWithGoogle:vi.fn(),findOrCreateGooglePatient:vi.fn(),isConfigured:true})}));
vi.mock('../hooks/useEmailOTP',()=>({useEmailOTP:()=>({otpState:{step:'IDLE',error:null},...emailFlow,resetOTP:vi.fn(),isVerified:false})}));
import {LoginModal} from '../components/auth/LoginModal';
it('switches patient → assistant → patient without stacking signup or Google forms',()=>{
 const view=render(<LoginModal onClose={vi.fn()} onLoginSuccess={vi.fn()} onDoctorLoginClick={vi.fn()}/>);
 expect(view.getByText('Continue with Google')).toBeTruthy();
 fireEvent.click(view.getByText(/Clinic Assistant/));
 expect(view.getByText('Assistant Portal')).toBeTruthy();
 expect(view.getByText('Login to Portal')).toBeTruthy();
 expect(view.container.querySelectorAll('form')).toHaveLength(1);
 expect(view.queryByText('Send Verification Code')).toBeNull();
 expect(view.queryByText(/with Google/)).toBeNull();
 fireEvent.click(view.getByText('Back to Patient Login'));
 expect(view.getByText('Continue with Google')).toBeTruthy();
 expect(view.queryByText('Login to Portal')).toBeNull();view.unmount();
});
it('lets the user enter and submit the complete eight-digit email code',async()=>{
 const view=render(<LoginModal onClose={vi.fn()} onLoginSuccess={vi.fn()} onDoctorLoginClick={vi.fn()}/>);
 fireEvent.click(view.getByText('Sign Up'));
 fireEvent.change(view.getByPlaceholderText('your@email.com'),{target:{value:'qa@example.test'}});
 await act(async()=>{fireEvent.click(view.getByText('Send Verification Code'));});
 const input=view.getByLabelText('Email verification code') as HTMLInputElement;
 fireEvent.change(input,{target:{value:'12345678'}});
 expect(input.value).toBe('12345678');
 expect(input.maxLength).toBeGreaterThanOrEqual(8);
 await act(async()=>{fireEvent.submit(input.closest('form')!);});
 expect(emailFlow.verifyOTP).toHaveBeenCalledWith('12345678');
 view.unmount();
});
it('shows a visible error when the assistant form is submitted empty',()=>{
 const view=render(<LoginModal onClose={vi.fn()} onLoginSuccess={vi.fn()} onDoctorLoginClick={vi.fn()}/>);
 fireEvent.click(view.getByText(/Clinic Assistant/));
 fireEvent.submit(view.container.querySelector('form')!);
 expect(view.getByText('Enter your phone number and password.')).toBeTruthy();view.unmount();
});
