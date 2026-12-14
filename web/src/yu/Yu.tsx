// Yu (Depot Board design §6.0, §6.1, §14): one SVG with independent body,
// face (mood), outfit (calendar) and prop (page) layers. The body is the TV on
// a rolling cart (default) or the Classic van; both share every other layer.
// Purely decorative: always aria-hidden. Outfits and props never cover eyes
// or mouth.
import type { ReactNode } from 'react'
import type { Outfit, StageOutfit } from './calendar'
import type { Flourish } from './flourish'
import type { Mood } from './mood'
import { EXTRA, INK, WITCH } from './palette'
import { useYuPrefs, type MotionLevel, type YuLook } from './prefs'
import type { SkyState } from './sky'
import './yu.css'

import type { YuProp } from './stageLayout'
export type { YuProp }

export interface YuProps {
  mood: Mood
  outfit?: StageOutfit | null
  prop?: YuProp | null
  // Rendered width in CSS px; height follows the 140 × 110 drawing.
  size?: number
  motion?: MotionLevel
  // The sky actually shown behind Yu (the clock's or a Settings preview).
  // Night: headlights on and a slightly dimmer body; never closes the eyes.
  sky?: SkyState
  // Christmas string lights on the roof (dusk and night).
  roofLights?: boolean
  // Lively's idle flourish in progress (§8), if any.
  flourish?: Flourish | null
  // The chosen look; defaults to this browser's "Yu's look" setting.
  look?: YuLook
}

const DAY: SkyState = { sky: 'day', lightNight: false }

function bodyColours(mood: Mood, night: boolean) {
  if (mood === 'offline') return { body: '#a39d94', bumper: '#857f77', face: '#f1eee9' }
  // Ill (§6.2, 2026-12-11): paler, still recognisably orange, a faint green face.
  if (mood === 'ill') return night ? { body: '#dc935c', bumper: '#c27a45', face: '#e4eedb' } : { body: '#f2a66e', bumper: '#d98b52', face: '#eef6e4' }
  return night
    ? { body: '#f06c14', bumper: '#c9560a', face: '#fff6ee' }
    : { body: '#ff7a1a', bumper: '#d85f05', face: '#ffffff' }
}

function Face({ mood }: { mood: Mood }) {
  switch (mood) {
    case 'offline':
      return (
        <g data-face="offline" stroke={INK} strokeWidth={3} strokeLinecap="round" fill="none">
          <path d="M53 48 l9 9 M62 48 l-9 9 M77 48 l9 9 M86 48 l-9 9" />
          <path d="M64 64 h12" strokeWidth={2.5} />
        </g>
      )
    case 'needs-you':
      return (
        <g data-face="needs-you">
          <path d="M51 46 L62 41 M89 46 L78 41" stroke={INK} strokeWidth={2.5} strokeLinecap="round" />
          <circle cx={58} cy={53} r={5} fill={INK} />
          <circle cx={82} cy={53} r={5} fill={INK} />
          <circle cx={59.5} cy={51.5} r={1.5} fill="#fff" />
          <circle cx={83.5} cy={51.5} r={1.5} fill="#fff" />
          <path d="M63 64 q3.5 -3 7 0 q3.5 3 7 0" stroke={INK} strokeWidth={2.5} fill="none" strokeLinecap="round" />
          <path d="M100 38 q-5 8 0 10 q5 -2 0 -10z" fill="#7cc4ff" stroke="#3b82c4" strokeWidth={1} />
        </g>
      )
    case 'stuck':
      return (
        <g data-face="stuck" transform="rotate(-6 70 56)">
          <circle cx={58} cy={53} r={4.5} fill={INK} />
          <path d="M77 53 h10" stroke={INK} strokeWidth={3} strokeLinecap="round" />
          <path d="M64 65 l12 -2" stroke={INK} strokeWidth={2.5} strokeLinecap="round" />
        </g>
      )
    case 'hauling':
      return (
        <g data-face="hauling">
          <path d="M51 45 l11 4 M89 45 l-11 4" stroke={INK} strokeWidth={2.5} strokeLinecap="round" />
          <rect x={54} y={50} width={8} height={8} rx={3} fill={INK} />
          <rect x={78} y={50} width={8} height={8} rx={3} fill={INK} />
          <path d="M62 62 q8 6 16 0" stroke={INK} strokeWidth={2.5} fill="none" strokeLinecap="round" />
        </g>
      )
    case 'out-of-fuel':
      return (
        <g data-face="out-of-fuel" stroke={INK} strokeWidth={2.5} fill="none" strokeLinecap="round">
          <path d="M53 53 q4.5 4 9 0 M77 53 q4.5 4 9 0" />
          <path d="M66 64 q4 2 8 0" />
        </g>
      )
    case 'ill':
      // Droopy half-closed eyes (outer ends lower), a small wavy mouth, green
      // cheeks. The eyes don't blink.
      return (
        <g data-face="ill">
          <path d="M54 53 a4 4 0 0 0 8 0z M78 53 a4 4 0 0 0 8 0z" fill={INK} />
          <path d="M52 54 L63 51 M77 51 L88 54" stroke={INK} strokeWidth={2.5} strokeLinecap="round" />
          <ellipse cx={48} cy={61} rx={4} ry={2.6} fill="#a8d58a" opacity={0.8} />
          <ellipse cx={92} cy={61} rx={4} ry={2.6} fill="#a8d58a" opacity={0.8} />
          <path d="M63 64 q1.75 -2 3.5 0 t3.5 0 t3.5 0 t3.5 0" stroke={INK} strokeWidth={2.2} fill="none" strokeLinecap="round" />
        </g>
      )
    case 'proud':
      return (
        <g data-face="proud">
          <path d="M53 55 q4.5 -7 9 0 M77 55 q4.5 -7 9 0" stroke={INK} strokeWidth={2.5} fill="none" strokeLinecap="round" />
          <circle cx={48} cy={60} r={3.5} fill="#ff9e9e" opacity={0.8} />
          <circle cx={92} cy={60} r={3.5} fill="#ff9e9e" opacity={0.8} />
          <path d="M62 61 q8 7 16 0" stroke={INK} strokeWidth={2.5} fill="none" strokeLinecap="round" />
        </g>
      )
    case 'ready':
      return (
        <g data-face="ready">
          <rect className="yu-blink" x={54} y={47} width={8} height={12} rx={4} fill={INK} />
          <rect className="yu-blink" x={78} y={47} width={8} height={12} rx={4} fill={INK} />
          <path d="M64 63 q6 4 12 0" stroke={INK} strokeWidth={2.5} fill="none" strokeLinecap="round" />
        </g>
      )
  }
}

