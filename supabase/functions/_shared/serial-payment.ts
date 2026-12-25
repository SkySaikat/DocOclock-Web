/** Validate the provider's server-to-server response, never browser return parameters. */
export function validateSerialPayment(value:Record<string,unknown>, expected:{id:string;amount:number}) {
 if(!['VALID','VALIDATED'].includes(String(value.status)))throw new Error('Payment is not validated');
 if(value.tran_id!==expected.id || Number(value.amount)!==expected.amount || value.currency!=='BDT')throw new Error('Payment does not match this booking');
 if(String(value.risk_level)!=='0')throw new Error('Payment requires merchant risk review');
 if(typeof value.val_id!=='string' || value.val_id.length<4)throw new Error('Missing payment validation reference');
 return {appointmentId:expected.id,providerId:value.val_id,amount:expected.amount,currency:'BDT'};
}
export function safeGatewayUrl(value:unknown,sandbox:boolean):string {
 const u=new URL(String(value));
 if(u.protocol!=='https:' || u.hostname!==(sandbox?'sandbox.sslcommerz.com':'securepay.sslcommerz.com'))throw new Error('Unexpected payment gateway URL');
 return u.href;
}
