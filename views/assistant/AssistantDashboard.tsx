import {AssistantEarnings} from '../../components/SerialBilling';
import { PROFILE_FIELDS } from '../../utils/profileFields';
import React, { useState, useEffect } from 'react';
import { useAuth } from '../../AuthContext';
import { supabase } from '../../supabase';
import { ShieldAlert, Users, Clock, Calendar } from 'lucide-react';
import { DoctorAppointments } from '../doctor/DoctorAppointments';
import { PatientManualRegistry } from '../doctor/PatientManualRegistry';
import { SerialManager } from '../doctor/SerialManager';

export const AssistantDashboard = ({ currentPath, onNavigate }: { currentPath?: string; onNavigate:(path:string)=>void }) => {
  const { profile } = useAuth();
  const [parentDoctor, setParentDoctor] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const permissions = profile?.permissions || { manage_queue: false, manage_appointments: false };

  useEffect(() => {
    fetchParentDoctor();
  }, [profile?.parent_id]);

  const fetchParentDoctor = async () => {
    if (!profile?.parent_id) {
      setLoading(false);
      return;
    }
    const { data } = await supabase.from('profiles').select(PROFILE_FIELDS).eq('id', profile.parent_id).single();
    if (data) {
      setParentDoctor(data);
    }
    setLoading(false);
  };

  if (loading) {
    return <div className="p-8 font-bold text-slate-400">Loading Assistant Data...</div>;
  }

  if (!parentDoctor) {
    return (
      <div className="p-8">
        <div className="bg-rose-50 border border-rose-100 p-6 rounded-ds-md flex items-center gap-4 text-rose-700">
           <ShieldAlert size={32} />
           <div>
             <h2 className="font-display font-black text-lg">Unlinked Account</h2>
             <p className="font-bold text-sm text-rose-600/80">Your account is not linked to any Doctor. Please contact administration.</p>
           </div>
        </div>
      </div>
    );
  }

  const isAppointmentsRoute = currentPath === '/assistant/appointments';
  const isQueueRoute = currentPath === '/assistant/queue';

  return (
    <div className="p-2 md:p-6 max-w-7xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">

      {/* Header */}
      <div className="flex justify-between items-end">
        <div>
          <h1 className="font-display text-3xl font-black text-ink-800 tracking-tight">Welcome, {profile?.full_name || profile?.name}</h1>
          <p className="text-sm font-bold text-ink-500 mt-2">Managing clinic for <span className="text-medical-600">{parentDoctor.full_name}</span></p>
        </div>
      </div>

      {(currentPath==='/assistant/dashboard' || currentPath==='/assistant/queue') && <nav className="flex flex-wrap gap-3" aria-label="Assistant tasks">
        {permissions.manage_queue && <button className="rounded-xl bg-primary-700 text-white p-3" onClick={()=>onNavigate('/assistant/queue')}>Today's queue</button>}
        {permissions.manage_appointments && <button className="rounded-xl border p-3" onClick={()=>onNavigate('/assistant/manual-booking')}>Add walk-in</button>}
        {permissions.manage_appointments && <button className="rounded-xl border p-3" onClick={()=>onNavigate('/assistant/appointments')}>Appointments</button>}
      </nav>}
      {currentPath==='/assistant/manual-booking' && (permissions.manage_appointments ? <PatientManualRegistry overrideDoctorId={parentDoctor.id} onNavigate={()=>onNavigate('/assistant/queue')} /> : <p role="alert">Walk-in permission is required.</p>)}
      {currentPath==='/assistant/dashboard' && <AssistantEarnings/>}
      {/* Permissions Guard Alerts */}
      {isAppointmentsRoute && !permissions.manage_appointments && (
         <div className="p-8 text-center bg-ink-50 border border-ink-200 rounded-ds-lg">
            <Calendar size={48} className="mx-auto mb-4 text-ink-300" />
            <h2 className="font-display text-xl font-black text-ink-800">Access Restricted</h2>
            <p className="font-bold text-ink-500 mt-2">You do not have permission to view patient appointments.</p>
         </div>
      )}

      {isQueueRoute && !permissions.manage_queue && (
         <div className="p-8 text-center bg-ink-50 border border-ink-200 rounded-ds-lg">
            <Clock size={48} className="mx-auto mb-4 text-ink-300" />
            <h2 className="font-display text-xl font-black text-ink-800">Access Restricted</h2>
            <p className="font-bold text-ink-500 mt-2">You do not have permission to manage the live queue.</p>
         </div>
      )}

      {/* Embedded Components (Acting on behalf of Doctor) */}
      {isQueueRoute && permissions.manage_queue && (
         <div className="bg-white p-3 md:p-6 rounded-ds-lg shadow-sm border border-ink-100">
            <h2 className="font-display text-xl font-black text-ink-800 mb-6 flex items-center gap-2">
               <Clock className="text-medical-600" /> Live Queue Management
            </h2>
            <SerialManager
               onNavigate={path=>onNavigate(path.replace('/doctor/manual-booking','/assistant/manual-booking').replace('/doctor/serial-manager','/assistant/queue'))}
               onStartPrescription={() => {}}
               overrideDoctorId={parentDoctor.id}
               overrideDoctorName={parentDoctor.full_name}
            />
         </div>
      )}

      {isAppointmentsRoute && permissions.manage_appointments && (
         <div className="bg-white p-3 md:p-6 rounded-ds-lg shadow-sm border border-ink-100">
            <h2 className="font-display text-xl font-black text-ink-800 mb-6 flex items-center gap-2">
               <Users className="text-medical-600" /> Patient Reservations
            </h2>
            {/* The Appointments component could be wrapped here, but for now SerialManager handles the queue list */}
            <p className="text-sm font-bold text-ink-500">View upcoming reservations across all chambers.</p>
            <DoctorAppointments overrideDoctorId={parentDoctor.id} onNavigate={path=>onNavigate(path.replace('/doctor/manual-booking','/assistant/manual-booking').replace('/doctor/serial-manager','/assistant/queue'))} />
         </div>
      )}

    </div>
  );
};