// "z z" and "?" (§6.4, revised 2026-12-11): a light fill over an ink outline
// painted under it, so the glyph reads anywhere on every sky.
const outlined = {
  fill: EXTRA.fill,
  stroke: EXTRA.outline,
  strokeWidth: EXTRA.outlineWidth,
  paintOrder: 'stroke',
  strokeLinejoin: 'round',
} as const

// Decorations floating around Yu that belong to the mood.
function MoodExtras({ mood }: { mood: Mood }) {
  switch (mood) {
    case 'out-of-fuel':
      return (
        <g className="yu-float" data-extra-mood="zz" {...outlined} fontFamily="ui-rounded, system-ui" fontWeight={800}>
          <text x={110} y={26} fontSize={12}>z</text>
          <text x={120} y={14} fontSize={9}>z</text>
        </g>
      )
    case 'stuck':
      return (
        <text className="yu-bob" data-extra-mood="question" x={116} y={26} fontSize={18} fontWeight={800} {...outlined} fontFamily="ui-rounded, system-ui">
          ?
        </text>
      )
    case 'ill':
      // Beside Yu at the upper right, outside the body: no outfit covers it.
      // It doesn't move.
      return (
        <g data-extra-mood="thermometer" transform="rotate(20 121 20)">
          <rect x={118} y={4} width={6} height={22} rx={3} fill="#fff" stroke={INK} strokeWidth={1.5} />
          <rect x={120} y={12} width={2} height={14} fill="#e5484d" />
          <circle cx={121} cy={28} r={4.5} fill="#e5484d" stroke={INK} strokeWidth={1.5} />
        </g>
      )
    case 'proud':
      return (
        <g fill="#ffc83d">
          <path className="yu-twinkle" d="M16 26 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z" />
          <path className="yu-twinkle yu-delay" d="M124 20 l1.6 4 4 1.6 -4 1.6 -1.6 4 -1.6 -4 -4 -1.6 4 -1.6z" />
        </g>
      )
    case 'hauling':
      return (
        // Low behind Yu; the prop layer (the workshop's toolbox) is drawn in
        // front of it (§7 workshop props).
        <g className="yu-speed" stroke="#c9b79a" strokeWidth={3} strokeLinecap="round">
          <path d="M6 88 h12 M2 94 h16 M6 100 h12" />
        </g>
      )
    default:
      return null
  }
}

// Lucia day crown (§6.4 "Holiday outfits"): five candles in a lingonberry
// wreath. Each flame flickers on its own; the halos never pulse.
const LUCIA_CANDLES = [44, 57, 70, 83, 96]

