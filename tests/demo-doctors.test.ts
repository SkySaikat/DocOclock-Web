// @vitest-environment jsdom
import {expect,it} from 'vitest';
import {supabase} from '../dev-mocks/supabase.mock';
import {dayOffset} from '../dev-mocks/fixtures/util';
import {specialtyMatchesFilter} from '../utils/departments';

const login = (role:string,identifier:string,password:string) =>
  supabase.functions.invoke('auth-bridge',{body:{action:'login',role,identifier,password}});

it('books a serial, opens the queue and finishes a visit for each demo doctor', async () => {
  const departments = [11,6,8,5,13], symptoms = [9,14,15,22,19];
  for (let i=0; i<5; i++) {
    const email = 'test' + (i+1) + '@dococlock.com';
    const {data:doc} = await supabase.from('public_doctors').select('*').eq('email',email).single();
    expect(specialtyMatchesFilter(doc.specialty,{kind:'department',id:departments[i]})).toBe(true);
    expect(specialtyMatchesFilter(doc.specialty,{kind:'symptom',id:symptoms[i]})).toBe(true);
    const {data:chamber} = await supabase.from('chambers').select('*').eq('doctor_id',doc.id).single();
    expect((await supabase.from('schedules').select('*').eq('chamber_id',chamber.id)).data).toHaveLength(7);
    expect((await login('PATIENT','nadia.karim@example.test','Demo@1234')).data.session).toBeTruthy();
    const params = {p_chamber_id:chamber.id,p_date:dayOffset(2),p_request_id:crypto.randomUUID()};
    const {data:visit,error} = await supabase.rpc('book_appointment',params);
    expect(error).toBeNull();
    expect(visit).toMatchObject({doctor_id:doc.id,serial_number:1,appointment_time:'15:00'});
    expect((await supabase.rpc('book_appointment',params)).data.id).toBe(visit.id);
    expect((await supabase.rpc('queue_snapshot',{p_appointment_id:visit.id})).data[0].serialNumber).toBe(1);
    expect((await login('DOCTOR',email,'wrong')).data.session).toBeUndefined();
    expect((await login('DOCTOR',email,'doc123')).data.session.user.id).toBe(doc.id);
    expect((await login('DOCTOR',doc.bmdc_number,'doc123')).data.session.user.id).toBe(doc.id);
    await supabase.rpc('transition_appointment',{p_id:visit.id,p_status:'consulting'});
    const rx = {id:crypto.randomUUID(),appointmentId:visit.id,diagnosis:'Demo visit',medicines:[],completeAppointment:true};
    expect((await supabase.rpc('save_prescription',{p_rx:rx})).error).toBeNull();
    expect((await supabase.from('appointments').select('*').eq('id',visit.id).single()).data.status).toBe('completed');
    expect((await supabase.from('prescriptions').select('*').eq('id',rx.id).single()).data.appointment_id).toBe(visit.id);
  }
},15000);
