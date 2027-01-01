import React, { useEffect, useState } from 'react';
import { Building2, MapPin } from 'lucide-react';
import { SectionEyebrowHeader } from '../../components/ui/SectionEyebrowHeader';
import { supabase } from '../../supabase';

interface HospitalRow {
  id: string;
  name: string;
  address: string | null;
}

export const HospitalsPage: React.FC = () => {
  const [hospitals, setHospitals] = useState<HospitalRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    supabase
      .from('hospitals')
      .select('id, name, address')
      .order('name')
      .then(({ data }) => {
        setHospitals(data || []);
        setIsLoading(false);
      });
  }, []);

  return (
    <div className="min-h-screen bg-white font-sans text-ink-800 pb-24">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="pt-12 pb-14 flex flex-col items-center text-center gap-6">
          <SectionEyebrowHeader eyebrow="Our Network" title="Hospitals" center />
          <p className="text-ink-500 text-base max-w-xl leading-relaxed">
            Partner hospitals and clinics where listed doctors see patients.
          </p>
        </div>

        <section className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-primary-100 bg-primary-50 p-5">
          <div><h2 className="font-semibold">Bring your hospital to DocOclock</h2><p className="mt-1 text-sm text-ink-600">Register your facility online and nominate a hospital administrator. We verify and approve every hospital before activation. Your administrator can then manage doctors, assistants and branch managers.</p></div>
          <a className="font-semibold text-primary-700 underline" href="/hospital-admin/login">Hospital admin sign-in</a>
          <a href="/hospitals/register" className="shrink-0 rounded-full bg-primary-600 px-5 py-3 font-semibold text-white">Register your hospital</a>
        </section>
        {isLoading ? (
          <div className="py-24 text-center text-ink-400 font-medium">Loading hospitals...</div>
        ) : hospitals.length === 0 ? (
          <div className="py-20 flex flex-col items-center text-center bg-medical-50/60 rounded-ds-lg">
            <div className="w-14 h-14 rounded-full bg-white text-medical-500 flex items-center justify-center mb-4 shadow-ds-card">
              <Building2 size={26} />
            </div>
            <h3 className="font-display text-xl font-bold text-ink-800 mb-2">No hospitals listed yet</h3>
            <p className="text-sm text-ink-500 max-w-xs">Partner hospitals will appear here as they join the platform.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-16">
            {hospitals.map((h) => (
              <div key={h.id} className="bg-white rounded-ds-lg shadow-ds-card p-6 flex items-start gap-4">
                <div className="w-11 h-11 rounded-xl bg-medical-50 text-medical-600 flex items-center justify-center shrink-0">
                  <Building2 size={20} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display font-bold text-ink-800 truncate">{h.name}</h3>
                  {h.address && (
                    <p className="flex items-center gap-1.5 text-[13px] text-ink-500 mt-1">
                      <MapPin size={12} className="shrink-0" /> {h.address}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