// Halloween witch hat (§6.4, revised 2026-12-11): on every sky a light rim
// over a dark edge, the edges drawn first, on brim, cone and the bent tip.
const CONE = 'M52 29 Q60 16 60 6 Q70 14 84 29 Z'
const TIP = 'M60 6 q-4 -5 -12 -2 q-3 1 -2 4'
function WitchHat() {
  return (
    <g data-outfit="halloween">
      <path data-rim-edge d={CONE} fill="none" stroke={WITCH.edge} strokeWidth={5.8} strokeLinejoin="round" />
      <ellipse data-rim-edge cx={68} cy={31} rx={33} ry={4.5} fill="none" stroke={WITCH.edge} strokeWidth={5.8} />
      <g className="yu-witch-tip">
        <path data-rim-edge d={TIP} stroke={WITCH.edge} strokeWidth={7.5} fill="none" strokeLinecap="round" />
      </g>
      <path data-rim d={CONE} fill={WITCH.fill} stroke={WITCH.rim} strokeWidth={1.8} strokeLinejoin="round" />
      <g className="yu-witch-tip">
        <path d={TIP} stroke={WITCH.fill} strokeWidth={4} fill="none" strokeLinecap="round" />
        <path data-rim d={TIP} stroke={WITCH.rim} strokeWidth={1} fill="none" strokeLinecap="round" />
        <circle cx={46} cy={8} r={2} fill="#ffd166" />
      </g>
      <path d="M55 25 Q68 22 82 25 L83 28.5 Q68 25.5 54 28.5 Z" fill="#f28c1a" />
      <rect x={65} y={23.5} width={6} height={5} rx={1} fill="none" stroke="#ffd166" strokeWidth={1.5} />
      <ellipse data-rim cx={68} cy={31} rx={33} ry={4.5} fill={WITCH.fill} stroke={WITCH.rim} strokeWidth={1.8} />
      <path d="M73 14 l1 2.2 2.3 .3 -1.7 1.6 .4 2.3 -2 -1.1 -2 1.1 .4 -2.3 -1.7 -1.6 2.3 -.3z" fill="#ffd166" />
    </g>
  )
}

