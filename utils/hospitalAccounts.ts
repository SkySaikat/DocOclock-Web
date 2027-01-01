import {supabase} from '../supabase';
/** Invite-based provisioning: no password field — the invitee sets their own. */
export type HospitalAccountInput={hospitalId?:string;role:'HOSPITAL_ADMIN'|'DOCTOR'|'ASSISTANT'|'BRANCH_MANAGER';name:string;email:string;phone?:string;bmdc?:string;specialty?:string;branchId?:string;doctorId?:string;permissions?:{manage_queue:boolean;manage_appointments:boolean}};
export async function createHospitalAccount(input:HospitalAccountInput) {
 const {data,error}=await supabase.functions.invoke('hospital-account',{body:input});
 if(error || !data?.success){let message=data?.error;if(!message && error?.context instanceof Response){try{message=(await error.context.json()).error;}catch{/* keep generic message */}}throw new Error(message || 'Invitation failed. Check your connection and retry.');}
 return data;
}
/** A doctor invites their own assistant (approved on creation, own password). */
export async function inviteDoctorAssistant(input:{name:string;email:string;phone:string;permissions:{manage_queue:boolean;manage_appointments:boolean}}) {
 return createHospitalAccount({role:'ASSISTANT',...input});
}
