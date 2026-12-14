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
// Yu's body and hat reach 47 units either side of the figure's centre (a hat or the van's wheels at most 46), plus a little for the pose's tilt.
const YU_HALF = 47
const GAP = 3
// Where a standing prop's base is, and where a hanging or floating prop starts.
const GROUND = 138
const FLOAT_TOP = 10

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

export function placeItem(item: Item, pose: Pose): Placement {
  const [x0, y0, x1, y1] = itemBounds[item]
  const w = x1 - x0
  const h = y1 - y0
  const centre = 138 + pose.dx
  const half = YU_HALF * pose.scale + GAP
  const room = { left: centre - half - FRAME.left, right: FRAME.right - (centre + half) }
  // Opposite Yu: Yu off to one side leaves the prop on the other; a centred Yu keeps the item's own side.
  const side: 'left' | 'right' = pose.dx > 0 ? 'left' : pose.dx < 0 ? 'right' : floats(item) ? 'right' : 'left'
  const box = BOX * pose.scale
  const scale = Math.min(box / h, box / w, MAX_SCALE, room[side] / w)
  const width = w * scale
  const height = h * scale
  // The middle of the free space on that side, so the prop neither crowds Yu nor the paper.
  const x = side === 'left' ? FRAME.left + room.left / 2 : FRAME.right - room.right / 2
  const top = floats(item) ? FLOAT_TOP : GROUND - height
  const anchorY = floats(item) ? y0 : y1
  const n = (v: number) => Number(v.toFixed(2))
  return {
    transform: `translate(${n(x)} ${n(top + (floats(item) ? 0 : height))}) scale(${n(scale)}) translate(${n(-(x0 + x1) / 2)} ${n(-anchorY)})`,
    box: [n(x - width / 2), n(top), n(x + width / 2), n(top + height)],
    scale: n(scale),
    side,
  }
}