const outfitLayers: Record<Exclude<Outfit, 'halloween'>, ReactNode> = {
  lucia: (
    <g data-outfit="lucia">
      <path d="M33 31 q36 -10.5 72 0" stroke="#2f6b3a" strokeWidth={5} fill="none" strokeLinecap="round" />
      <path d="M38 29 l-4 -3 M50 26 l-3 -4 M62 24.5 l-2 -4 M78 24.5 l2 -4 M90 26 l3 -4 M102 29 l4 -3" stroke="#3f8a4d" strokeWidth={3} strokeLinecap="round" />
      <circle cx={44} cy={29} r={1.8} fill="#c1121f" />
      <circle cx={68} cy={26} r={1.8} fill="#c1121f" />
      <circle cx={96} cy={28} r={1.8} fill="#c1121f" />
      {LUCIA_CANDLES.map((x) => (
        <g key={x}>
          <rect x={x - 2.5} y={12} width={5} height={15} rx={1.5} fill="#fffdf5" stroke="#d9cfae" strokeWidth={0.8} />
          <path d={`M${x} 11 v-1.5`} stroke={INK} strokeWidth={0.8} />
          <circle className="yu-halo" cx={x} cy={6} r={5} fill="#ffd166" opacity={0.25} />
          <g className="yu-flame-candle">
            <path d={`M${x} 2 q4 5 0 8 q-4 -3 0 -8z`} fill="#ffb703" />
            <path d={`M${x} 5 q2 3 0 4.5 q-2 -1.5 0 -4.5z`} fill="#fff3b0" />
          </g>
        </g>
      ))}
      <rect x={24} y={72} width={92} height={9} rx={4} fill="#fffdf5" stroke="#e5dcc0" strokeWidth={0.8} />
      <path d="M24 75 L116 79" stroke="#c1121f" strokeWidth={5} />
      <path d="M104 78 l-7 -5 v10z M104 78 l7 -5 v10z" fill="#c1121f" />
      <g className="yu-lucia-tails">
        <path d="M105 80 l3 10 M106 79 l7 8" stroke="#c1121f" strokeWidth={2.5} strokeLinecap="round" />
      </g>
      <circle cx={104} cy={78} r={2} fill="#8f0d18" />
    </g>
  ),
  christmas: (
    <g data-outfit="christmas">
      <path d="M30 34 L74 2 L92 30 Z" fill="#d62828" />
      <g className="yu-pom">
        <path d="M74 2 q20 -2 26 16" stroke="#d62828" strokeWidth={10} fill="none" strokeLinecap="round" />
        <circle cx={101} cy={20} r={7} fill="#fff" />
      </g>
      <rect x={26} y={26} width={70} height={10} rx={5} fill="#fff" transform="rotate(-8 60 30)" />
      <rect x={24} y={72} width={92} height={9} rx={4} fill="#1f7a4d" />
      <rect x={40} y={72} width={8} height={9} fill="#d62828" />
      <rect x={62} y={72} width={8} height={9} fill="#d62828" />
      <rect x={84} y={72} width={8} height={9} fill="#d62828" />
    </g>
  ),
  'new-year': (
    <g data-outfit="new-year">
      <path d="M56 31 L70 2 L84 31 Z" fill="#7c3aed" />
      <path d="M60 23 L80 23 M64 14 L76 14" stroke="#ffd166" strokeWidth={3} />
      <circle cx={70} cy={3} r={4} fill="#ffd166" />
    </g>
  ),
  'deep-winter': (
    <g data-outfit="deep-winter">
      <path d="M36 33 q34 -36 68 0 Z" fill="#2f6db5" />
      <rect x={34} y={27} width={72} height={8} rx={4} fill="#e8eef7" />
      <circle cx={70} cy={6} r={6} fill="#e8eef7" />
    </g>
  ),
  spring: (
    <g data-outfit="spring">
      <g className="yu-soft-bob">
      <path d="M92 30 v-8" stroke="#2f8a4d" strokeWidth={2} />
      {[0, 72, 144, 216, 288].map((a) => (
        <circle key={a} cx={92 + 5 * Math.cos((a * Math.PI) / 180)} cy={18 + 5 * Math.sin((a * Math.PI) / 180)} r={4} fill="#ff9ecf" />
      ))}
      <circle cx={92} cy={18} r={3} fill="#ffd166" />
      </g>
    </g>
  ),
  easter: (
    <g data-outfit="easter">
      <rect x={24} y={72} width={92} height={9} rx={4} fill="#f5c518" />
      <g className="yu-soft-bob">
        <circle cx={80} cy={23} r={8} fill="#ffe14d" />
        <circle cx={87} cy={14} r={5} fill="#ffe14d" />
        <path d="M91 14 l4 1.5 -4 1.5z" fill="#ff8c1a" />
        <circle cx={88} cy={13} r={1} fill={INK} />
      </g>
    </g>
  ),
  may17: (
    <g data-outfit="may17">
      <path d="M36 31 V4" stroke="#6b3d1a" strokeWidth={2} />
      <g className="yu-flag">
        <rect x={37} y={4} width={24} height={16} fill="#ba0c2f" />
        <path d="M37 12 h24 M45 4 v16" stroke="#fff" strokeWidth={4} />
        <path d="M37 12 h24 M45 4 v16" stroke="#00205b" strokeWidth={2} />
      </g>
      <path d="M100 76 l-6 -4 v8z M100 76 l6 -4 v8z" fill="#ba0c2f" stroke="#fff" strokeWidth={1} />
      <circle cx={100} cy={76} r={2} fill="#00205b" />
    </g>
  ),
  summer: (
    <g data-outfit="summer">
      <rect x={50} y={20} width={16} height={10} rx={4} fill={INK} />
      <rect x={74} y={20} width={16} height={10} rx={4} fill={INK} />
      <path d="M66 24 h8" stroke={INK} strokeWidth={2} />
    </g>
  ),
  midsummer: (
    <g data-outfit="midsummer">
      <path d="M34 31 q36 -10 72 0" stroke="#2f8a4d" strokeWidth={3} fill="none" />
      {[
        [40, 28, '#ff9ecf'],
        [55, 25, '#ffd166'],
        [70, 24, '#fff'],
        [85, 25, '#7cc4ff'],
        [100, 28, '#ff9ecf'],
      ].map(([x, y, c]) => (
        <circle key={String(x)} cx={Number(x)} cy={Number(y)} r={4} fill={String(c)} />
      ))}
    </g>
  ),
  autumn: (
    <g data-outfit="autumn">
      <rect x={24} y={72} width={92} height={9} rx={4} fill="#b5452a" />
      <path d="M44 72 v9 M58 72 v9 M72 72 v9 M86 72 v9" stroke="#e0a43a" strokeWidth={3} />
      <rect className="yu-scarf-end" x={106} y={76} width={8} height={20} rx={2} fill="#b5452a" />
    </g>
  ),
}

// Draw the coat under the screen and controls so Yu's face and identity remain
// legible while the suit covers the body, as in the approved study.
function SantaCoat() {
  return (
    <g data-santa-coat>
      <path d="M28 38 Q28 30 40 30 H100 Q112 30 112 38 V67 Q112 74 105 75 H35 Q28 74 28 67 Z" fill="#c1121f" />
      <path d="M34 37 H106 M31 70 H109" stroke="#fffaf2" strokeWidth={4} />
      <path d="M31 74 H109" stroke="#2b1a05" strokeWidth={4} />
      <rect x={64} y={70} width={12} height={8} rx={1} fill="#f5c44b" stroke="#2b1a05" />
      <rect x={67} y={72} width={6} height={4} fill="#2b1a05" />
    </g>
  )
}

