import React from 'react';
import { Star, MapPin, ChevronRight, Users, Clock } from 'lucide-react';
import { DoctorRevealCard } from '../landing/DoctorRevealCard';

interface DoctorCardProps {
    doctor: {
        name: string;
        specialty: string;
        bmdcNumber: string;
        experience?: string | number;
        rating?: number;
        reviews?: number;
        totalPatients?: number;
        image?: string;
        hospitalName?: string;
        /** e.g. "MBBS, FCPS(CARDIOLOGY)" — used by `reveal` mode. */
        degrees?: string;
    };
    ctaLabel?: string;
    onCtaClick?: () => void;
    /** Figma "variant2" — photo, specialty pill, name, qualification, rating.
     *  No stat panels, no CTA button. Used by the "Meet Our Medical Experts" carousel. */
    compact?: boolean;
    /** Figma "Doctor Card - Final" (80:4685): resting photo card that morphs into the full info card
     *  (stat panels + "Get an Appointment") on hover / keyboard focus. Used by the landing page's
     *  "Meet Our Medical Experts" row. Takes precedence over `compact`. */
    reveal?: boolean;
    onClick?: () => void;
    /** Extra classes for the root element (`reveal` mode only). */
    className?: string;
}

export const DoctorCard: React.FC<DoctorCardProps> = ({
    doctor,
    ctaLabel,
    onCtaClick,
    compact = false,
    reveal = false,
    onClick,
    className,
}) => {
    // Missing, zero or blank stats are "not supplied" — never rendered as a
    // real-looking "0+" figure.
    const supplied = (value?: string | number) =>
        value !== undefined && value !== null && String(value).trim() !== '' && Number(value) !== 0;
    const experienceLabel = supplied(doctor.experience) ? `${doctor.experience}+` : 'Not supplied';
    const patientsLabel = supplied(doctor.totalPatients) ? `${doctor.totalPatients}+` : 'Not supplied';

    if (reveal) {
        return (
            <DoctorRevealCard
                name={doctor.name}
                specialty={doctor.specialty}
                degrees={doctor.degrees}
                image={doctor.image}
                rating={doctor.rating}
                reviewCount={doctor.reviews}
                experience={doctor.experience}
                totalPatients={doctor.totalPatients}
                ctaLabel={ctaLabel}
                onClick={onClick}
                onCtaClick={onCtaClick}
                className={className}
            />
        );
    }

    if (compact) {
        return (
            <div
                onClick={onClick}
                className="w-full group cursor-pointer"
            >
                <div className="relative aspect-square rounded-ds-lg overflow-hidden bg-medical-50">
                    {doctor.image ? (
                        <img
                            src={doctor.image}
                            alt={doctor.name}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                    ) : (
                        <div className="w-full h-full bg-medical-100/60 flex items-center justify-center">
                            <span className="text-medical-400 font-display font-bold text-4xl">{(doctor.name || '?').charAt(0)}</span>
                        </div>
                    )}
                    <span className="absolute top-3 right-3 bg-white/95 text-ink-800 text-[10px] font-bold px-2.5 py-1 rounded-full">
                        {doctor.specialty}
                    </span>
                </div>
                <div className="pt-3 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                        <h3 className="font-display text-[15px] font-bold text-ink-800 leading-tight truncate">{doctor.name}</h3>
                        <p className="text-[11px] text-ink-500 font-medium truncate">{doctor.degrees || 'Qualifications not supplied'}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 pt-0.5">
                        <Star size={13} className="text-amber-500 fill-amber-500" />
                        <span className="text-[13px] font-bold text-ink-800">{doctor.rating || 'No reviews'}</span>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="flex-shrink-0 w-[260px] md:w-[280px] rounded-ds-lg bg-white shadow-ds-card flex flex-col group relative overflow-hidden hover:shadow-ds-soft transition-all duration-300">
            {/* Photo header */}
            <div className="relative h-44 bg-medical-50 shrink-0">
                {doctor.image ? (
                    <img
                        src={doctor.image}
                        alt={doctor.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                ) : (
                    <div className="w-full h-full bg-medical-100/60 flex items-center justify-center">
                        <span className="text-medical-400 font-display font-bold text-4xl">{(doctor.name || '?').charAt(0)}</span>
                    </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-white/90 via-transparent to-transparent" />
                <span className="absolute top-3 right-3 bg-blue-50 text-blue-600 text-[10px] font-bold uppercase tracking-wide px-2.5 py-1 rounded-full">
                    {doctor.specialty}
                </span>
            </div>

            <div className="p-4 flex flex-col gap-4">
                <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                        <h3 className="font-display text-[15px] font-bold text-ink-800 leading-tight truncate group-hover:text-medical-600 transition-colors">
                            {doctor.name}
                        </h3>
                        {doctor.hospitalName && (
                            <div className="flex items-center gap-1 text-ink-500 mt-1">
                                <MapPin size={10} className="shrink-0" />
                                <span className="text-[11px] font-medium truncate">{doctor.hospitalName}</span>
                            </div>
                        )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                        <Star size={14} className="text-amber-500 fill-amber-500" />
                        <span className="text-[13px] font-bold text-ink-800">{doctor.rating || 'No reviews'}</span>
                    </div>
                </div>

                {/* Stat panels — Figma "Experience / Patients" pattern */}
                <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-2xl bg-ink-50 flex flex-col items-center justify-center gap-1 py-3">
                        <span className={`${supplied(doctor.experience) ? 'text-xl' : 'text-sm'} font-medium text-ink-900 leading-none`}>{experienceLabel}</span>
                        <span className="flex items-center gap-1 text-[10px] font-medium text-ink-600">
                            <Clock size={10} /> Experience
                        </span>
                    </div>
                    <div className="rounded-2xl bg-ink-50 flex flex-col items-center justify-center gap-1 py-3">
                        <span className={`${supplied(doctor.totalPatients) ? 'text-xl' : 'text-sm'} font-medium text-ink-900 leading-none`}>{patientsLabel}</span>
                        <span className="flex items-center gap-1 text-[10px] font-medium text-ink-600">
                            <Users size={10} /> Patients
                        </span>
                    </div>
                </div>

                {onCtaClick && (
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            onCtaClick();
                        }}
                        className="btn-sheen w-full h-11 rounded-full bg-gradient-to-b from-medical-500 to-medical-600 text-white font-display font-semibold text-[13px] flex items-center justify-center gap-2 transition-all hover:brightness-105 active:scale-95"
                    >
                        {ctaLabel ?? 'Book Appointment'}
                        <ChevronRight size={14} />
                    </button>
                )}
            </div>
        </div>
    );
};
