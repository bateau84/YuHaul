// The scene behind Yu (Depot Board design §6.4 scene extras, §6.5 sky, §7
// stage zones, §8 motion). Decorative only.
// - Set pieces (tree, lantern, bonfire, pumpkin) stand in the scenery slot at
//   the bottom right at every motion level; Still shows them at rest.
// - Falling particles need Cozy or Lively; Lively has two to three times as
//   many and an ambient layer for days that have none.
// - Everything here is drawn behind Yu, the talk column and Pause.
// Seasonal outfits off removes the season's extras, not Lively's clouds and
// shooting stars.
import type { CSSProperties, ReactNode } from 'react'
import type { Outfit } from './calendar'
import { BAT_COLOUR } from './palette'
import type { MotionLevel } from './prefs'
import { skies, type SkyState } from './sky'
import { setPieceSizes, setPiecesFor, type SetPiece } from './stageLayout'

export interface YuSceneProps {
  sky: SkyState
  // null when seasonal outfits are off.
  outfit: Outfit | null
  motion: MotionLevel
  solstice?: boolean
  // March: melting snow.
  month: number
}

const SNOWY: ReadonlySet<Outfit> = new Set(['christmas', 'lucia', 'new-year', 'deep-winter'])
// Lively draws at most this many of one kind on phones (yu.css hides the rest).
const PHONE_MAX = 8

function groundClass(outfit: Outfit | null, month: number, night: boolean) {
  let cls = 'yu-ground'
  if (outfit && SNOWY.has(outfit)) cls += ' yu-ground--snow'
  else if (outfit && month === 2) cls += ' yu-ground--melt'
  if (night) cls += ' yu-ground--night'
  return cls
}

type Kind = 'snow' | 'leaf' | 'confetti' | 'petal' | 'flag' | 'seed' | 'firefly'
const confettiColours = ['#ff6b6b', '#ffd166', '#7cc4ff', '#a7f3a0']
const flagColours = ['#ba0c2f', '#ffffff', '#00205b']

// Spread over the stage width; Lively alternates two sizes and two speeds.
function particles(kind: Kind, n: number, lively: boolean, cls = 'yu-particle') {
  return Array.from({ length: n }, (_, i) => {
    const style: CSSProperties = {
      left: `${4 + ((i * 53) % 92)}%`,
      animationDelay: `${-i * 1.7}s`,
    }
    if (kind === 'confetti') style.background = confettiColours[i % confettiColours.length]
    if (kind === 'flag') style.background = flagColours[i % flagColours.length]
    if (kind === 'seed' || kind === 'firefly') style.top = `${18 + ((i * 37) % 60)}%`
    let c = kind === 'snow' ? cls : `${cls} ${cls}--${kind}`
    // Confetti falls a set number of times; its size and speed don't vary.
    const varied = lively && kind !== 'confetti'
    if (varied && i % 2 === 1) c += ` ${cls}--big`
    if (varied && i % 3 === 2) c += ` ${cls}--slow`
    if (i >= PHONE_MAX) c += ` ${cls}--extra`
    return <span key={`${kind}-${i}`} className={c} style={style} />
  })
}

function Tree({ lit }: { lit: boolean }) {
  return (
    <svg viewBox="0 0 50 80" data-extra="tree">
      <path d="M25 2 L46 70 H4 Z" fill="#1f5a3d" />
      <rect x={21} y={70} width={8} height={8} fill="#6b3d1a" />
      {lit && (
        <>
          <circle className="yu-bulb" cx={20} cy={30} r={2.5} fill="#ffd166" />
          <circle className="yu-bulb" style={{ animationDelay: '0.6s' }} cx={31} cy={42} r={2.5} fill="#ff6b6b" />
          <circle className="yu-bulb" style={{ animationDelay: '1.2s' }} cx={16} cy={54} r={2.5} fill="#7cc4ff" />
        </>
      )}
      <path d="M25 0 l2 5 5 0 -4 3 2 5 -5 -3 -5 3 2 -5 -4 -3 5 0z" fill="#ffd166" />
    </svg>
  )
}

