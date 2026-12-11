// Where everything stands on the Yu stage (Depot Board design §7, 2026-12-11):
// four zones that never overlap at any width.
//   1. Yu's box: the 140 × 110 drawing at the bottom left. Left hand x 0–24,
//      right hand x 117–140, mood extras above the right hand.
//   2. The scenery slot: bottom right, standing on the ground line.
//   3. The sky corner: Pause in the corner, moon or sun to its left, bats left
//      of the moon. On phones the moon, sun and bats move into the strip
//      above Yu's box (§7 part 2), so labels and bubbles never cover them.
//   4. Sky and ground textures behind everything.
// The stage passes the scenery slot and the talk margin to yu.css as CSS
// variables, so the drawing and the zone test share those numbers. The sky
// corner (Pause, moon/sun, bats), Yu's size, the stage padding and minimum
// heights stay literal in yu.css (phoneLayout.test.tsx checks those rules as
// written); stage-layout.test.ts checks that they match the constants here.
import type { CSSProperties } from 'react'
import type { Outfit } from './calendar'
import type { Mood } from './mood'
import type { YuLook } from './prefs'
import type { SkyState } from './sky'

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

// Viewport widths the design checks (§7 checks).
export const STAGE_WIDTHS = [1280, 1024, 768, 360, 320] as const
// The stage's own layout switches at the same breakpoint as yu.css.
export const PHONE_MAX = 1023

interface Metrics {
  pad: number
  gap: number
  minHeight: number
  yuWidth: number
  // Scenery slot, measured from the stage's right and bottom edges.
  slot: { w: number; h: number; right: number; bottom: number; scale: number; gap: number }
  // The talk column's right margin: on desktop always (it clears Pause, the
  // moon, the bats and the slot); on phones only for the bubbles, and only
  // while a set piece is shown.
  talkMargin: number
}

export const desktopMetrics: Metrics = {
  pad: 12,
  gap: 12,
  minHeight: 140,
  yuWidth: 120,
  slot: { w: 48, h: 56, right: 16, bottom: 20, scale: 1, gap: 4 },
  talkMargin: 152,
}

export const phoneMetrics: Metrics = {
  pad: 8,
  gap: 8,
  minHeight: 96,
  yuWidth: 72,
  // 0.6 × (14 + 30) + 1.6 = 28: lantern and tree fit side by side.
  slot: { w: 28, h: 34, right: 8, bottom: 12, scale: 0.6, gap: 1.6 },
  talkMargin: 36,
}

// Sky corner (yu.css .yu-celestial, .yu-stage__pause, .yu-bats). Phones
// place the moon or sun and the bats above Yu's box, from the stage's
// top-left corner.
export const skyCorner = {
  pause: 28,
  celestial: 28,
  celestialRight: 64,
  celestialTop: 0.12,
  bats: { w: 40, h: 16, top: 8, clearance: 8 },
  phone: {
    celestial: { x: 52, y: 6, w: 20, h: 20 },
    bats: { x: 12, y: 10, w: 28, h: 11 },
  },
} as const
// The label row keeps clear of Pause on phones (yu.css .yu-stage__top).
const PAUSE_ROOM = 36
const PAUSE = skyCorner.pause
const CELESTIAL = skyCorner.celestial
const CELESTIAL_RIGHT = skyCorner.celestialRight
const CELESTIAL_TOP = skyCorner.celestialTop
const BATS = skyCorner.bats

// ---- Set pieces (§6.4 scene extras, §7 scenery slot) ----------------------

export type SetPieceId = 'lantern' | 'tree' | 'candle' | 'bonfire' | 'pumpkin'

// Desktop size in CSS px; phones draw the same at the slot's scale.
export const setPieceSizes: Record<SetPieceId, { w: number; h: number }> = {
  lantern: { w: 14, h: 22 },
  tree: { w: 30, h: 48 },
  candle: { w: 10, h: 26 },
  bonfire: { w: 26, h: 26 },
  pumpkin: { w: 24, h: 22 },
}

export interface SetPiece {
  id: SetPieceId
  // Bulbs and flames are lit at dusk and night.
  lit: boolean
}

// Left to right, as they stand in the slot. At most two, together no wider
// than the slot.
export function setPiecesFor(outfit: Outfit | null, sky: SkyState, solstice: boolean): SetPiece[] {
  const dark = sky.sky === 'dusk' || sky.sky === 'night'
  switch (outfit) {
    case 'christmas':
      return solstice ? [{ id: 'lantern', lit: true }, { id: 'tree', lit: dark }] : [{ id: 'tree', lit: dark }]
    case 'lucia':
      // One candle to the right of the tree, burning at every hour.
      return [{ id: 'tree', lit: dark }, { id: 'candle', lit: true }]
    case 'midsummer':
      return dark ? [{ id: 'bonfire', lit: true }] : []
    case 'halloween':
      return [{ id: 'pumpkin', lit: dark }]
    default:
      return []
  }
}

// ---- Yu's box (drawing coordinates, 140 × 110) ----------------------------

