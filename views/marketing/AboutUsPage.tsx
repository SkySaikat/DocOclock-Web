import React from 'react';
import { ShieldCheck, HeartPulse, Users, Clock } from 'lucide-react';
import { SectionEyebrowHeader } from '../../components/ui/SectionEyebrowHeader';

export const AboutUsPage: React.FC = () => {
  const values = [
    { icon: ShieldCheck, title: 'Trust', desc: 'Doctor profiles display their BMDC details so patients can check their qualifications.' },
    { icon: Clock, title: 'Time', desc: 'Live queue tracking means you spend less time waiting and more time being seen.' },
    { icon: HeartPulse, title: 'Care', desc: 'Digital prescriptions and records keep your health history with you, always.' },
  ];

  return (
    <div className="min-h-screen bg-white font-sans text-ink-800 pb-24">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="pt-12 pb-14 flex flex-col items-center text-center gap-6">
          <SectionEyebrowHeader eyebrow="About Dococlock" title="Your Time, Your Health, Fully Controlled." center titleClassName="max-w-2xl" />
          <p className="text-ink-500 text-base max-w-xl leading-relaxed">
            Dococlock brings transparency to clinical visits — patients search and book listed doctors and track their medicines, doctors run a live patient queue and issue prescriptions online, and hospitals manage it all in one platform.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-16">
          {values.map((v) => (
            <div key={v.title} className="bg-white rounded-ds-lg p-8 shadow-ds-card flex flex-col gap-4">
              <div className="w-12 h-12 rounded-2xl bg-medical-50 text-medical-600 flex items-center justify-center">
                <v.icon size={22} />
              </div>
              <h3 className="font-display text-lg font-bold text-ink-800">{v.title}</h3>
              <p className="text-sm text-ink-500 leading-relaxed">{v.desc}</p>
            </div>
          ))}
        </div>

        <div className="bg-navy-900 rounded-ds-lg p-10 md:p-16 text-center">
          <Users size={28} className="text-medical-400 mx-auto mb-4" />
          <h2 className="font-display text-2xl md:text-3xl font-bold text-white leading-tight mb-4 max-w-lg mx-auto">
            Built to make doctor appointments easier.
          </h2>
          <p className="text-medical-300 text-sm md:text-base font-medium max-w-md mx-auto">
            Find available doctors, book a chamber appointment, and follow your queue through the visit.
          </p>
        </div>
      </div>
    </div>
  );
};
