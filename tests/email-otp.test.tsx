// @vitest-environment jsdom
import {act,renderHook} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
const auth=vi.hoisted(()=>({signInWithOtp:vi.fn().mockResolvedValue({error:null}),verifyOtp:vi.fn().mockResolvedValue({data:{session:{access_token:'test'}},error:null})}));
vi.mock('../supabase',()=>({supabase:{auth}}));
import {useEmailOTP} from '../hooks/useEmailOTP';
it('submits the full eight-digit Supabase code without rejecting or truncating it',async()=>{
 const {result}=renderHook(()=>useEmailOTP());
 await act(async()=>{await result.current.sendOTP('QA@example.test');});
 await act(async()=>{expect(await result.current.verifyOTP('12345678')).toBe(true);});
 expect(auth.verifyOtp).toHaveBeenCalledWith({email:'qa@example.test',token:'12345678',type:'email'});
 expect(result.current.isVerified).toBe(true);
});