const pieceDrawings: Record<SetPiece['id'], (lit: boolean) => ReactNode> = {
  tree: (lit) => <Tree lit={lit} />,
  lantern: () => (
    <svg viewBox="0 0 20 30" data-extra="lantern">
      <path d="M10 0 v4" stroke="#2b1a05" strokeWidth={1.5} />
      <rect x={3} y={4} width={14} height={20} rx={3} fill="#2b1a05" />
      <rect className="yu-flame" x={6} y={8} width={8} height={12} rx={3} fill="#ffd166" />
    </svg>
  ),
  // Lucia day (§6.4): one candle on a small holder. Only the flame flickers;
  // the halo stays put.
  candle: () => (
    <svg viewBox="0 0 12 30" data-extra="candle">
      <rect x={1} y={26} width={10} height={3} rx={1.5} fill="#b8c2cf" />
      <rect x={3.5} y={10} width={5} height={16} rx={1.5} fill="#fffdf5" stroke="#d9cfae" strokeWidth={0.8} />
      <circle className="yu-halo" cx={6} cy={5} r={5} fill="#ffd166" opacity={0.25} />
      <path className="yu-flame" d="M6 1 q4 5 0 8 q-4 -3 0 -8z" fill="#ffb703" />
      <path className="yu-flame" d="M6 4 q2 3 0 4.5 q-2 -1.5 0 -4.5z" fill="#fff3b0" />
    </svg>
  ),
  bonfire: () => (
    <svg viewBox="0 0 30 30" data-extra="bonfire">
      <path d="M3 28 l24 -6 M3 22 l24 6" stroke="#6b3d1a" strokeWidth={3} />
      <path className="yu-flame" d="M15 2 q8 10 4 20 h-8 q-4 -10 4 -20z" fill="#ff8a1a" />
      <path className="yu-flame" d="M15 10 q4 6 2 12 h-4 q-2 -6 2 -12z" fill="#ffd166" />
    </svg>
  ),
  pumpkin: (lit) => (
    <svg viewBox="0 0 24 22" data-extra="pumpkin">
      <path d="M12 6 q0 -4 3 -5" stroke="#6b3d1a" strokeWidth={2} fill="none" />
      <ellipse cx={12} cy={14} rx={11} ry={8} fill="#f28c1a" />
      <path d="M6 12 l3 -3 3 3z M13 12 l3 -3 3 3z M6 16 q6 4 12 0" fill={lit ? '#ffd166' : '#2b1a05'} stroke={lit ? '#ffd166' : '#2b1a05'} strokeWidth={1} />
    </svg>
  ),
}

function SceneSlot({ pieces }: { pieces: SetPiece[] }) {
  if (pieces.length === 0) return null
  return (
    <div className="yu-scene-slot">
      {pieces.map((p) => (
        <span key={p.id} className="yu-scene-piece" style={{ '--w': `${setPieceSizes[p.id].w}px`, '--h': `${setPieceSizes[p.id].h}px` } as CSSProperties}>
          {pieceDrawings[p.id](p.lit)}
        </span>
      ))}
    </div>
  )
}

// Static seasonal textures: shown at every motion level.
function Textures({ sky, outfit, lively }: { sky: SkyState; outfit: Outfit; lively: boolean }) {
  const night = sky.sky === 'night'
  switch (outfit) {
    case 'deep-winter':
      return night && !sky.lightNight ? <span className="yu-aurora" data-extra="aurora" /> : null
    case 'may17':
      return (
        <svg className="yu-scene-svg" style={{ top: 4, left: 0, bottom: 'auto' }} viewBox="0 0 300 20" width="100%" height={16} preserveAspectRatio="none" data-extra="bunting">
          <path d="M0 2 q150 16 300 0" stroke="#2b1a05" strokeWidth={0.8} fill="none" />
          {Array.from({ length: 10 }, (_, i) => (
            <path key={i} d={`M${15 + i * 28} 5 l8 0 -4 9z`} fill={['#ba0c2f', '#fff', '#00205b'][i % 3]} />
          ))}
        </svg>
      )
    case 'halloween':
      // Beside the moon, never across it (§7 sky corner).
      return night ? (
        <svg className={`yu-scene-svg yu-bats${lively ? ' yu-bats--flap' : ''}`} viewBox="0 0 40 16" width={40} height={16} data-extra="bats">
          <path d="M2 8 q4 -6 8 0 q4 -6 8 0 M22 6 q4 -6 8 0 q4 -6 8 0" stroke={BAT_COLOUR} strokeWidth={2} fill="none" />
        </svg>
      ) : null
    default:
      return null
  }
}