function SantaHat() {
  return (
    <g data-outfit="santa" data-santa-hat>
      <path d="M30 34 L72 7 L92 30 Z" fill="#d62828" />
      <g className="yu-pom">
        <path d="M72 7 Q91 5 98 19" stroke="#d62828" strokeWidth={10} fill="none" strokeLinecap="round" />
        <circle cx={100} cy={21} r={7} fill="#fff" />
      </g>
      <rect x={26} y={26} width={70} height={10} rx={5} fill="#fff" transform="rotate(-8 60 30)" />
    </g>
  )
}

function RoofLights() {
  return (
    <g data-roof-lights>
      <path d="M30 32 q15 8 30 0 q15 8 30 0 q12 6 22 2" stroke={INK} strokeWidth={1} fill="none" />
      <circle className="yu-bulb" cx={40} cy={36} r={2.6} fill="#ffd166" />
      <circle className="yu-bulb yu-delay" cx={60} cy={33} r={2.6} fill="#ff6b6b" />
      <circle className="yu-bulb" cx={78} cy={36} r={2.6} fill="#7cc4ff" />
      <circle className="yu-bulb yu-delay" cx={100} cy={34} r={2.6} fill="#a7f3a0" />
    </g>
  )
}

// The workshop's wrench (§7 workshop props), held upright at Yu's left.
// .yu-wrench turns about the ring in Lively's wrench-turn flourish.
function Wrench() {
  return (
    <g className="yu-wrench">
      <path d="M9.5 72 L18 52 M14.2 43.2 a6.2 6.2 0 1 0 9.2 6.6" stroke={INK} strokeWidth={6.2} fill="none" strokeLinecap="round" />
      <circle cx={8.7} cy={74} r={3.6} fill="none" stroke={INK} strokeWidth={5} />
      <path d="M9.5 72 L18 52 M14.2 43.2 a6.2 6.2 0 1 0 9.2 6.6" stroke="#d7dde6" strokeWidth={3.6} fill="none" strokeLinecap="round" />
      <circle cx={8.7} cy={74} r={3.6} fill="none" stroke="#d7dde6" strokeWidth={2.4} />
    </g>
  )
}

// The open toolbox (§7 workshop props): on the ground at Yu's left on
// Classic; on the TV cart's shelf at 62 %.
function Toolbox({ transform }: { transform?: string }) {
  return (
    <g data-toolbox transform={transform}>
      <path d="M1.5 86 L22.5 86 L24 78 L0 78 Z" fill="#7f1d1d" stroke={INK} strokeWidth={1} />
      <rect x={6} y={77} width={3} height={10} rx={1} fill="#f5c518" stroke={INK} strokeWidth={0.8} />
      <path d="M15 87 l2 -10 M18 87 l-1 -9" stroke="#9ca3af" strokeWidth={2} strokeLinecap="round" />
      <rect x={0.5} y={86} width={23} height={16} rx={2} fill="#c1121f" stroke={INK} strokeWidth={1} />
      <rect x={0.5} y={91} width={23} height={2.5} fill="#8f0d18" />
      <rect x={10} y={89.5} width={4} height={4} rx={1} fill="#d1d5db" stroke={INK} strokeWidth={0.6} />
    </g>
  )
}