// One page prop per page (§7): left hand clipboard … map and the workshop's
// wrench and toolbox, right hand magnifier and binoculars.
export const yuProps = ['clipboard', 'clipboard-pencil', 'parcels', 'magnifier', 'binoculars', 'mirror', 'map', 'workshop'] as const
export type YuProp = (typeof yuProps)[number]

const propBoxTable: Record<YuProp, Box[]> = {
  clipboard: [{ x: 2, y: 41, w: 20, h: 31 }],
  'clipboard-pencil': [{ x: 2, y: 41, w: 22, h: 37 }],
  parcels: [{ x: 2, y: 46, w: 22, h: 38 }],
  mirror: [{ x: 1.5, y: 41.5, w: 21, h: 44 }],
  map: [{ x: 0, y: 44, w: 24, h: 31 }],
  // Wrench head (with its ink outline), handle and ring, then the toolbox
  // with its open lid standing on the ground. The lid's top corner tucks
  // under the bumper (x 24), which is drawn after it.
  workshop: [
    { x: 8, y: 40.1, w: 18.5, h: 17.8 },
    { x: 2.6, y: 48.9, w: 18.5, h: 31.2 },
    { x: 0, y: 76.5, w: 24, h: 26 },
  ],
  magnifier: [{ x: 115.5, y: 37.5, w: 24.5, h: 28.5 }],
  binoculars: [{ x: 118, y: 40, w: 20, h: 16 }],
}

export const yuLooks = ['tv-cart', 'classic'] as const satisfies readonly YuLook[]

// The TV cart's shelf slot (§6.0): between the top slab and the lower shelf.
// Three parcels stand there by default; Hauls pages pile five there and
// Settings puts the toolbox there. The slab (drawn in front) hides what is
// above y 81.5, so the boxes start there.
export const shelfSlot: Box = { x: 40, y: 78, w: 60, h: 15 }

// The three parcels on the TV cart's shelf when no page prop stands there.
export const defaultShelfBox: Box = { x: 42, y: 81.5, w: 54, h: 11.5 }

// On the TV cart the parcels and the toolbox stand on the shelf instead of
// being held; every other prop is held as on Classic.
const tvCartShelf: Partial<Record<YuProp, Box[]>> = {
  parcels: [{ x: 41, y: 81.5, w: 54, h: 11.5 }],
  workshop: [
    propBoxTable.workshop[0],
    propBoxTable.workshop[1],
    // The toolbox at 62 % on the shelf (translate(55 77) scale(.62)), as in
    // the accepted sketch: its foot stands in front of the shelf board.
    { x: 55, y: 81.5, w: 15, h: 14.1 },
  ],
}

export function propBoxes(prop: YuProp, look: YuLook = 'tv-cart'): Box[] {
  return (look === 'tv-cart' && tvCartShelf[prop]) || propBoxTable[prop]
}

// The wrench's head and handle through Lively's wrench turn (to −15° about
// the ring at 8.7, 74): the head moves up and left.
export function wrenchTurnBoxes(): Box[] {
  return [
    { x: 1.1, y: 39.6, w: 25.4, h: 18.3 },
    { x: 2.6, y: 47.2, w: 18.5, h: 32.9 },
  ]
}

// Including the room each part moves through when animated.
export function moodExtraBox(mood: Mood): Box[] {
  switch (mood) {
    case 'out-of-fuel':
      return [{ x: 110, y: -1, w: 18, h: 27 }]
    case 'stuck':
      return [{ x: 116, y: 10, w: 11, h: 17 }]
    case 'ill':
      return [{ x: 110, y: 0, w: 20, h: 34 }]
    case 'proud':
      return [
        { x: 9, y: 26, w: 14, h: 14 },
        { x: 120, y: 20, w: 10, h: 11.2 },
      ]
    case 'hauling':
      // Speed lines low behind Yu, under any left-hand prop; Lively's are longer.
      return [{ x: 0, y: 86.5, w: 24, h: 15 }]
    default:
      return []
  }
}

// Outfit parts that stick out from the body, with their Lively swing.
export function outfitBoxes(outfit: Outfit | null): Box[] {
  switch (outfit) {
    case 'christmas':
      return [{ x: 94, y: 5, w: 15, h: 30 }]
    case 'spring':
      return [{ x: 83, y: 7, w: 18, h: 22 }]
    case 'may17':
      return [
        { x: 35, y: 3, w: 27, h: 18 },
        { x: 93, y: 71, w: 14, h: 10 },
      ]
    case 'autumn':
      return [{ x: 104, y: 76, w: 12, h: 21 }]
    case 'lucia':
      return [
        // Wreath and five candles, flames, halos and round caps included.
        // The wreath ends at x 105 so its cap stays left of the mood extras.
        { x: 30.5, y: 1, w: 77, h: 32.5 },
        // Gown band and sash on the bumper.
        { x: 24, y: 71.5, w: 92, h: 10 },
        // Bow and its swinging tails, right of the right wheel's hub.
        { x: 96, y: 72, w: 19.5, h: 21 },
      ]
    case 'halloween':
      // Witch hat: brim, cone and the bent tip with its Lively swing.
      return [{ x: 34, y: 0, w: 68.5, h: 36 }]
    default:
      return []
  }
}