// The season's falling particles (Cozy: as before; Lively: 2–3×).
function seasonParticles(outfit: Outfit, lively: boolean) {
  switch (outfit) {
    case 'christmas':
    case 'lucia':
      return particles('snow', lively ? 15 : 5, lively)
    case 'autumn':
      return particles('leaf', lively ? 12 : 4, lively)
    case 'new-year':
      return lively ? particles('confetti', 8, lively) : null
    case 'deep-winter':
      return lively ? particles('snow', 12, lively) : null
    case 'halloween':
      return lively ? particles('leaf', 12, lively) : null
    default:
      return null
  }
}

// Lively's ambient layer (§8) for days and settings without particles.
function Ambient({ sky, outfit }: { sky: SkyState; outfit: Outfit | null }) {
  const dark = sky.sky === 'dusk' || sky.sky === 'night'
  const darkNight = sky.sky === 'night' && !sky.lightNight
  let kind: string
  let body: ReactNode
  if (outfit === 'spring' || outfit === 'easter') {
    kind = 'petals'
    body = particles('petal', 12, true, 'yu-ambient')
  } else if (outfit === 'may17') {
    kind = 'flag-confetti'
    body = particles('flag', 12, true, 'yu-ambient')
  } else if (outfit === 'summer' || outfit === 'midsummer') {
    if (dark) {
      kind = 'fireflies'
      body = particles('firefly', 8, true, 'yu-ambient')
    } else {
      kind = 'seeds'
      body = particles('seed', 8, true, 'yu-ambient')
    }
  } else if (outfit === null) {
    if (darkNight) {
      kind = 'shooting-star'
      body = <span className="yu-ambient yu-ambient--shooting-star" />
    } else {
      kind = 'clouds'
      body = (
        <>
          <span className="yu-ambient yu-ambient--cloud" style={{ top: '14%' }} />
          <span className="yu-ambient yu-ambient--cloud" style={{ top: '30%', animationDelay: '-30s' }} />
        </>
      )
    }
  } else {
    return null
  }
  return (
    <div className="yu-ambient-layer" data-ambient={kind}>
      {body}
    </div>
  )
}

export function YuScene({ sky, outfit, motion, solstice = false, month }: YuSceneProps) {
  const animated = motion !== 'still'
  const lively = motion === 'lively'
  const night = sky.sky === 'night'
  const darkNight = night && !sky.lightNight
  return (
    <div
      className={`yu-scene${animated ? ' yu-scene--animated' : ''}`}
      aria-hidden="true"
      data-sky={sky.lightNight ? 'light-night' : sky.sky}
    >
      {skies.map((s) => (
        <div
          key={s}
          className={`yu-sky yu-sky--${s === 'night' && sky.lightNight ? 'light-night' : s}${s === sky.sky ? ' yu-sky--on' : ''}`}
        />
      ))}
      {(sky.sky === 'morning' || sky.sky === 'day') && <span className="yu-celestial yu-celestial--sun" />}
      {darkNight && (
        <>
          <span className="yu-celestial yu-celestial--moon" />
          {[
            [12, 18],
            [30, 10],
            [55, 22],
            [70, 8],
          ].map(([l, t], i) => (
            <span key={i} className="yu-star" style={{ left: `${l}%`, top: `${t}%`, animationDelay: `${i * 0.6}s` }} />
          ))}
        </>
      )}
      <div className={groundClass(outfit, month, night)} />
      {outfit && <Textures sky={sky} outfit={outfit} lively={lively} />}
      {outfit && animated && seasonParticles(outfit, lively)}
      {lively && <Ambient sky={sky} outfit={outfit} />}
      {outfit && <SceneSlot pieces={setPiecesFor(outfit, sky, solstice)} />}
    </div>
  )
}