const propLayers: Record<YuProp, ReactNode> = {
  clipboard: (
    <g data-prop="clipboard">
      <rect x={2} y={44} width={20} height={28} rx={2} fill="#a0703a" />
      <rect x={5} y={49} width={14} height={20} fill="#fff" />
      <rect x={8} y={41} width={8} height={5} rx={1} fill="#6b7280" />
      <path d="M8 55 h8 M8 60 h8 M8 65 h6" stroke="#9ca3af" strokeWidth={1.5} />
    </g>
  ),
  'clipboard-pencil': (
    <g data-prop="clipboard-pencil">
      <rect x={2} y={44} width={20} height={28} rx={2} fill="#a0703a" />
      <rect x={5} y={49} width={14} height={20} fill="#fff" />
      <rect x={8} y={41} width={8} height={5} rx={1} fill="#6b7280" />
      <path d="M8 55 h8 M8 60 h8" stroke="#9ca3af" strokeWidth={1.5} />
      <path d="M10 74 L22 60" stroke="#f5c518" strokeWidth={4} strokeLinecap="round" />
      <path d="M10 74 l-1 3 3 -1z" fill={INK} />
    </g>
  ),
  parcels: (
    <g data-prop="parcels">
      <rect x={2} y={64} width={22} height={20} rx={2} fill="#c8955a" />
      <rect x={6} y={46} width={18} height={18} rx={2} fill="#d9a86c" />
      <path d="M13 64 v20 M15 46 v18" stroke="#8a5a2b" strokeWidth={2} />
    </g>
  ),
  magnifier: (
    <g data-prop="magnifier">
      <circle cx={126} cy={48} r={9} fill="#dff1ff" fillOpacity={0.6} stroke={INK} strokeWidth={3} />
      <path d="M132 55 l6 9" stroke={INK} strokeWidth={4} strokeLinecap="round" />
    </g>
  ),
  binoculars: (
    <g data-prop="binoculars">
      <rect x={118} y={40} width={9} height={16} rx={3} fill={INK} />
      <rect x={129} y={40} width={9} height={16} rx={3} fill={INK} />
      <rect x={125} y={44} width={6} height={5} fill="#5b4a33" />
    </g>
  ),
  mirror: (
    <g data-prop="mirror">
      <ellipse cx={12} cy={56} rx={9} ry={13} fill="#dff1ff" stroke="#a0703a" strokeWidth={3} />
      <path d="M8 50 l5 -5" stroke="#fff" strokeWidth={2} />
      <path d="M12 69 v14 M6 84 h12" stroke="#a0703a" strokeWidth={3} />
    </g>
  ),
  // Settings (§7 workshop props, owner decision 2026-12-11): a wrench held
  // upright and an open toolbox on the ground. The wrench is the design's
  // drawing moved 3 units down, so its head clears Proud's left sparkle.
  workshop: (
    <g data-prop="workshop">
      <Wrench />
      <Toolbox />
    </g>
  ),
  map: (
    <g data-prop="map">
      <path d="M0 48 l8 -3 8 3 8 -3 v26 l-8 3 -8 -3 -8 3z" fill="#fff4d6" stroke="#a0703a" strokeWidth={1.5} />
      <path d="M8 45 v26 M16 48 v26" stroke="#d9c39a" strokeWidth={1} />
      <path d="M3 64 q6 -10 10 -4 t8 -8" stroke="#d62828" strokeWidth={1.5} strokeDasharray="2 2" fill="none" />
    </g>
  ),
}

// On the TV cart the toolbox stands on the shelf; the wrench stays in hand.
// On the TV cart the toolbox stands on the shelf; the wrench stays in hand.
const tvCartWorkshop = (
  <g data-prop="workshop">
    <Wrench />
  </g>
)

function propLayer(prop: YuProp, look: YuLook): ReactNode {
  if (look === 'tv-cart' && prop === 'parcels') return null
  if (look === 'tv-cart' && prop === 'workshop') return tvCartWorkshop
  return propLayers[prop]
}

// ---- The TV cart (§6.0) ----------------------------------------------------

const PARCELS_3: Array<[number, number, number, number, string]> = [
  [42, 82, 16, 11, '#c8955a'],
  [61, 79, 18, 14, '#d9a86c'],
  [82, 83, 14, 10, '#c8955a'],
]
// Hauls pages: five parcels piled on the shelf, the hands free. They end at
// x 95, left of the Lucia bow and its tails.
const PARCELS_5: Array<[number, number, number, number, string]> = [
  [41, 84, 10, 9, '#c8955a'],
  [52, 81, 11, 12, '#d9a86c'],
  [64, 83, 10, 10, '#c8955a'],
  [75, 80, 11, 13, '#d9a86c'],
  [87, 84, 8, 9, '#c8955a'],
]

function Shelf({ prop }: { prop: YuProp | null }) {
  if (prop === 'workshop') {
    return (
      <g data-shelf="toolbox">
        <Toolbox transform="translate(55 32.36) scale(.62)" />
      </g>
    )
  }
  const parcels = prop === 'parcels' ? PARCELS_5 : PARCELS_3
  return (
    <g data-shelf={prop === 'parcels' ? 'parcels-5' : 'parcels-3'}>
      {parcels.map(([x, y, w, h, fill]) => (
        <g key={x} data-parcel>
          <rect x={x} y={y} width={w} height={h} rx={1.5} fill={fill} stroke={INK} strokeWidth={0.8} />
          <path d={`M${x + w / 2} ${y} v${h}`} stroke="#8a5a2b" strokeWidth={1.6} />
        </g>
      ))}
    </g>
  )
}

