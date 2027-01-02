import {clinicDate} from './appointments';

/**
 * Defense in depth beside recipient-scoped RLS and the recipient_id query
 * filter: a notification row is only ever shown to its exact recipient,
 * whatever role or organisation the viewer belongs to.
 */
export function filterNotificationsForRecipient<T extends {recipient_id?: string | null}>(
  rows: T[] | null | undefined,
  recipientId: string | undefined,
): T[] {
  if (!recipientId || !rows) return [];
  return rows.filter(row => row.recipient_id === recipientId);
}

/**
 * Client mirror of the server dedupe key (migration 202701010003):
 * recipient + type + entity, with appointment status events sharing one
 * key per appointment so status toggling cannot spam.
 */
export function notificationDedupeKey(input: {
  recipient_id: string;
  type: string;
  metadata?: Record<string, any> | null;
  dedupe_key?: string | null;
}): string | null {
  if (input.dedupe_key) return `${input.recipient_id}:${input.dedupe_key}`;
  const m = input.metadata || {};
  const entity = m.appointment_id || m.entity_id || m.request_id || m.profile_id || m.doctor_id || m.hospital_id;
  if (!entity) return null;
  return input.type.startsWith('appointment_')
    ? `${input.recipient_id}:appointment:${entity}:status`
    : `${input.recipient_id}:${input.type}:${entity}`;
}
export const notificationText=(text:string)=>text.replace(/\b(?:Dr\.?\s+){2,}/gi,'Dr. ');
export function notificationTime(value:string,now=new Date()):string {
  const date=new Date(value);if(!Number.isFinite(date.getTime()))return 'Date unavailable';
  const diff=now.getTime()-date.getTime();
  if(diff< -60000)return date.toLocaleString('en-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
  const mins=Math.max(0,Math.floor(diff/60000));
  if(mins<1)return 'Just now';
  if(mins<60)return `${mins}m ago`;
  const calendarDays=Math.round((Date.parse(clinicDate(now))-Date.parse(clinicDate(date)))/86400000);
  if(calendarDays===0)return `${Math.floor(mins/60)}h ago`;
  if(calendarDays===1)return 'Yesterday';
  return date.toLocaleDateString('en-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric'});
}
