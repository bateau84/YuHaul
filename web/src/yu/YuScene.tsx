// The scene behind Yu (Depot Board design §6.4 scene extras, §6.5 sky).
// Decorative only. Extras appear only in Cozy and Lively, and only while
// seasonal outfits are on; confetti only in Lively.
import type { CSSProperties } from 'react'
import type { Outfit } from './calendar'
import type { MotionLevel } from './prefs'
import { skies, type SkyState } from './sky'

export interface YuSceneProps {
  sky: SkyState
  // null when seasonal outfits are off.
  outfit: Outfit | null
  motion: MotionLevel
  solstice?: boolean
  // March: melting snow.
  month: number
}

const SNOWY: ReadonlySet<Outfit> = new Set(['christmas', 'new-year', 'deep-winter'])

function groundClass(outfit: Outfit | null, month: number, night: boolean) {
  let cls = 'yu-ground'
  if (outfit && SNOWY.has(outfit)) cls += ' yu-ground--snow'
  else if (outfit && month === 2) cls += ' yu-ground--melt'
  if (night) cls += ' yu-ground--night'
  return cls
}

function particles(kind: 'snow' | 'leaf' | 'confetti', n: number) {
  const colours = ['#ff6b6b', '#ffd166', '#7cc4ff', '#a7f3a0']
  return Array.from({ length: n }, (_, i) => {
    const style: CSSProperties = {
      left: `${12 + ((i * 83) % 80)}%`,
      animationDelay: `${-i * 1.7}s`,
    }
    if (kind === 'confetti') style.background = colours[i % colours.length]
    const cls = kind === 'snow' ? 'yu-particle' : `yu-particle yu-particle--${kind}`
    return <span key={`${kind}-${i}`} className={cls} style={style} />
  })
}

function Tree({ lit }: { lit: boolean }) {
  return (
    <svg className="yu-scene-svg" style={{ left: 8 }} viewBox="0 0 50 80" width={30} height={48} data-extra="tree">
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

function Extras({ sky, outfit, motion, solstice }: YuSceneProps & { outfit: Outfit }) {
  const dark = sky.sky === 'dusk' || sky.sky === 'night'
  const nightOnly = sky.sky === 'night'
  switch (outfit) {
    case 'christmas':
      return (
        <>
          {particles('snow', 5)}
          <Tree lit={dark} />
          {solstice && (
            <svg className="yu-scene-svg" style={{ left: 44 }} viewBox="0 0 20 30" width={14} height={22} data-extra="lantern">
              <path d="M10 0 v4" stroke="#2b1a05" strokeWidth={1.5} />
              <rect x={3} y={4} width={14} height={20} rx={3} fill="#2b1a05" />
              <rect className="yu-flame" x={6} y={8} width={8} height={12} rx={3} fill="#ffd166" />
            </svg>
          )}
        </>
      )
    case 'new-year':
      return motion === 'lively' ? <>{particles('confetti', 8)}</> : null
    case 'deep-winter':
      return nightOnly && !sky.lightNight ? <span className="yu-aurora" data-extra="aurora" /> : null
    case 'may17':
      return (
        <svg className="yu-scene-svg" style={{ top: 4, left: 0, bottom: 'auto' }} viewBox="0 0 300 20" width="100%" height={16} preserveAspectRatio="none" data-extra="bunting">
          <path d="M0 2 q150 16 300 0" stroke="#2b1a05" strokeWidth={0.8} fill="none" />
          {Array.from({ length: 10 }, (_, i) => (
            <path key={i} d={`M${15 + i * 28} 5 l8 0 -4 9z`} fill={['#ba0c2f', '#fff', '#00205b'][i % 3]} />
          ))}
        </svg>
      )
    case 'midsummer':
      return dark ? (
        <svg className="yu-scene-svg" style={{ left: 10 }} viewBox="0 0 30 30" width={26} height={26} data-extra="bonfire">
          <path d="M3 28 l24 -6 M3 22 l24 6" stroke="#6b3d1a" strokeWidth={3} />
          <path className="yu-flame" d="M15 2 q8 10 4 20 h-8 q-4 -10 4 -20z" fill="#ff8a1a" />
          <path className="yu-flame" d="M15 10 q4 6 2 12 h-4 q-2 -6 2 -12z" fill="#ffd166" />
        </svg>
      ) : null
    case 'autumn':
      return <>{particles('leaf', 4)}</>
    case 'halloween':
      return nightOnly ? (
        <svg className="yu-scene-svg" style={{ top: 8, right: 60, bottom: 'auto' }} viewBox="0 0 40 16" width={40} height={16} data-extra="bats">
          <path d="M2 8 q4 -6 8 0 q4 -6 8 0 M22 6 q4 -6 8 0 q4 -6 8 0" stroke="#1b1a17" strokeWidth={2} fill="none" />
        </svg>
      ) : null
    default:
      return null
  }
}

export function YuScene(props: YuSceneProps) {
  const { sky, outfit, motion, month } = props
  const animated = motion !== 'still'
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
      {outfit && animated && <Extras {...props} outfit={outfit} />}
    </div>
  )
}
