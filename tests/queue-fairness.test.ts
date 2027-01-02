import {describe,it,expect,vi,beforeEach} from 'vitest';
import {headOfQueue,isQueueHead,nextPatientOrder,queueEstimate} from '../utils/appointments';
import {feeQuoteChanged,type FeeQuote} from '../utils/booking';
import type {Appointment} from '../types';

const mocks=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('../supabase',()=>({supabase:{rpc:mocks.rpc}}));
import {assignPatientToReservedSlot} from '../storage';

const app=(props:Partial<Appointment>={}):Appointment=>({id:'a',patientId:'p',patientName:'QA',patientPhone:'01300000000',doctorId:'doctor',doctorName:'QA Doctor',hospitalId:'chamber',date:'2027-01-01',time:'17:00',status:'waiting',serialNumber:1,queuePosition:1,cancelledAt:null,completedAt:null,arrivalTime:null,consultationStartTime:null,consultationEndTime:null,...props});
const now=new Date('2027-01-01T12:00:00Z'); // 18:00 Dhaka

describe('next-patient selection order',()=>{
 it('serves on-time waiting before late, stable within groups',()=>{
  const lateEarly=app({id:'late-early',status:'late',serialNumber:2,queuePosition:2});
  const waitingLater=app({id:'waiting-later',status:'waiting',serialNumber:5,queuePosition:5});
  const waitingEarlier=app({id:'waiting-earlier',status:'waiting',serialNumber:4,queuePosition:4});
  const lateLater=app({id:'late-later',status:'late',serialNumber:3,queuePosition:3});
  const queue=[lateEarly,waitingLater,lateLater,waitingEarlier];
  expect([...queue].sort(nextPatientOrder).map(a=>a.id))
   .toEqual(['waiting-earlier','waiting-later','late-early','late-later']);
  expect(headOfQueue(queue)?.id).toBe('waiting-earlier');
  expect(isQueueHead(lateEarly,queue)).toBe(false);
 });
 it('calls the earliest late patient when nobody is on-time waiting',()=>{
  const queue=[app({id:'late-2',status:'late',serialNumber:7,queuePosition:7}),
               app({id:'late-1',status:'late',serialNumber:6,queuePosition:6}),
               app({id:'done',status:'completed',serialNumber:1,queuePosition:1})];
  expect(headOfQueue(queue)?.id).toBe('late-1');
 });
 it('explicit priority position makes a waiting patient the head',()=>{
  const head=app({id:'head',serialNumber:1,queuePosition:1});
  const prioritized=app({id:'prioritized',serialNumber:9,queuePosition:0.5});
  expect(headOfQueue([head,prioritized])?.id).toBe('prioritized');
 });
 it('never calls reserved placeholders, payment holds or the consulting patient',()=>{
  const queue=[app({id:'reserved',isReserved:true,patientId:'RESERVED',serialNumber:1,queuePosition:1}),
               app({id:'pending',serialFeeStatus:'pending',paymentPending:true,serialNumber:2,queuePosition:2}),
               app({id:'serving',status:'consulting',serialNumber:3,queuePosition:3}),
               app({id:'next',serialNumber:4,queuePosition:4})];
  expect(headOfQueue(queue)?.id).toBe('next');
  expect(headOfQueue(queue.slice(0,3))).toBeNull();
 });
 it('queue estimate deprioritises late patients ahead of an on-time patient',()=>{
  const mine=app({id:'mine',serialNumber:5,queuePosition:5});
  const queue=[mine,
   app({id:'late-ahead',status:'late',serialNumber:2,queuePosition:2}),
   app({id:'waiting-ahead',serialNumber:4,queuePosition:4})];
  expect(queueEstimate({appointment:mine,queue,now,duration:10})?.patientsAhead).toBe(1);
 });
 it('queue estimate counts on-time patients ahead of a late patient',()=>{
  const mine=app({id:'mine',status:'late',serialNumber:2,queuePosition:2});
  const queue=[mine,
   app({id:'waiting-behind',serialNumber:6,queuePosition:6}),
   app({id:'late-ahead',status:'late',serialNumber:1,queuePosition:1})];
  expect(queueEstimate({appointment:mine,queue,now,duration:10})?.patientsAhead).toBe(2);
 });
});

describe('reserved-slot assign persistence',()=>{
 beforeEach(()=>mocks.rpc.mockReset());
 it('persists through the assign_reserved_slot RPC and returns the assigned patient',async()=>{
  mocks.rpc.mockResolvedValue({data:{id:'slot-1',patient_id:'walk-in-x',patient_name:'QA Assigned',patient_phone:'01300000010',doctor_id:'doctor',hospital_id:'chamber',appointment_date:'2027-01-01',appointment_time:'Reserved',status:'waiting',serial_number:3,queue_position:8,is_reserved:false},error:null});
  const assigned=await assignPatientToReservedSlot('slot-1','  QA Assigned  ','01300000010');
  expect(mocks.rpc).toHaveBeenCalledWith('assign_reserved_slot',{p_id:'slot-1',p_name:'QA Assigned',p_phone:'01300000010'});
  expect(assigned.patientName).toBe('QA Assigned');
  expect(assigned.isReserved).toBe(false);
  expect(assigned.queuePosition).toBe(8);
 });
 it('rejects invalid input without calling the RPC',async()=>{
  await expect(assignPatientToReservedSlot('slot-1','QA','123')).rejects.toThrow(/valid Bangladesh mobile/);
  await expect(assignPatientToReservedSlot('slot-1',' ','01300000010')).rejects.toThrow(/patient name/);
  expect(mocks.rpc).not.toHaveBeenCalled();
 });
 it('surfaces RPC failure instead of silently succeeding',async()=>{
  mocks.rpc.mockResolvedValue({data:null,error:{message:'This reserved slot is no longer open. Refresh the queue and retry'}});
  await expect(assignPatientToReservedSlot('slot-1','QA Assigned','01300000010')).rejects.toThrow(/no longer open/);
 });
});

describe('fee quote revalidation at confirm',()=>{
 const free:FeeQuote={enabled:true,method:'free',serialFee:0,dueNow:0,consultationFee:500,total:500,freeRemaining:1,creditBalance:0};
 it('blocks a silent free -> paid switch',()=>{
  expect(feeQuoteChanged(free,{...free,method:'pending',serialFee:20,dueNow:20,total:520,freeRemaining:0})).toBe(true);
 });
 it('blocks amount and consultation-fee changes',()=>{
  expect(feeQuoteChanged(free,{...free,consultationFee:600,total:600})).toBe(true);
  expect(feeQuoteChanged({...free,method:'credit',serialFee:20,total:520,creditBalance:20},
                          {...free,method:'pending',serialFee:20,dueNow:20,total:520,creditBalance:0})).toBe(true);
  expect(feeQuoteChanged({...free,enabled:false,method:'legacy'},free)).toBe(true);
 });
 it('allows an unchanged price even if allowance counters moved',()=>{
  expect(feeQuoteChanged(free,{...free})).toBe(false);
  expect(feeQuoteChanged(free,{...free,freeRemaining:0,creditBalance:20})).toBe(false);
 });
});
