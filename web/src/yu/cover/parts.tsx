// The Yu cover-art parts library (Depot Board design §9.1 "Parts library").
// Faces, items and headwear are in Yu's 140 × 110 drawing units (faces in the
// screen x 38–102, y 40–68; items beside the body at x 0–26 or above the right
// hand; headwear on top). Backgrounds fill the 276 × 150 card. No text, no
// play button, no YouTube red: the art never imitates a video frame.
import type { ReactNode } from 'react'
import { INK } from '../palette'
import type { BackgroundId, Expression, Headwear, Item, Palette } from './compose'

const eye = (x: number) => <rect x={x} y={47} width={8} height={12} rx={4} fill={INK} />
const arc = (d: string, w = 2.6) => <path d={d} stroke={INK} strokeWidth={w} fill="none" strokeLinecap="round" />
const blush = (o = 0.8) => (
  <>
    <circle cx={48} cy={60} r={3.5} fill="#ff9e9e" opacity={o} />
    <circle cx={92} cy={60} r={3.5} fill="#ff9e9e" opacity={o} />
  </>
)

export const expressionParts: Record<Expression, ReactNode> = {
  happy: <>{eye(54)}{eye(78)}{arc('M63 62 q7 6 14 0')}</>,
  grin: <>{arc('M53 55 q4.5 -7 9 0 M77 55 q4.5 -7 9 0')}<path d="M60 60 q10 10 20 0 z" fill={INK} />{blush()}</>,
  wink: <>{eye(54)}{arc('M77 54 q4.5 -5 9 0')}{arc('M62 62 q8 6 16 -1')}</>,
  cool: <><path d="M48 48 h44 M50 48 q0 9 8 9 q8 0 8 -9 M74 48 q0 9 8 9 q8 0 8 -9" fill={INK} stroke={INK} strokeWidth={2.2} />{arc('M64 63 q7 3 13 -2')}</>,
  surprised: <><circle cx={58} cy={52} r={5} fill={INK} /><circle cx={82} cy={52} r={5} fill={INK} /><ellipse cx={70} cy={63} rx={4} ry={4.5} fill={INK} /></>,
  singing: <>{arc('M53 53 q4.5 4 9 0 M77 53 q4.5 4 9 0')}<ellipse cx={70} cy={62} rx={5} ry={4.5} fill={INK} /></>,
  bliss: <>{arc('M53 54 q4.5 4 9 0 M77 54 q4.5 4 9 0')}{arc('M64 62 q6 4 12 0')}{blush(0.7)}</>,
  starry: (
    <>
      <path d="M58 46 l2 5 5 .5 -4 3 1.5 5 -4.5 -3 -4.5 3 1.5 -5 -4 -3 5 -.5z M82 46 l2 5 5 .5 -4 3 1.5 5 -4.5 -3 -4.5 3 1.5 -5 -4 -3 5 -.5z" fill="#f5a524" stroke={INK} strokeWidth={0.8} />
      {arc('M63 62 q7 6 14 0')}
    </>
  ),
  determined: <>{arc('M51 45 l11 4 M89 45 l-11 4')}<rect x={54} y={50} width={8} height={8} rx={3} fill={INK} /><rect x={78} y={50} width={8} height={8} rx={3} fill={INK} />{arc('M62 62 q8 5 16 0')}</>,
  cheeky: <>{eye(54)}{eye(78)}{arc('M62 61 q8 5 16 0')}<path d="M70 63 q0 6 4 6 q4 0 3 -6" fill="#ff7b8a" stroke={INK} strokeWidth={1} /></>,
}