// ---- The whole stage in CSS px --------------------------------------------

// Page chrome around the stage, an upper bound so the modelled stage is never
// wider than the real one. Measured in Chromium with a page scrollbar
// (PR #28 review): phones 313 px at 360 and 273 px at 320 (47 px), desktop
// 1200 px at 1280 (80 px, plus up to 15 px of scrollbar).
const CHROME = { phone: 48, desktop: 96 }

export interface StageLayout {
  width: number
  yu: Box
  // The bubbles (the talk column below the label row) and the label row.
  talk: Box
  labelRow: Box
  pause: Box
  celestial: Box | null
  bats: Box | null
  slot: Box
  pieces: Array<{ id: SetPieceId; box: Box }>
}

// extraHeight: how much taller than its minimum the stage is (a wrapped label
// or bubble makes it grow; on phones it is often 150–170 px high).
export function layoutStage(viewport: number, pieces: SetPiece[], sky: SkyState, outfit: Outfit | null, extraHeight = 0): StageLayout {
  const phone = viewport <= PHONE_MAX
  const m = phone ? phoneMetrics : desktopMetrics
  const W = viewport - (phone ? CHROME.phone : CHROME.desktop)
  const H = m.minHeight + extraHeight
  const yuH = (m.yuWidth * 110) / 140
  const yu = { x: m.pad, y: H - m.pad - yuH, w: m.yuWidth, h: yuH }
  const talkX = m.pad + m.yuWidth + m.gap
  const bubbleMargin = phone ? (pieces.length > 0 ? m.talkMargin : 0) : m.talkMargin
  const labelMargin = phone ? PAUSE_ROOM : m.talkMargin
  const talk = { x: talkX, y: m.pad, w: W - m.pad - bubbleMargin - talkX, h: H - 2 * m.pad }
  const labelRow = { x: talkX, y: m.pad, w: W - m.pad - labelMargin - talkX, h: PAUSE }
  const pause = { x: W - m.pad - PAUSE, y: m.pad, w: PAUSE, h: PAUSE }
  const darkNight = sky.sky === 'night' && !sky.lightNight
  const sunUp = sky.sky === 'morning' || sky.sky === 'day'
  const showBats = outfit === 'halloween' && sky.sky === 'night'
  const celestial = !(darkNight || sunUp)
    ? null
    : phone
      ? { ...skyCorner.phone.celestial }
      : { x: W - CELESTIAL_RIGHT - CELESTIAL, y: CELESTIAL_TOP * H, w: CELESTIAL, h: CELESTIAL }
  const bats = !showBats
    ? null
    : phone
      ? { ...skyCorner.phone.bats }
      : { x: W - CELESTIAL_RIGHT - CELESTIAL - BATS.clearance - BATS.w, y: BATS.top, w: BATS.w, h: BATS.h }
  const s = m.slot
  const slot = { x: W - s.right - s.w, y: H - s.bottom - s.h, w: s.w, h: s.h }
  // Right-aligned, standing on the slot's floor.
  let right = slot.x + slot.w
  const placed: StageLayout['pieces'] = []
  for (const p of [...pieces].reverse()) {
    const size = setPieceSizes[p.id]
    const w = size.w * s.scale
    const h = size.h * s.scale
    placed.unshift({ id: p.id, box: { x: right - w, y: slot.y + slot.h - h, w, h } })
    right -= w + s.gap
  }
  return { width: W, yu, talk, labelRow, pause, celestial, bats, slot, pieces: placed }
}

// CSS variables the stage sets so yu.css draws the zones from these numbers.
export const stageZoneVars = {
  '--yu-slot-w-desktop': `${desktopMetrics.slot.w}px`,
  '--yu-slot-h-desktop': `${desktopMetrics.slot.h}px`,
  '--yu-slot-right-desktop': `${desktopMetrics.slot.right}px`,
  '--yu-slot-bottom-desktop': `${desktopMetrics.slot.bottom}px`,
  '--yu-slot-scale-desktop': String(desktopMetrics.slot.scale),
  '--yu-slot-gap-desktop': `${desktopMetrics.slot.gap}px`,
  '--yu-talk-margin-desktop': `${desktopMetrics.talkMargin}px`,
  '--yu-slot-w-phone': `${phoneMetrics.slot.w}px`,
  '--yu-slot-h-phone': `${phoneMetrics.slot.h}px`,
  '--yu-slot-right-phone': `${phoneMetrics.slot.right}px`,
  '--yu-slot-bottom-phone': `${phoneMetrics.slot.bottom}px`,
  '--yu-slot-scale-phone': String(phoneMetrics.slot.scale),
  '--yu-slot-gap-phone': `${phoneMetrics.slot.gap}px`,
  '--yu-talk-margin-phone': `${phoneMetrics.talkMargin}px`,
} as CSSProperties
