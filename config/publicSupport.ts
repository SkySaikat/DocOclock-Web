const env=import.meta.env;
export const support={
 businessName:String(env.VITE_BUSINESS_NAME || '').trim(),
 phone:String(env.VITE_SUPPORT_PHONE || '').replace(/[^+0-9]/g,''),
 whatsapp:String(env.VITE_SUPPORT_WHATSAPP || '').replace(/[^0-9]/g,''),
 email:String(env.VITE_SUPPORT_EMAIL || '').trim(),
 policiesApproved:env.VITE_POLICIES_APPROVED==='true',
};
