import {supabase} from '../supabase';
export type HospitalAccountInput={hospitalId:string;role:'HOSPITAL_ADMIN'|'DOCTOR'|'ASSISTANT'|'BRANCH_MANAGER';name:string;email:string;password:string;phone?:string;bmdc?:string;specialty?:string;branchId?:string;doctorId?:string};
export async function createHospitalAccount(input:HospitalAccountInput) {
 const {data,error}=await supabase.functions.invoke('hospital-account',{body:input});
 if(error || !data?.success){let message=data?.error;if(!message && error?.context instanceof Response){try{message=(await error.context.json()).error;}catch{}}throw new Error(message || 'Account creation failed. Check your connection and retry.');}
 return data;
}