const s = { stroke: INK, strokeWidth: 1 }
export const itemParts: Record<Item, ReactNode> = {
  sax: <><path d="M14 40 q2 22 -2 30 q-3 8 6 8 q7 0 6 -8 l-2 -6" stroke="#d4a017" strokeWidth={5} fill="none" strokeLinecap="round" /><path d="M14 40 l4 -6" stroke={INK} strokeWidth={2} /><circle cx={16} cy={58} r={1.4} fill={INK} /><circle cx={15} cy={64} r={1.4} fill={INK} /></>,
  trumpet: <><path d="M4 52 h18 M22 52 l8 -5 v10 z" stroke="#d4a017" strokeWidth={4} fill="#d4a017" /><rect x={9} y={46} width={3} height={6} fill="#d4a017" /><rect x={14} y={46} width={3} height={6} fill="#d4a017" /></>,
  mic: <><path d="M14 58 v20 M8 80 h12" stroke="#6b7280" strokeWidth={2.4} /><rect x={10} y={44} width={8} height={14} rx={4} fill="#9ca3af" {...s} /></>,
  vinyl: <><circle cx={13} cy={62} r={12} fill="#111827" {...s} /><circle cx={13} cy={62} r={8} fill="none" stroke="#374151" /><circle cx={13} cy={62} r={3.5} fill="#ef4444" /></>,
  mug: <><rect x={6} y={62} width={14} height={14} rx={2} fill="#e8d5b5" {...s} /><path d="M20 66 q5 0 5 4 q0 4 -5 4" stroke={INK} strokeWidth={1.4} fill="none" /><path d="M10 58 q-2 -4 1 -7 M15 58 q-2 -4 1 -7" stroke="#c9b79a" strokeWidth={1.4} fill="none" /></>,
  notebook: <><rect x={3} y={52} width={20} height={26} rx={2} fill="#60a5fa" {...s} /><path d="M7 52 v26" stroke="#1e3a8a" strokeWidth={1.5} /><path d="M10 60 h10 M10 65 h10 M10 70 h7" stroke="#dbeafe" strokeWidth={1.2} /></>,
  cat: <><path d="M4 78 q0 -14 10 -14 q10 0 10 14 z" fill="#4b5563" /><path d="M6 66 l2 -6 3 5 M22 66 l-2 -6 -3 5" fill="#4b5563" /><circle cx={11} cy={70} r={1.2} fill="#f5c518" /><circle cx={17} cy={70} r={1.2} fill="#f5c518" /><path d="M24 76 q8 -2 6 -10" stroke="#4b5563" strokeWidth={2.4} fill="none" /></>,
  plant: <><path d="M8 78 h12 l-2 -9 h-8 z" fill="#b45309" /><path d="M14 69 q-6 -8 -2 -14 M14 69 q6 -6 4 -14 M14 69 v-16" stroke="#2f8a4d" strokeWidth={2.4} fill="none" /></>,
  'disco-ball': <><path d="M122 0 v8" stroke="#9ca3af" strokeWidth={1.2} /><circle cx={122} cy={16} r={9} fill="#c9cdd3" {...s} /><path d="M113 16 h18 M122 7 v18 M115 11 h14 M115 21 h14" stroke="#8a8f98" strokeWidth={0.8} /></>,
  glowsticks: <><path d="M6 70 l8 -22" stroke="#7cfc9a" strokeWidth={3.4} strokeLinecap="round" /><path d="M14 72 l6 -24" stroke="#22d3ee" strokeWidth={3.4} strokeLinecap="round" /><path d="M1 72 l8 -22" stroke="#e879f9" strokeWidth={3.4} strokeLinecap="round" /></>,
  mixer: <><rect x={1} y={64} width={25} height={13} rx={2} fill="#1f2937" {...s} /><circle cx={7} cy={70.5} r={2.5} fill="#22d3ee" /><circle cx={20} cy={70.5} r={2.5} fill="#f472b6" /><path d="M13.5 66 v9" stroke="#9ca3af" strokeWidth={1.6} /></>,
  telescope: <><path d="M2 60 l22 -12 l3 5 l-22 12 z" fill="#6b7280" {...s} /><path d="M12 62 l-4 16 M12 62 l6 16" stroke="#4b5563" strokeWidth={1.6} /></>,
  crystal: <><path d="M13 44 l8 10 -8 22 -8 -22 z" fill="#a5f3fc" {...s} /><path d="M5 54 h16 M13 44 v32" stroke="#67e8f9" strokeWidth={0.8} /></>,
  star: <path d="M122 4 l3.5 7.5 8 1 -6 5.5 1.6 8 -7.1 -4 -7.1 4 1.6 -8 -6 -5.5 8 -1z" fill="#facc15" {...s} />,
  lantern: <><path d="M13 42 v4" stroke={INK} strokeWidth={1.5} /><rect x={6} y={46} width={14} height={20} rx={4} fill="#fde68a" {...s} /><path d="M6 52 h14 M6 60 h14" stroke="#f59e0b" strokeWidth={1} /></>,
  speaker: <><rect x={1} y={44} width={23} height={34} rx={3} fill="#1f2937" {...s} /><circle cx={12.5} cy={54} r={5} fill="#374151" stroke="#9ca3af" /><circle cx={12.5} cy={69} r={7} fill="#374151" stroke="#9ca3af" /><circle cx={12.5} cy={69} r={2.4} fill="#9ca3af" /></>,
  subwoofer: <><rect x={1} y={54} width={24} height={24} rx={3} fill="#111827" {...s} /><circle cx={13} cy={66} r={9} fill="#1f2937" stroke="#22d3ee" strokeWidth={1.5} /><circle cx={13} cy={66} r={3} fill="#22d3ee" /></>,
  headphones: <><path d="M4 66 q0 -18 10 -18 q10 0 10 18" stroke="#1f2937" strokeWidth={3} fill="none" /><rect x={1} y={62} width={7} height={12} rx={3} fill="#f472b6" {...s} /><rect x={20} y={62} width={7} height={12} rx={3} fill="#f472b6" {...s} /></>,
  'star-mic': <><path d="M14 58 v20" stroke="#9ca3af" strokeWidth={2.4} /><path d="M14 40 l3 6 6 1 -4.5 4 1 6 -5.5 -3 -5.5 3 1 -6 -4.5 -4 6 -1z" fill="#f5c518" {...s} /></>,
  'electric-guitar': <><path d="M4 76 l8 -10 l6 4 l-6 10 z" fill="#dc2626" {...s} /><path d="M14 68 l10 -28" stroke="#1f2937" strokeWidth={3} /></>,
  drumsticks: <><path d="M3 76 l16 -30 M10 78 l12 -32" stroke="#d6a868" strokeWidth={3} strokeLinecap="round" /><circle cx={19} cy={46} r={2} fill="#f5deb3" /><circle cx={22} cy={46} r={2} fill="#f5deb3" /></>,
  boombox: <><rect x={1} y={58} width={25} height={18} rx={3} fill="#374151" {...s} /><circle cx={8} cy={68} r={4.5} fill="#1f2937" stroke="#9ca3af" /><circle cx={19} cy={68} r={4.5} fill="#1f2937" stroke="#9ca3af" /><path d="M6 58 q7 -8 15 0" stroke="#9ca3af" strokeWidth={1.6} fill="none" /></>,
  'spray-can': <><rect x={7} y={52} width={11} height={24} rx={3} fill="#22c55e" {...s} /><rect x={10} y={47} width={5} height={5} fill="#9ca3af" {...s} /><path d="M18 48 q4 -2 6 -6 M19 50 q5 0 7 -3" stroke="#f472b6" strokeWidth={1.6} fill="none" /></>,
  violin: <><path d="M8 76 q-5 -6 0 -10 q-4 -5 1 -9 q5 -4 9 0 q5 4 1 9 q5 4 0 10 z" fill="#9a3412" {...s} /><path d="M13 57 l3 -16" stroke="#1f2937" strokeWidth={2} /><path d="M0 60 l26 -18" stroke="#c9b79a" strokeWidth={1.2} /></>,
  baton: <><path d="M4 74 l20 -30" stroke="#f8fafc" strokeWidth={2.2} strokeLinecap="round" /><circle cx={5} cy={73} r={2.6} fill="#7c2d12" /><path d="M20 40 q3 -3 6 0" stroke="#facc15" strokeWidth={1.4} fill="none" /></>,
  'sheet-music': <><rect x={2} y={48} width={22} height={28} rx={1.5} fill="#fffdf5" {...s} /><path d="M5 55 h16 M5 59 h16 M5 63 h16 M5 67 h16" stroke="#9ca3af" strokeWidth={0.8} /><circle cx={9} cy={63} r={1.8} fill={INK} /><circle cx={16} cy={59} r={1.8} fill={INK} /></>,
  note: <><path d="M14 66 v-20 l10 -3 v18" stroke={INK} strokeWidth={2.2} fill="none" /><circle cx={11} cy={66} r={3.4} fill={INK} /><circle cx={21} cy={64} r={3.4} fill={INK} /></>,
  'acoustic-guitar': <><path d="M6 76 q-6 -8 2 -12 q-2 -8 6 -8 q8 0 6 8 q8 4 2 12 z" fill="#b45309" {...s} /><path d="M14 58 l6 -22" stroke="#6b3d1a" strokeWidth={3} /><circle cx={14} cy={66} r={2.6} fill={INK} /></>,
  banjo: <><circle cx={12} cy={68} r={9} fill="#fef3c7" stroke="#92400e" strokeWidth={2} /><path d="M17 61 l7 -22" stroke="#6b3d1a" strokeWidth={2.6} /><path d="M8 68 h8" stroke="#92400e" strokeWidth={1} /></>,
  campfire: <><path d="M2 78 l20 -6 M2 72 l20 6" stroke="#6b3d1a" strokeWidth={3} /><path d="M12 52 q8 10 4 20 h-8 q-4 -10 4 -20z" fill="#ff8a1a" /><path d="M12 60 q4 6 2 12 h-4 q-2 -6 2 -12z" fill="#ffd166" /></>,
  synth: <><rect x={0} y={64} width={26} height={12} rx={2} fill="#1f2937" {...s} /><path d="M3 70 h20" stroke="#fff" strokeWidth={5} strokeDasharray="2 1" /><circle cx={6} cy={66.5} r={1} fill="#f472b6" /></>,
  laser: <><path d="M118 4 l-6 30 M128 6 l-2 30" stroke="#22d3ee" strokeWidth={1.6} opacity={0.9} /><rect x={114} y={0} width={16} height={6} rx={2} fill="#374151" /></>,
  balloon: <><ellipse cx={124} cy={14} rx={7} ry={9} fill="#f472b6" /><path d="M124 23 q-3 8 2 16" stroke="#9ca3af" strokeWidth={1} fill="none" /></>,
  gamepad: <><rect x={1} y={62} width={25} height={13} rx={6} fill="#4338ca" {...s} /><path d="M6 68.5 h6 M9 65.5 v6" stroke="#fff" strokeWidth={1.6} /><circle cx={19} cy={67} r={1.6} fill="#f472b6" /><circle cx={22} cy={70} r={1.6} fill="#22d3ee" /></>,
  'pixel-heart': <path d="M116 8 h4 v-2 h4 v2 h2 v4 h-2 v2 h-2 v2 h-2 v-2 h-2 v-2 h-2 v-4 z" fill="#ef4444" transform="translate(-50 -2) scale(1.4)" />,
  joystick: <><rect x={2} y={68} width={22} height={9} rx={2} fill="#111827" {...s} /><path d="M13 68 v-14" stroke="#9ca3af" strokeWidth={2.4} /><circle cx={13} cy={52} r={4} fill="#ef4444" {...s} /></>,
  parcel: <><rect x={3} y={62} width={20} height={16} rx={2} fill="#c8955a" {...s} /><path d="M13 62 v16" stroke="#8a5a2b" strokeWidth={2} /></>,
}

