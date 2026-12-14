// @vitest-environment jsdom
import React from 'react';
import {it,expect,vi} from 'vitest';
import {render,fireEvent} from '@testing-library/react';
vi.mock('../AuthContext',()=>({useAuth:()=>({login:vi.fn(),signup:vi.fn(),setProfile:vi.fn(),setUserRole:vi.fn()})}));
vi.mock('../storage',()=>({PatientStorage:{set:vi.fn()}}));
vi.mock('../hooks/useGoogleAuth',()=>({useGoogleAuth:()=>({signInWithGoogle:vi.fn(),findOrCreateGooglePatient:vi.fn(),isConfigured:true})}));
vi.mock('../hooks/useEmailOTP',()=>({useEmailOTP:()=>({otpState:{step:'IDLE',error:null},sendOTP:vi.fn(),verifyOTP:vi.fn(),resetOTP:vi.fn(),isVerified:false})}));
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