function Caster({ cx, cy, r, spin }: { cx: number; cy: number; r: number; spin: boolean }) {
  return (
    <g className={spin ? 'yu-wheel yu-spin' : 'yu-wheel'}>
      <circle cx={cx} cy={cy} r={r} fill="#1b1a17" />
      <circle cx={cx} cy={cy} r={r * 0.47} fill="#c9cdd3" />
      <path d={`M${cx - r * 0.6} ${cy} h${r * 1.2}`} stroke="#6b7280" strokeWidth={0.8} />
    </g>
  )
}

// The cart: grey metal, four legs, a lower shelf with the shelf slot, four
// casters (back pair smaller) and the top slab, drawn in front of the slot.
function Cart({ prop, spin }: { prop: YuProp | null; spin: boolean }) {
  return (
    <g data-cart>
      <rect x={27} y={80} width={3} height={18} fill="#6b7280" />
      <rect x={110} y={80} width={3} height={18} fill="#6b7280" />
      <rect x={34} y={80} width={2.4} height={15} fill="#4b5563" />
      <rect x={103.6} y={80} width={2.4} height={15} fill="#4b5563" />
      <rect x={26} y={93} width={88} height={4} rx={1.5} fill="#6b7280" />
      <Shelf prop={prop} />
      <Caster cx={35} cy={99} r={3.2} spin={spin} />
      <Caster cx={105} cy={99} r={3.2} spin={spin} />
      <Caster cx={28.5} cy={101.5} r={4.2} spin={spin} />
      <Caster cx={111.5} cy={101.5} r={4.2} spin={spin} />
      <rect x={22} y={76} width={96} height={5} rx={2} fill="#9ca3af" />
      <rect x={22} y={80} width={96} height={1.5} fill="#6b7280" />
    </g>
  )
}

// The TV: orange casing, a darker base band, the screen (the face window) in
// a dark bezel, a glare, two knobs and a speaker grille. No antennas.
function TvSet({ c, mood, night, coat, children }: { c: ReturnType<typeof bodyColours>; mood: Mood; night: boolean; coat?: ReactNode; children: ReactNode }) {
  const dim = mood === 'out-of-fuel'
  return (
    // Hauling tilts the TV as it rolls; Stuck leans it on its cart (§6.2).
    <g data-tv transform={mood === 'hauling' || mood === 'stuck' ? 'rotate(-3 70 76)' : undefined}>
      <rect x={26} y={28} width={88} height={48} rx={11} fill={c.body} />
      <rect x={26} y={68} width={88} height={8} rx={4} fill={c.bumper} />
      {coat}
      {night && mood !== 'offline' && (
        <rect data-screen-glow x={32} y={34} width={76} height={40} rx={14} fill="none" stroke="#9fd8ff" strokeWidth={8} opacity={0.35} />
      )}
      <rect x={36} y={38} width={68} height={32} rx={12} fill={INK} opacity={0.85} />
      <rect data-screen x={38} y={40} width={64} height={28} rx={11} fill={dim ? '#d9d2c8' : c.face} />
      {dim && <path data-static d="M42 46 h56 M42 51 h56 M42 56 h56 M42 61 h56 M42 66 h56" stroke="#6b7280" strokeWidth={0.8} opacity={0.25} />}
      <path d="M44 44 l12 0 -14 12 0 -8z" fill="#fff" opacity={0.4} />
      <g data-knob>
        <circle cx={108} cy={49} r={3.4} fill="#d7dde6" stroke={INK} strokeWidth={0.9} />
        <path d="M108 46.5 v2.5" stroke={INK} strokeWidth={1.1} />
      </g>
      <g data-knob>
        <circle cx={108} cy={60} r={3.4} fill="#d7dde6" stroke={INK} strokeWidth={0.9} />
        <path d="M106.3 58.3 l1.7 1.7" stroke={INK} strokeWidth={1.1} />
      </g>
      <path d="M29 46 h6 M29 50 h6 M29 54 h6 M29 58 h6 M29 62 h6" stroke={c.bumper} strokeWidth={1.5} strokeLinecap="round" />
      {children}
    </g>
  )
}