export const headwearParts: Record<Headwear, ReactNode> = {
  fedora: <><ellipse cx={70} cy={28} rx={26} ry={4} fill="#3f3f46" /><path d="M54 28 q2 -16 16 -16 q14 0 16 16 z" fill="#3f3f46" /><rect x={55} y={22} width={30} height={4} fill="#b91c1c" /></>,
  beret: <><ellipse cx={68} cy={26} rx={22} ry={7} fill="#1f2937" /><circle cx={68} cy={19} r={2} fill="#1f2937" /></>,
  shades: <><rect x={50} y={20} width={16} height={8} rx={3} fill={INK} /><rect x={74} y={20} width={16} height={8} rx={3} fill={INK} /><path d="M66 23 h8" stroke={INK} strokeWidth={2} /></>,
  headphones: <><path d="M32 40 q0 -32 38 -32 q38 0 38 32" stroke="#1f2937" strokeWidth={5} fill="none" /><rect x={26} y={34} width={10} height={16} rx={4} fill="#f472b6" {...s} /><rect x={104} y={34} width={10} height={16} rx={4} fill="#f472b6" {...s} /></>,
  beanie: <><path d="M44 30 q26 -32 52 0 z" fill="#2563eb" /><rect x={42} y={25} width={56} height={7} rx={3} fill="#93c5fd" /><circle cx={70} cy={9} r={4} fill="#93c5fd" /></>,
  cap: <><path d="M48 30 q22 -24 44 0 z" fill="#111827" /><path d="M88 28 h20 q2 3 -2 4 h-18 z" fill="#111827" /></>,
  crown: <path d="M50 30 l4 -14 8 8 8 -12 8 12 8 -8 4 14 z" fill="#f5c518" stroke="#b45309" strokeWidth={1} />,
  visor: <rect x={46} y={20} width={48} height={9} rx={4} fill="#22d3ee" opacity={0.85} />,
  'star-crown': <>{[52, 61, 70, 79, 88].map((x, i) => <path key={x} d={`M${x} ${i % 2 ? 14 : 10} l2 4.5 5 .5 -3.8 3.3 1.2 4.9 -4.4 -2.6 -4.4 2.6 1.2 -4.9 -3.8 -3.3 5 -.5z`} fill="#fde68a" stroke="#b45309" strokeWidth={0.6} />)}<path d="M50 29 q20 -6 40 0" stroke="#fde68a" strokeWidth={2} fill="none" /></>,
  bandana: <><path d="M42 30 q28 -14 56 0 v-6 q-28 -12 -56 0 z" fill="#dc2626" /><path d="M98 26 l10 4 -4 4" fill="#dc2626" /><circle cx={60} cy={25} r={1} fill="#fff" /><circle cx={78} cy={25} r={1} fill="#fff" /></>,
  'top-hat': <><rect x={56} y={6} width={28} height={22} fill="#111827" /><ellipse cx={70} cy={28} rx={22} ry={3.5} fill="#111827" /><rect x={56} y={22} width={28} height={3} fill="#7f1d1d" /></>,
  bow: <><path d="M70 22 l-12 -7 v14 z M70 22 l12 -7 v14 z" fill="#f472b6" /><circle cx={70} cy={22} r={3} fill="#db2777" /></>,
  'straw-hat': <><ellipse cx={70} cy={28} rx={28} ry={4.5} fill="#e9c46a" /><path d="M56 28 q2 -14 14 -14 q12 0 14 14 z" fill="#e9c46a" /><rect x={57} y={23} width={26} height={3} fill="#b45309" /></>,
  'cowboy-hat': <><path d="M40 26 q30 10 60 0 q-6 6 -30 7 q-24 -1 -30 -7z" fill="#92400e" /><path d="M56 26 q0 -16 7 -14 q7 3 7 0 q7 -3 7 0 q7 -2 7 14 z" fill="#a16207" /><rect x={56} y={22} width={28} height={2.5} fill="#451a03" /></>,
  'pixel-cap': <><path d="M48 30 h44 v-6 h-4 v-4 h-36 v4 h-4 z" fill="#16a34a" /><path d="M92 30 h12 v-4 h-12 z" fill="#16a34a" /></>,
}

