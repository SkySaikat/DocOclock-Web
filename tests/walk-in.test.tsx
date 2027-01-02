// @vitest-environment jsdom
import React from 'react';
import {it,expect,vi} from 'vitest';
import {render,fireEvent,act} from '@testing-library/react';
const mocks=vi.hoisted(()=>({rpc:vi.fn().mockResolvedValue({data:{serial_number:42},error:null}),toast:vi.fn()}));
vi.mock('../supabase',()=>({supabase:{rpc:mocks.rpc}}));
vi.mock('../components/ToastProvider',()=>({useToast:()=>({showToast:mocks.toast})}));
vi.mock('../storage',()=>({DoctorStorage:{get:()=>({id:'doctor',name:'QA Doctor'})},fetchDoctorChambers:async()=>[{id:'chamber',hospitalName:'QA Chamber',scheduleDays:[0,1,2,3,4,5,6],schedule:[0,1,2,3,4,5,6].map(day=>({day,startTime:'00:00',endTime:'23:59'})),dailyBookingLimit:40}],fetchQueueSession:async()=>({reservedSlotsCount:0}),updateReservedSlotsCount:vi.fn(async()=>{}),DEFAULT_SESSION_META:{}}));
import {PatientManualRegistry} from '../views/doctor/PatientManualRegistry';
it('submits a UUID request to the staff RPC and displays its returned serial',async()=>{
 const view=render(<PatientManualRegistry onNavigate={vi.fn()}/>);
 await act(async()=>{});fireEvent.click(view.getByText('Next'));
 fireEvent.change(view.getByLabelText('Name'),{target:{value:'QA Walk In'}});
 fireEvent.change(view.getByLabelText('Phone Number'),{target:{value:'01300000000'}});
 fireEvent.click(view.getByText('Next'));
 expect(view.getByText('No slots reserved')).toBeTruthy();
 await act(async()=>{fireEvent.click(view.getByText('Confirm'));});
 expect(mocks.rpc).toHaveBeenCalledWith('register_walk_in',expect.objectContaining({p_chamber_id:'chamber',p_slot:null,p_name:'QA Walk In',p_request_id:expect.stringMatching(/^[0-9a-f-]{36}$/)}));
 expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('serial #42'),'success');view.unmount();
});