// The body of either look with the shared face/outfit layer inside it. The
// TV is the moving part on the cart; on Classic the van moves above its wheels.
function Body({ shape, mood, night, prop, motionClass, coat, children }: { shape: YuLook; mood: Mood; night: boolean; prop: YuProp | null; motionClass?: string; coat?: ReactNode; children: ReactNode }) {
  const c = bodyColours(mood, night)
  if (shape === 'tv-cart') {
    return (
      <>
        <Cart prop={prop} spin={mood === 'hauling'} />
        <g className={motionClass}>
          <TvSet c={c} mood={mood} night={night} coat={coat}>
            {children}
          </TvSet>
        </g>
      </>
    )
  }
  return (
    <>
      <g className={motionClass}>
        {night && mood !== 'offline' && (
          <g data-headlights>
            <circle cx={34} cy={80} r={9} fill="#fff3b0" opacity={0.35} />
            <circle cx={106} cy={80} r={9} fill="#fff3b0" opacity={0.35} />
          </g>
        )}
        <rect x={24} y={30} width={92} height={56} rx={18} fill={c.body} />
        <rect x={24} y={74} width={92} height={12} rx={6} fill={c.bumper} />
        {coat}
        <circle cx={34} cy={80} r={3.5} fill={night && mood !== 'offline' ? '#fff3b0' : '#ffe2c2'} />
        <circle cx={106} cy={80} r={3.5} fill={night && mood !== 'offline' ? '#fff3b0' : '#ffe2c2'} />
        <rect x={38} y={40} width={64} height={28} rx={11} fill={c.face} />
        {children}
      </g>
      {[45, 95].map((cx) => (
        <g key={cx} className={mood === 'hauling' ? 'yu-wheel yu-spin' : 'yu-wheel'}>
          <circle cx={cx} cy={92} r={9} fill={INK} stroke="#c9b79a" strokeWidth={4} />
          <path d={`M${cx - 5} 92 h10 M${cx} 87 v10`} stroke="#c9b79a" strokeWidth={1.5} />
        </g>
      ))}
    </>
  )
}

/** The season's outfit layer (§6.4), as Yu wears it. */
export function OutfitLayer({ outfit }: { outfit: Outfit }) {
  return outfit === 'halloween' ? <WitchHat /> : <>{outfitLayers[outfit]}</>
}

/**
 * Yu as a figure in Yu's 140 × 110 units, for the cover art (§9.1): the chosen
 * look, a given face (never a mood face), headwear or the season's outfit, and
 * an item held beside the body. No mood extras. `gesture` (class names) moves
 * Yu's body when the art is Lively: the TV on its planted cart, or the whole
 * van with its wheels. The item is outside it and moves on its own.
 */
export function YuFigure({ look, face, outfit, headwear, item, gesture }: { look: YuLook; face: ReactNode; outfit: Outfit | null; headwear?: ReactNode; item?: ReactNode; gesture?: string }) {
  const body = (
    <Body shape={look} mood="ready" night={false} prop={null} motionClass={look === 'tv-cart' ? gesture : undefined}>
      {face}
      {outfit ? <OutfitLayer outfit={outfit} /> : headwear}
    </Body>
  )
  return (
    <g data-yu-figure={look}>
      {item}
      {look === 'classic' && gesture ? <g className={gesture}>{body}</g> : body}
    </g>
  )
}

const bodyMotion: Record<Mood, string> = {
  offline: 'yu-breathe-slow',
  'needs-you': 'yu-wobble',
  stuck: 'yu-breathe',
  hauling: 'yu-bounce',
  ill: 'yu-sway',
  'out-of-fuel': 'yu-breathe-slow',
  proud: 'yu-hop',
  ready: 'yu-breathe',
}

export function Yu({ mood, outfit = null, prop = null, size = 120, motion = 'cozy', sky = DAY, roofLights = false, flourish = null, look }: YuProps) {
  const chosen = useYuPrefs().look
  const shape = look ?? chosen
  const night = sky.sky === 'night'
  const animated = motion !== 'still'
  // Face, outfit and roof lights: shared by both looks, on the TV's screen
  // and top or on the van's face window and roof.
  const dressed = (
    <>
      <Face mood={mood} />
      {/* The Halloween pumpkin stands in the scenery slot (§7); Yu wears the hat. */}
      {outfit === 'santa' ? <SantaHat /> : outfit === 'halloween' ? <WitchHat /> : outfit && outfitLayers[outfit]}
      {roofLights && <RoofLights />}
    </>
  )
  return (
    <svg
      className={`yu${animated ? ' yu--animated' : ''}${motion === 'lively' ? ' yu--lively' : ''}`}
      viewBox="0 0 140 110"
      width={size}
      height={(size * 110) / 140}
      aria-hidden="true"
      focusable="false"
      data-look={shape}
      data-mood={mood}
      data-outfit={outfit ?? 'none'}
      data-prop={prop ?? 'none'}
      data-motion={motion}
      data-flourish={animated && flourish ? flourish : undefined}
    >
      <MoodExtras mood={mood} />
      {/* In front of the mood extras: Hauling's speed lines pass behind the toolbox (§7). */}
      {prop && propLayer(prop, shape)}
      <g className="yu-actor">
        <Body shape={shape} mood={mood} night={night} prop={prop} motionClass={bodyMotion[mood]} coat={outfit === 'santa' ? <SantaCoat /> : undefined}>
          {dressed}
        </Body>
      </g>
    </svg>
  )
}
