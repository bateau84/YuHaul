// Where a card's one large prop stands (Depot Board design §9.1 "Composition":
// "one large prop opposite Yu"). The item parts are drawn small, in Yu's own
// 140 × 110 box beside the body; at the 160 px card that is about a fifth of
// Yu's height and does not read. This module scales each item up and stands it
// in the free space on the side away from Yu, inside the card with a margin.
// Pure arithmetic on card units (the 276 × 150 viewBox), no layout needed.
import type { Item, Pose } from './compose'

// [x0, y0, x1, y1] of each item part in Yu's box, from the browser's getBBox
// of the drawn part (npm run test:after-hours checks this table against it).
export type Bounds = readonly [number, number, number, number]
export const itemBounds: Record<Item, Bounds> = {
  sax: [11.3, 34, 24.1, 78], trumpet: [4, 46, 30, 57], mic: [8, 44, 20, 80], vinyl: [1, 50, 25, 74], mug: [6, 51, 25, 76],
  notebook: [3, 52, 23, 78], cat: [4, 60, 30.4, 78], plant: [8, 53, 20, 78], 'disco-ball': [113, 0, 131, 25], glowsticks: [1, 48, 20, 72],
  mixer: [1, 64, 26, 77], telescope: [2, 48, 27, 78], crystal: [5, 44, 21, 76], star: [110.5, 4, 133.5, 26], lantern: [6, 42, 20, 66],
  speaker: [1, 44, 24, 78], subwoofer: [1, 54, 25, 78], headphones: [1, 48, 27, 74], 'star-mic': [5, 40, 23, 78], 'electric-guitar': [4, 40, 24, 80],
  drumsticks: [3, 44, 24, 78], boombox: [1, 54, 26, 76], 'spray-can': [7, 42, 26, 76], violin: [0, 41, 26, 76], baton: [2.4, 38.5, 26, 75.6],
  'sheet-music': [2, 48, 24, 76], note: [7.6, 43, 24.4, 69.4], 'acoustic-guitar': [3.4, 36, 24.6, 76], banjo: [1.3, 39, 24, 77], campfire: [2, 52, 22, 78],
  synth: [0, 64, 26, 76], laser: [112, 0, 130, 36], balloon: [117, 5, 131, 39], gamepad: [1, 62, 26, 75], 'pixel-heart': [112.4, 6.4, 126.4, 20.4],
  joystick: [2, 48, 24, 77], parcel: [3, 62, 23, 78], candy: [1, 50, 25, 74], coin: [2, 51, 24, 73], 'paper-plane': [2, 50, 26, 76],
}

/** The part of the card a prop may use: clear of the paper's edge and of the rows the phone crop can cut. */
export const FRAME = { left: 4, right: 272, top: 8, bottom: 142 } as const
// The prop fits a 60-unit square (about 33 px at the 160 px card, over half Yu's height; more
// when the pose is a close-up, in step with Yu), magnified at most 4.3 times (the 14-unit pixel heart).
const BOX = 60
const MAX_SCALE = 4.3
// Smaller than this and a prop stops reading as the card's one large prop.
const MIN_SCALE = 1.2
// Yu's body and hat reach 47 units either side of the figure's centre (a hat or the van's wheels at most 46); a tilted pose adds its swing.
const YU_HALF = 47
const GAP = 3
// Where a standing prop's base is, and where a hanging or floating prop starts.
const GROUND = 138
const FLOAT_TOP = 10
/**
 * The Board stamps the postmark over the picture's top-right corner: at most
 * 58 px on desktop and 44 px on phones, which is up to 200 card units across
 * and 66 down on the narrowest card (128 × 72 px). No prop may stand there,
 * so a hanging or floating prop (a mirror ball, a star) takes the free
 * top-left instead. The art is the same on the Board and in Journey, so the
 * zone is a constant rather than something measured on the page.
 */
export const POSTMARK = { left: 198, bottom: 66 } as const

export interface Placement {
  // For a <g> around the item part, which is drawn in Yu's box.
  transform: string
  // The prop's box in card units.
  box: Bounds
  // How much the part is magnified; movement inside it is divided by this (cover.css --prop-k).
  scale: number
  side: 'left' | 'right'
}

/** Items drawn above Yu's right hand (a hanging ball, a star, a balloon …), not standing on the ground. */
export const floats = (item: Item): boolean => itemBounds[item][3] <= 45

const round = (v: number) => Number(v.toFixed(2))

// The prop on one side of Yu, or null when nothing large enough clears Yu and the postmark there.
function onSide(item: Item, pose: Pose, side: 'left' | 'right'): Placement | null {
  const [x0, y0, x1, y1] = itemBounds[item]
  const w = x1 - x0
  const h = y1 - y0
  const centre = 138 + pose.dx
  // A tilted pose swings Yu's hat (up to 70 units above the pivot) sideways.
  const tilt = 70 * Math.sin((Math.abs(pose.rotate) * Math.PI) / 180) * pose.scale
  const half = YU_HALF * pose.scale + GAP + tilt
  const edge = side === 'left' ? centre - half : centre + half
  const room = side === 'left' ? edge - FRAME.left : FRAME.right - edge
  const box = BOX * pose.scale
  const scale = Math.min(box / h, box / w, MAX_SCALE, room / w)
  const width = w * scale
  const height = h * scale
  const top = floats(item) ? FLOAT_TOP : GROUND - height
  // The middle of the free space on that side, so the prop neither crowds Yu nor the paper;
  // on the right, pulled left of the postmark when its top would reach it.
  let x = side === 'left' ? FRAME.left + room / 2 : FRAME.right - room / 2
  if (side === 'right' && top < POSTMARK.bottom && x + width / 2 > POSTMARK.left) x = POSTMARK.left - width / 2
  if (side === 'right' ? x - width / 2 < edge : x + width / 2 > edge) return null
  if (scale < MIN_SCALE) return null
  const anchorY = floats(item) ? y0 : y1
  return {
    transform: `translate(${round(x)} ${round(top + (floats(item) ? 0 : height))}) scale(${round(scale)}) translate(${round(-(x0 + x1) / 2)} ${round(-anchorY)})`,
    box: [round(x - width / 2), round(top), round(x + width / 2), round(top + height)],
    scale: round(scale),
    side,
  }
}

/** Opposite Yu: Yu off to one side leaves the prop on the other; a centred Yu leaves it on the left, away from the postmark. */
export function placeItem(item: Item, pose: Pose): Placement {
  const sides: ['left' | 'right', 'left' | 'right'] = pose.dx < 0 ? ['right', 'left'] : ['left', 'right']
  for (const side of sides) {
    const placed = onSide(item, pose, side)
    if (placed) return placed
  }
  throw new Error(`cover art: no room for ${item} beside Yu in pose ${pose.name}`)
}
