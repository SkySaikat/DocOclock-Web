// @vitest-environment jsdom
import React from 'react';
import {it,expect,vi} from 'vitest';
import {render,fireEvent,act} from '@testing-library/react';
const mocks=vi.hoisted(()=>({refresh:vi.fn(),update:vi.fn(),eq:vi.fn().mockResolvedValue({error:null}),fetch:vi.fn().mockResolvedValue([{id:'a',date:'2026-12-15',hospitalName:'QA Chamber',serialNumber:3,fee:500,paymentStatus:'unpaid',status:'completed'}])}));
vi.mock('../AuthContext',()=>({useAuth:()=>({profile:{id:'patient',name:'QA Patient',email:'qa@example.test',phone:''},refreshProfile:mocks.refresh})}));
vi.mock('../supabase',()=>({supabase:{from:()=>({update:(data:unknown)=>{mocks.update(data);return {eq:mocks.eq};}})}}));
vi.mock('../storage',()=>({fetchAppointments:mocks.fetch}));
vi.mock('../hooks/useGoogleCalendar',()=>({useGoogleCalendar:()=>({isConnected:false,isConfigured:false})}));
import {More} from '../views/patient/More';
it('account rows open working profile, payment and support actions',async()=>{
 const scroll=vi.fn();Element.prototype.scrollIntoView=scroll;
 const navigate=vi.fn();const view=render(<More onNavigate={navigate} onLogout={vi.fn()}/>);
 fireEvent.click(view.getByText('Edit Profile'));
 fireEvent.change(view.getByLabelText('Full name'),{target:{value:'Updated QA Patient'}});
 await act(async()=>{fireEvent.click(view.getByText('Save profile'));});
 expect(mocks.update).toHaveBeenCalledWith({full_name:'Updated QA Patient',phone:null});expect(mocks.refresh).toHaveBeenCalled();
 await act(async()=>{fireEvent.click(view.getByText('Payment History'));});
 expect(scroll).toHaveBeenCalled();expect(mocks.fetch).toHaveBeenCalledWith({patientId:'patient'});expect(view.getByText(/Not recorded paid/)).toBeTruthy();
 fireEvent.click(view.getByText('Help & Support'));expect(navigate).toHaveBeenCalledWith('/contact-us');
 fireEvent.click(view.getByText('Privacy & Security'));expect(view.getByText('Reset password')).toBeTruthy();view.unmount();
});
