/* Illustrated machine cards: inline-SVG washer & dryer in flat orange style.
   The body stays orange in every state — status is shown only by the
   dot + text row in MachineCard, never by recolouring the machine. */

import { useId } from 'react';

export default function MachineImage({ type = 'washer', status = 'available', size = 132 }) {
  const uid = useId();
  const spinning = status === 'in_use';
  const isWasher = type === 'washer';
  const w = size;
  const h = size * 1.18;

  // shared palette (flat, modern)
  const BODY = '#F57C00';
  const BODY_LIGHT = '#FFA040';
  const BODY_DARK = '#E65100';
  const RIM = '#CFD8DC';
  const GLASS = '#37474F';
  const GLASS_LIGHT = '#546E7A';
  const PANEL = '#E65100';
  const DISPLAY = '#263238';

  return (
    <svg viewBox="0 0 100 118" width={w} height={h} role="img"
      aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={`${uid}-porthole`}>
          <circle cx="50" cy="66" r={isWasher ? 26 : 22} />
        </clipPath>
        <linearGradient id={`${uid}-glass`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={GLASS_LIGHT} />
          <stop offset="1" stopColor={GLASS} />
        </linearGradient>
      </defs>

      {/* feet */}
      <rect x="14" y="110" width="12" height="6" rx="2" fill={BODY_DARK} />
      <rect x="74" y="110" width="12" height="6" rx="2" fill={BODY_DARK} />

      {/* body */}
      <rect x="8" y="4" width="84" height="106" rx="10" fill={BODY} />
      <rect x="8" y="4" width="84" height="106" rx="10" fill="none" stroke={BODY_DARK} strokeWidth="2" />
      <rect x="14" y="8" width="10" height="98" rx="5" fill={BODY_LIGHT} opacity="0.55" />

      {/* control panel */}
      <rect x="14" y="10" width="72" height="16" rx="4" fill={BODY_DARK} opacity="0.35" />
      {/* display window */}
      <rect x="18" y="13" width="18" height="10" rx="2" fill={DISPLAY} />
      <rect x="20" y="15" width="8" height="2.5" rx="1" fill="#80DEEA" opacity="0.9" />
      {/* dial */}
      <circle cx="52" cy="18" r="5.2" fill={RIM} />
      <circle cx="52" cy="18" r="5.2" fill="none" stroke={BODY_DARK} strokeWidth="1" />
      <line x1="52" y1="18" x2="55" y2="14.5" stroke={GLASS} strokeWidth="1.8" strokeLinecap="round" />
      {/* two small buttons */}
      <circle cx="64" cy="16" r="2" fill={RIM} />
      <circle cx="64" cy="21" r="2" fill={RIM} />
      {isWasher ? (
        /* detergent drawer */
        <rect x="72" y="13" width="12" height="9" rx="1.5" fill={RIM} stroke={BODY_DARK} strokeWidth="0.8" />
      ) : (
        /* heat/vent lines + lint slot (dryer) */
        <>
          <line x1="72" y1="14" x2="83" y2="14" stroke={RIM} strokeWidth="1.6" strokeLinecap="round" />
          <line x1="72" y1="17.5" x2="83" y2="17.5" stroke={RIM} strokeWidth="1.6" strokeLinecap="round" />
          <rect x="72" y="20.5" width="11" height="2.6" rx="1" fill={BODY_DARK} />
        </>
      )}

      {/* porthole */}
      <circle cx="50" cy="66" r={isWasher ? 28 : 24} fill={RIM} stroke={BODY_DARK} strokeWidth="2" />
      <circle cx="50" cy="66" r={isWasher ? 26 : 22} fill={`url(#${uid}-glass)`} />

      {/* drum contents (clothes tumbling) */}
      <g clipPath={`url(#${uid}-porthole)`}>
        <g
          style={spinning ? {
            transformOrigin: '50px 66px',
            animation: 'ukm-drum 2.4s linear infinite',
          } : undefined}
        >
          <circle cx="50" cy="66" r={isWasher ? 26 : 22} fill="#4E7A8C" opacity="0.35" />
          {/* clothes blobs */}
          <path d="M36 72 q6 -12 14 -6 q8 -12 16 -2 q6 8 -4 12 q-12 6 -20 0 q-8 -2 -6 -4z"
            fill="#8FD3E8" opacity="0.85" />
          <path d="M40 80 q10 -10 20 -4 q6 6 -2 8 q-12 4 -16 0 q-4 -2 -2 -4z"
            fill="#B39DDB" opacity="0.75" />
          <circle cx="44" cy="60" r="4" fill="#FFF176" opacity="0.7" />
          <circle cx="58" cy="68" r="3.2" fill="#FFAB91" opacity="0.7" />
        </g>
        {/* water fill for washer when running */}
        {isWasher && spinning && (
          <rect x="22" y="78" width="56" height="14" fill="#64B5F6" opacity="0.4" />
        )}
      </g>

      {/* glass shine */}
      <ellipse cx="42" cy="56" rx="8" ry="4.5" fill="#FFFFFF" opacity="0.35"
        transform={`rotate(-25 42 56)`} />

      {/* handle */}
      <rect x={isWasher ? 76 : 72} y="60" width="4" height="12" rx="2" fill={RIM} />

      <style>{`
        @keyframes ukm-drum { to { transform: rotate(360deg); } }
        @media (prefers-reduced-motion: reduce) {
          g[style*="ukm-drum"], g { animation: none !important; }
        }
      `}</style>
    </svg>
  );
}