const W = 276
const H = 150
const ground = (fill: string, y = 128) => <rect y={y} width={W} height={H - y} fill={fill} />
const fill = (c: string) => <rect width={W} height={H} fill={c} />
const dots = (n: number, c: string, r = 1.3, maxY = 110) =>
  Array.from({ length: n }, (_, i) => <circle key={i} cx={(i * 53) % W} cy={(i * 37) % maxY} r={r + (i % 3) * 0.5} fill={c} opacity={0.85} />)
const bricks = (c: string, o = 0.3) =>
  Array.from({ length: 13 }, (_, row) => <path key={row} d={`M0 ${row * 12} h${W} ${Array.from({ length: 12 }, (_, i) => `M${i * 24 + (row % 2) * 12} ${row * 12} v12`).join(' ')}`} stroke={c} strokeWidth={1} opacity={o} />)
const beams = (cs: string[], o = 0.22) => [50, 138, 226].map((x, i) => <path key={x} d={`M${x} 0 l-34 ${H} h68 z`} fill={cs[i % cs.length]} opacity={o} />)
const crowd = (y = 146) => Array.from({ length: 13 }, (_, i) => <circle key={i} cx={i * 22 + 6} cy={y} r={12} fill="#0b0b10" />)

export const backgroundParts: Record<BackgroundId, (p: Palette) => ReactNode> = {
  // Jazz
  'smoky-bar': (p) => <>{fill(p[0])}<path d="M200 0 l-70 150 h120 z" fill="#fde68a" opacity={0.16} /><path d="M30 60 q20 -10 10 -25 q-10 -15 10 -30 M240 80 q-16 -12 -4 -26" stroke="#fff" strokeWidth={3} fill="none" opacity={0.15} />{ground(p[1], 124)}<rect x={190} y={104} width={70} height={6} fill={p[2]} opacity={0.6} /></>,
  'night-street': (p) => <>{fill(p[0])}{dots(10, '#fff', 0.8, 50)}<rect x={0} y={60} width={46} height={70} fill={p[1]} /><rect x={222} y={50} width={54} height={80} fill={p[1]} />{[10, 26, 232, 252].map((x) => <rect key={x} x={x} y={72} width={8} height={10} fill={p[2]} opacity={0.8} />)}<path d="M200 128 v-70 q0 -8 10 -8" stroke="#6b7280" strokeWidth={3} fill="none" /><circle cx={212} cy={52} r={5} fill="#fde68a" />{ground('#1f2937')}</>,
  'brick-stage': (p) => <>{fill(p[1])}{bricks('#000', 0.35)}<ellipse cx={138} cy={140} rx={120} ry={18} fill={p[2]} opacity={0.35} />{ground(p[0], 132)}</>,
  // Lo-fi
  'rainy-window': (p) => <>{fill(p[0])}<rect x={170} y={14} width={90} height={80} rx={4} fill={p[1]} stroke="#2b1a05" strokeWidth={4} /><path d="M215 14 v80 M170 54 h90" stroke="#2b1a05" strokeWidth={3} />{Array.from({ length: 9 }, (_, i) => <path key={i} d={`M${178 + i * 9} ${20 + ((i * 13) % 40)} l-3 12`} stroke="#bfdbfe" strokeWidth={1.4} opacity={0.8} />)}{ground(p[2], 118)}</>,
  'desk-lamp': (p) => <>{fill(p[0])}<path d="M40 118 l10 -40 h12 l10 40" fill="#fde68a" opacity={0.25} /><path d="M56 78 l-12 -30 l20 -10" stroke="#9ca3af" strokeWidth={3} fill="none" /><path d="M58 34 l14 6 -6 10 z" fill="#f59e0b" />{ground(p[2], 118)}<rect x={200} y={96} width={40} height={22} fill={p[1]} opacity={0.6} /></>,
  'rooftop-dusk': (p) => <>{fill(p[1])}<circle cx={60} cy={92} r={30} fill="#fda4af" opacity={0.7} />{[0, 40, 90, 190, 230].map((x, i) => <rect key={x} x={x} y={80 - (i % 3) * 14} width={36} height={70} fill={p[0]} />)}{ground(p[2], 122)}</>,
  // House
  'disco-floor': (p) => <>{fill(p[0])}{Array.from({ length: 10 }, (_, i) => <rect key={i} x={i * 28} y={118} width={28} height={32} fill={i % 2 ? p[1] : p[2]} opacity={0.6} />)}{dots(8, p[2], 1.5, 90)}</>,
  'light-beams': (p) => <>{fill(p[0])}{Array.from({ length: 8 }, (_, i) => <path key={i} d={`M138 0 L${i * 40 - 20} 150`} stroke={i % 2 ? p[1] : p[2]} strokeWidth={10} opacity={0.25} />)}</>,
  'club-ceiling': (p) => <>{fill(p[0])}<rect width={W} height={22} fill="#111827" />{Array.from({ length: 9 }, (_, i) => <circle key={i} cx={16 + i * 31} cy={22} r={5} fill={i % 2 ? p[1] : p[2]} />)}{Array.from({ length: 9 }, (_, i) => <path key={i} d={`M${16 + i * 31} 22 l-10 128 h20 z`} fill={i % 2 ? p[1] : p[2]} opacity={0.1} />)}</>,
  // Ambient
  'star-field': (p) => <>{fill(p[0])}{dots(26, '#fff')}<path d="M-10 50 q140 -50 300 10" stroke={p[1]} strokeWidth={14} fill="none" opacity={0.3} /></>,
  'big-moon': (p) => <>{fill(p[0])}{dots(16, '#fff', 1, 120)}<circle cx={60} cy={40} r={26} fill={p[2]} /><circle cx={52} cy={34} r={4} fill="#000" opacity={0.08} /><circle cx={68} cy={48} r={6} fill="#000" opacity={0.08} /></>,
  aurora: (p) => <>{fill(p[0])}{dots(12, '#fff', 0.9, 60)}<path d="M0 60 q70 -40 140 0 t140 0" stroke={p[1]} strokeWidth={16} fill="none" opacity={0.45} /><path d="M0 80 q70 -30 140 0 t140 0" stroke={p[2]} strokeWidth={8} fill="none" opacity={0.3} />{ground('#0b1324', 130)}</>,
  // Drum & bass
  'speaker-wall': (p) => <>{fill(p[0])}{[8, 234].map((x) => <g key={x}><rect x={x} y={30} width={34} height={100} rx={3} fill="#111827" stroke="#374151" /><circle cx={x + 17} cy={55} r={10} fill="#1f2937" stroke={p[1]} strokeWidth={2} /><circle cx={x + 17} cy={95} r={14} fill="#1f2937" stroke={p[1]} strokeWidth={2} /></g>)}{[30, 55, 80, 105].map((r) => <circle key={r} cx={138} cy={80} r={r} stroke={p[2]} strokeWidth={2} fill="none" opacity={0.5 - r / 300} />)}</>,
  'laser-grid': (p) => <>{fill(p[0])}{Array.from({ length: 12 }, (_, i) => <path key={i} d={`M138 70 L${i * 26 - 10} 150`} stroke={p[1]} strokeWidth={1} opacity={0.7} />)}{[90, 108, 128].map((y) => <path key={y} d={`M0 ${y} h${W}`} stroke={p[1]} strokeWidth={1} opacity={0.6} />)}{[20, 60, 216, 256].map((x, i) => <path key={x} d={`M${x} 0 l${i < 2 ? 60 : -60} 70`} stroke={p[2]} strokeWidth={1.4} />)}</>,
  warehouse: (p) => <>{fill(p[0])}{[0, 1, 2, 3].map((i) => <path key={i} d={`M${i * 70} 0 v120`} stroke="#374151" strokeWidth={6} />)}<path d="M0 20 h276" stroke="#374151" strokeWidth={4} />{[40, 120, 200].map((x) => <rect key={x} x={x} y={30} width={40} height={20} fill={p[2]} opacity={0.15} />)}{ground('#111827', 124)}</>,
  // Live
  'stage-lights': (p) => <>{fill(p[0])}{beams([p[1], p[2]])}{ground('#111827', 132)}{[50, 138, 226].map((x) => <circle key={x} cx={x} cy={6} r={6} fill={p[1]} />)}</>,
  crowd: (p) => <>{fill(p[0])}{beams([p[1], p[2]], 0.18)}{crowd()}{Array.from({ length: 5 }, (_, i) => <path key={i} d={`M${30 + i * 55} 136 l4 -18`} stroke="#0b0b10" strokeWidth={4} strokeLinecap="round" />)}</>,
  'festival-tent': (p) => <>{fill(p[0])}{dots(10, '#fff', 0.8, 40)}<path d="M20 130 L138 30 L256 130 z" fill={p[1]} opacity={0.5} /><path d="M138 30 v100" stroke={p[2]} strokeWidth={2} /><path d="M20 36 q60 16 118 -6 q60 22 118 6" stroke={p[2]} strokeWidth={1} fill="none" />{ground('#14532d', 130)}</>,
  // Rock
  lightning: (p) => <>{fill(p[0])}<path d="M240 10 l-14 34 h12 l-16 36" stroke={p[1]} strokeWidth={4} fill="none" /><path d="M40 0 l-10 26 h9 l-12 26" stroke={p[1]} strokeWidth={3} fill="none" opacity={0.7} />{ground(p[2], 134)}</>,
  'amp-stack': (p) => <>{fill(p[0])}{[6, 230].map((x) => <g key={x}><rect x={x} y={60} width={40} height={70} fill="#111" stroke="#444" /><path d={`M${x + 4} 70 h32 M${x + 4} 78 h32`} stroke={p[1]} opacity={0.6} /></g>)}{ground(p[2], 130)}</>,
  spotlights: (p) => <>{fill(p[0])}<path d="M0 0 L120 150 h60 z" fill={p[1]} opacity={0.2} /><path d="M276 0 L100 150 h60 z" fill={p[2]} opacity={0.2} />{ground('#111827', 132)}</>,
  // Hip-hop
  graffiti: (p) => <>{fill(p[0])}{bricks('#000', 0.25)}<path d="M180 40 q20 -20 40 0 t40 0" stroke={p[1]} strokeWidth={10} fill="none" opacity={0.7} /><path d="M20 30 q30 20 60 -5" stroke={p[2]} strokeWidth={8} fill="none" opacity={0.6} />{ground('#6b7280', 130)}</>,
  'city-blocks': (p) => <>{fill(p[0])}{dots(8, '#fff', 0.8, 40)}{[0, 30, 64, 200, 236].map((x, i) => <rect key={x} x={x} y={50 + (i % 3) * 16} width={30} height={100} fill="#111827" />)}{[6, 70, 206, 242].map((x) => <rect key={x} x={x} y={70} width={6} height={6} fill={p[1]} />)}{ground('#1f2937', 132)}</>,
  'turntable-stage': (p) => <>{fill(p[0])}<rect x={180} y={96} width={80} height={34} rx={3} fill="#111827" /><circle cx={206} cy={108} r={10} fill="#1f2937" stroke={p[1]} /><circle cx={240} cy={108} r={10} fill="#1f2937" stroke={p[2]} />{ground('#0b0b10', 130)}</>,
  // Classical
  curtains: (p) => <>{fill(p[0])}{Array.from({ length: 11 }, (_, i) => <path key={i} d={`M${4 + i * 26} 0 q8 75 0 150`} stroke={p[1]} strokeWidth={10} fill="none" opacity={0.5} />)}{ground(p[2], 128)}</>,
  'concert-hall': (p) => <>{fill(p[0])}<path d="M0 40 q138 -50 276 0" stroke={p[2]} strokeWidth={3} fill="none" />{[40, 90, 140, 190, 240].map((x) => <rect key={x} x={x - 4} y={40} width={8} height={90} fill={p[1]} opacity={0.6} />)}{ground(p[2], 130)}</>,
  chandelier: (p) => <>{fill(p[0])}<path d="M138 0 v14" stroke={p[2]} strokeWidth={2} /><path d="M108 24 q30 14 60 0" stroke={p[2]} strokeWidth={3} fill="none" />{[108, 123, 138, 153, 168].map((x) => <circle key={x} cx={x} cy={26} r={3} fill="#fde68a" />)}<circle cx={138} cy={30} r={30} fill="#fde68a" opacity={0.12} />{ground(p[1], 130)}</>,
  // Folk
  'hills-night': (p) => <>{fill(p[0])}{dots(14, '#fff', 0.9, 60)}<circle cx={230} cy={24} r={9} fill="#fff3c4" /><path d="M0 110 q70 -40 140 0 t140 -10 v50 h-280 z" fill={p[1]} />{ground(p[2], 134)}</>,
  forest: (p) => <>{fill('#bae6fd')}{[0, 26, 52, 200, 226, 252].map((x) => <path key={x} d={`M${x} 130 l16 -50 16 50 z`} fill={p[1]} />)}<circle cx={160} cy={26} r={10} fill="#fde68a" />{ground(p[2], 128)}</>,
  cabin: (p) => <>{fill(p[0])}{dots(10, '#fff', 0.8, 50)}<rect x={200} y={90} width={56} height={40} fill="#7c2d12" /><path d="M194 92 l34 -26 34 26 z" fill="#451a03" /><rect x={212} y={102} width={10} height={10} fill="#fde68a" />{ground(p[2], 130)}</>,
  // Electronic
  'synth-sun': (p) => <>{fill(p[0])}<circle cx={138} cy={70} r={40} fill={p[1]} />{Array.from({ length: 5 }, (_, i) => <rect key={i} x={90} y={70 + i * 8} width={96} height={3} fill={p[0]} />)}<rect y={96} width={W} height={54} fill="#14062b" />{Array.from({ length: 12 }, (_, i) => <path key={i} d={`M138 96 L${i * 40 - 100} 150`} stroke={p[2]} strokeWidth={1} />)}{Array.from({ length: 5 }, (_, i) => <path key={i} d={`M0 ${100 + i * 10} h${W}`} stroke={p[2]} strokeWidth={1} />)}</>,
  'neon-grid': (p) => <>{fill(p[0])}{Array.from({ length: 14 }, (_, i) => <path key={i} d={`M${i * 21} 0 v${H}`} stroke={p[1]} strokeWidth={0.8} opacity={0.4} />)}{Array.from({ length: 8 }, (_, i) => <path key={i} d={`M0 ${i * 21} h${W}`} stroke={p[2]} strokeWidth={0.8} opacity={0.4} />)}</>,
  'neon-city': (p) => <>{fill(p[0])}{[0, 34, 70, 190, 228].map((x, i) => <rect key={x} x={x} y={46 + (i % 3) * 18} width={32} height={104} fill="#0f0a1e" stroke={i % 2 ? p[1] : p[2]} strokeWidth={1.5} />)}{ground('#0f0a1e', 132)}</>,
  // Pop
  'confetti-burst': (p) => <>{fill(p[0])}{Array.from({ length: 24 }, (_, i) => <rect key={i} x={(i * 41) % W} y={(i * 29) % 140} width={5} height={8} fill={i % 2 ? p[1] : p[2]} transform={`rotate(${i * 23} ${(i * 41) % W} ${(i * 29) % 140})`} />)}</>,
  hearts: (p) => <>{fill(p[0])}{Array.from({ length: 10 }, (_, i) => <path key={i} d={`M${(i * 61) % 260 + 8} ${(i * 37) % 110 + 10} q-6 -6 0 -10 q6 4 6 4 q0 0 6 -4 q6 4 0 10 l-6 6 z`} fill={i % 2 ? p[1] : p[2]} opacity={0.7} />)}</>,
  'pink-spotlight': (p) => <>{fill('#4a044e')}<path d="M138 0 L60 150 h156 z" fill={p[0]} opacity={0.35} />{dots(12, p[2], 1.2, 90)}{ground('#2e1065', 132)}</>,
  // Games
  'pixel-blocks': (p) => <>{fill(p[0])}{Array.from({ length: 13 }, (_, x) => Array.from({ length: 7 }, (_, y) => ((x + y) % 3 === 0 ? <rect key={`${x}-${y}`} x={x * 22} y={y * 22} width={11} height={11} fill={p[1]} opacity={0.18} /> : null)))}{ground(p[2], 128)}<path d="M0 128 h276" stroke="#000" strokeWidth={2} strokeDasharray="8 4" /></>,
  platformer: (p) => <>{fill('#7dd3fc')}<rect x={20} y={20} width={30} height={10} rx={5} fill="#fff" /><rect x={200} y={30} width={40} height={12} rx={6} fill="#fff" />{[30, 214].map((x) => <rect key={x} x={x} y={90} width={40} height={10} fill={p[2]} stroke="#000" />)}<rect x={232} y={60} width={12} height={12} fill="#facc15" stroke="#000" />{ground(p[1], 128)}</>,
  arcade: (p) => <>{fill(p[0])}{[8, 230].map((x) => <g key={x}><rect x={x} y={50} width={38} height={80} rx={3} fill="#1f2937" stroke={p[1]} strokeWidth={2} /><rect x={x + 5} y={58} width={28} height={22} fill={p[2]} opacity={0.6} /></g>)}{ground('#111827', 130)}</>,
  // Neutral
  depot: (p) => <>{fill(p[0])}<rect x={190} y={50} width={86} height={80} fill={p[1]} /><rect x={206} y={74} width={54} height={56} fill={p[2]} opacity={0.5} />{ground(p[1], 120)}</>,
  'parcel-shelf': (p) => <>{fill(p[0])}{ground(p[1], 112)}{[[14, 92], [40, 92], [24, 72], [226, 92], [240, 72]].map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width={26} height={20} rx={2} fill="#c8955a" stroke="#8a5a2b" />)}</>,
  'plain-sky': (p) => <>{fill(p[0])}<rect x={30} y={22} width={34} height={10} rx={5} fill="#fff" /><rect x={196} y={30} width={44} height={12} rx={6} fill="#fff" />{ground(p[1], 126)}</>,
}
