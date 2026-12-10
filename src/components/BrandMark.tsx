import React from 'react';

interface BrandMarkProps {
  onDark?: boolean;
  compact?: boolean;
}

/**
 * FastMed identity: a compact cross + pulse mark with the product wordmark.
 * Keep this as the single source of truth for the brand in both apps.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({ onDark = false, compact = false }) => {
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className={`relative grid shrink-0 place-items-center overflow-hidden rounded-[14px] bg-gradient-to-br from-brand-400 via-brand-500 to-brand-700 shadow-lg shadow-brand-950/30 ring-1 ring-white/25 ${
          compact ? 'h-9 w-9' : 'h-10 w-10'
        }`}
      >
        <span className="absolute inset-0 bg-[radial-gradient(circle_at_30%_15%,rgba(255,255,255,0.45),transparent_55%)]" />
        <svg viewBox="0 0 24 24" fill="none" className={compact ? 'h-5 w-5' : 'h-[22px] w-[22px]'}>
          <path
            d="M9.35 3.5h5.3v5.85h5.85v5.3h-5.85v5.85h-5.3v-5.85H3.5v-5.3h5.85V3.5Z"
            fill="white"
          />
          <path
            d="M3.5 12h4.1l1.15-2.3 2.3 5.1 1.8-3.5 1.05 1.4h5.6"
            stroke="#0F766E"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>

      <span className="flex min-w-0 flex-col">
        <span
          className={`font-display text-[17px] font-extrabold leading-none tracking-tight ${
            onDark ? 'text-white' : 'text-slate-900 dark:text-white'
          }`}
        >
          FastMed
        </span>
        {!compact && (
          <span
            className={`mt-1 text-[9px] font-semibold uppercase leading-none tracking-[0.2em] ${
              onDark ? 'text-brand-200/75' : 'text-brand-700/80 dark:text-brand-300/80'
            }`}
          >
            Emergency Dispatch
          </span>
        )}
      </span>
    </div>
  );
};
