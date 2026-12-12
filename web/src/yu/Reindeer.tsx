import type { YuLook } from './prefs'

type ReindeerProps = {
  pose: 'parked' | 'hauling'
  look: YuLook
}

// The viewBox includes the left end of the reins, for joining to Yu.
export function Reindeer({ pose, look }: ReindeerProps) {
  const anchor = look === 'classic' ? 83 : 86
  // The hauling TV moves during its bump; begin within its body so both reins
  // remain joined throughout the motion, rather than just at rest.
  const pullingAnchor = look === 'tv-cart' ? 78 : anchor
  return (
    <svg viewBox="76 40 126 60" data-pose={pose} aria-hidden="true" focusable="false">
      {pose === 'hauling' ? (
        <path d={`M${pullingAnchor} 64L158 79M${pullingAnchor} 67L158 83`} stroke="#8b2725" strokeWidth="1.7" />
      ) : (
        <path d={`M${anchor} 65Q123 103 158 79`} stroke="#8b2725" strokeWidth="1.7" fill="none" />
      )}
      <g transform="translate(125 42) scale(.72)">
        <path
          d={pose === 'hauling'
            ? 'M34 60q-5 6-10 9m19-7q-2 7-5 11m22-11q3 6 2 11m8-13q4 5 9 2'
            : 'M34 60q-2 8-1 14m13-12v12m16-12q1 7 0 12m9-14q2 8 2 14'}
          fill="none" stroke="#895738" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"
        />
        <path d="M26 48q-7-2-7-7 6 1 9 4" fill="#f5dfbd" stroke="#71432d" strokeWidth="1.4" />
        <path d="M24 49q0-15 19-17 20-2 29 9 7 9 0 20-6 8-24 7-23 0-24-19Z" fill="#c99268" stroke="#71432d" strokeWidth="1.6" />
        <path d="M42 62q8 5 20 2 5-2 7-6-12 4-27 4Z" fill="#f5dfbd" />
        <g fill="#f7dfbd"><ellipse cx="47" cy="39" rx="2.2" ry="1.6" /><ellipse cx="54" cy="41" rx="2" ry="1.5" /><ellipse cx="60" cy="39" rx="1.8" ry="1.4" /></g>
        <path d="M63 45q1-14 8-20l14 4q4 13 1 23-4 9-13 8Z" fill="#c99268" stroke="#71432d" strokeWidth="1.6" />
        <path d="M69 22q-8-10-17-7 1 10 15 13m13-8q4-9 12-8 1 8-8 14" fill="#c99268" stroke="#71432d" strokeWidth="1.5" />
        <path d="M66 23q-6-6-10-5 2 5 9 7m17-3q4-6 7-6 0 5-5 8" fill="#f5dfbd" />
        <path d="M67 27q1-13 15-14 15-1 18 12 1 5 5 8 1 9-12 11-12 1-21-5-6-4-5-12Z" fill="#d4a37b" stroke="#71432d" strokeWidth="1.6" />
        <path d="M86 29q9-3 15 1l4 3q1 7-10 8-8 0-11-5-2-4 2-7Z" fill="#f8e6cc" />
        <ellipse cx="101" cy="32" rx="2.8" ry="2.1" fill="#42291d" /><ellipse cx="82" cy="27" rx="2.6" ry="3.8" fill="#2b1a05" /><circle cx="82.6" cy="25.7" r=".8" fill="#fff" />
        <path d="M90 36q3 3 6 0" fill="none" stroke="#71432d" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M75 15Q70 11 70 4m0 5-5-3m6 2 3-4M84 14Q89 10 89 4m0 5 5-3m-5 2-3-4" fill="none" stroke="#71432d" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M64 41q7 4 16 2M43 35q2 14 4 29" stroke="#c1121f" strokeWidth="4" fill="none" strokeLinecap="round" />
        <circle cx="74" cy="46" r="3.8" fill="#f2c447" stroke="#865913" strokeWidth="1" /><path d="M71.5 46h5" stroke="#865913" strokeWidth=".8" />
        <path d="M28 46q-5-7 1-11l-2-5h11l-2 5q8 4 8 12 0 9-8 10-8 1-8-11Z" fill="#9e3027" stroke="#592a20" strokeWidth="1.4" />
        <path d="M28 34h10" stroke="#e2bd78" strokeWidth="2" /><path d="M30 30l-2-4h9l-2 4" fill="#d7b46c" />
        <rect x="31" y="41" width="8" height="8" fill="#eecb89" /><path d="M35 41v8m-4-4h8" stroke="#9e3027" strokeWidth="1.2" />
      </g>
    </svg>
  )
}
