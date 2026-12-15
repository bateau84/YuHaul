// Yu cover art (Depot Board design §9.1): Yu as the poster boy for one
// delivered video, drawn in the browser from the parts library. Decorative
// (aria-hidden, no title; the adjacent title text carries the meaning). The
// drawing is the same at every motion level; `motion` only tells cover.css
// whether to move it (§9.1 "Yu After Hours": the settled front postcard only).
import { Component, type CSSProperties, type ReactNode } from 'react'
import type { Outfit } from '../calendar'
import type { MotionLevel, YuLook } from '../prefs'
import { YuFigure } from '../Yu'
import { afterHours, coverLibrary, poses, type Cover } from './compose'
import { backgroundParts, expressionParts, headwearParts, itemParts } from './parts'
import { placeItem } from './placement'
import './cover.css'

type Accent = 'snow' | 'confetti' | 'bats' | 'bunting' | 'petals' | 'leaves'

// One seasonal accent at most (§9.1 "Seasons").
function accentFor(outfit: Outfit | null, nightBackground: boolean): Accent | null {
  switch (outfit) {
    case 'christmas':
    case 'lucia':
    case 'deep-winter':
      return 'snow'
    case 'new-year':
      return 'confetti'
    case 'halloween':
      return nightBackground ? 'bats' : null
    case 'may17':
      return 'bunting'
    case 'spring':
    case 'easter':
      return 'petals'
    case 'autumn':
      return 'leaves'
    default:
      return null
  }
}

const scatter = (n: number, draw: (x: number, y: number, i: number) => ReactNode) => Array.from({ length: n }, (_, i) => draw((i * 47) % 276, (i * 31) % 150, i))

const accentParts: Record<Accent, ReactNode> = {
  snow: scatter(30, (x, y, i) => <circle key={i} cx={x} cy={y} r={1.4 + (i % 3) * 0.5} fill="#fff" opacity={0.9} />),
  confetti: scatter(22, (x, y, i) => <rect key={i} x={x} y={y} width={4} height={6} fill={['#ff6b6b', '#ffd166', '#7cc4ff', '#a7f3a0'][i % 4]} transform={`rotate(${i * 31} ${x} ${y})`} />),
  bats: [210, 236].map((x, i) => <path key={x} d={`M${x} ${18 + i * 8} q4 -6 8 0 q4 -6 8 0`} stroke="#cbbfe6" strokeWidth={2} fill="none" />),
  bunting: (
    <>
      <path d="M0 4 q138 18 276 0" stroke="#2b1a05" strokeWidth={0.8} fill="none" />
      {Array.from({ length: 12 }, (_, i) => <path key={i} d={`M${8 + i * 23} ${6 + Math.sin((i / 11) * Math.PI) * 8} l8 0 -4 9z`} fill={['#ba0c2f', '#fff', '#00205b'][i % 3]} />)}
    </>
  ),
  petals: scatter(16, (x, y, i) => <ellipse key={i} cx={x} cy={y} rx={2.4} ry={1.4} fill="#ff9ecf" transform={`rotate(${i * 40} ${x} ${y})`} />),
  leaves: scatter(14, (x, y, i) => <path key={i} d={`M${x} ${y} q4 -4 8 0 q-4 4 -8 0z`} fill={['#c2410c', '#d97706', '#b5452a'][i % 3]} />),
}

function need<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`cover art: missing ${what}`)
  return value
}

const afterHoursSettings: ReadonlySet<string> = new Set(Object.values(afterHours).map((a) => a.background))

// A small glint for a setting that has no moving detail of its own; invisible
// at rest (cover.css), so the resting illustration is unchanged.
const glint = <path className="cover-fx cover-fx--glint" data-fx="glint" d="M248 18 l2 -6 2 6 6 2 -6 2 -2 6 -2 -6 -6 -2z" fill="#fff" />

function Drawing({ cover, look, outfit, motion = 'still' }: CoverArtProps) {
  const lib = need(coverLibrary[cover.theme], `theme ${cover.theme}`)
  const pose = need(poses[cover.pose], `pose ${cover.pose}`)
  const background = need(lib.backgrounds[cover.background], `background ${cover.background}`)
  const palette = need(lib.palettes[cover.palette], `palette ${cover.palette}`)
  const item = need(itemParts[cover.item], `item ${cover.item}`)
  const face = need(expressionParts[cover.expression], `expression ${cover.expression}`)
  const hat = need(headwearParts[cover.headwear], `headwear ${cover.headwear}`)
  const accent = accentFor(outfit, background.night)
  const prop = placeItem(cover.item, pose)
  const { dx, dy, scale, rotate, hop } = pose
  const x = 138 - 70 * scale + dx
  const y = 150 - 110 * scale - 4 + dy
  return (
    <svg className="cover-art" viewBox="0 0 276 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" data-theme={cover.theme} data-motion={motion}>
      <g data-background={background.id}>
        {backgroundParts[background.id](palette)}
        {!afterHoursSettings.has(background.id) && glint}
      </g>
      {accent && <g data-accent={accent}>{accentParts[accent]}</g>}
      {/* The one large prop, in the free space opposite Yu (placement.ts). */}
      <g data-item={cover.item} style={{ '--prop-k': (1 / prop.scale).toFixed(3) } as CSSProperties}>
        <g transform={prop.transform}>{item}</g>
      </g>
      <ellipse cx={138 + dx} cy={146} rx={(hop ? 36 : 48) * scale} ry={4} fill="#000" opacity={hop ? 0.18 : 0.25} />
      <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rotate} 70 80) scale(${scale})`}>
        <YuFigure
          look={look}
          outfit={outfit}
          gesture={`cover-gesture cover-gesture--${afterHours[cover.theme].gesture}`}
          face={<g data-expression={cover.expression}>{face}</g>}
          headwear={<g data-headwear={cover.headwear}>{hat}</g>}
        />
      </g>
    </svg>
  )
}

export interface CoverArtProps {
  cover: Cover
  look: YuLook
  // The season's outfit while Seasonal outfits is on, else null.
  outfit: Outfit | null
  // Still unless the caller says the art is the settled front postcard and the
  // effective motion (reduced motion and Pause already applied) allows it.
  motion?: MotionLevel
}

// If the parts can't be drawn, the parcel on the board-cell colour (§9.1
// "Fallback"); nothing else changes.
class Fallback extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.warn('Yu cover art could not be drawn; showing the parcel.', error)
  }
  render() {
    if (this.state.failed) {
      return (
        <span className="cover-art cover-art--fallback" aria-hidden="true" data-cover-fallback>
          📦
        </span>
      )
    }
    return this.props.children
  }
}

export function CoverArt(props: CoverArtProps) {
  return (
    <Fallback>
      <Drawing {...props} />
    </Fallback>
  )
}
