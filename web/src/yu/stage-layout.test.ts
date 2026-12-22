// The four stage zones (Depot Board design §7 "Where everything stands on the
// stage", §11 checks): for every page prop × mood × outfit day × sky × width,
// nothing in the scenery slot, the sky corner, the talk column or Yu's box
// overlaps another zone, and no two items inside Yu's box overlap.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { outfits, type Outfit } from './calendar'
import { moods } from './mood'
import { skies, type SkyState } from './sky'
import {
  intersects,
  layoutStage,
  moodExtraBox,
  outfitBoxes,
  propBoxes,
  wrenchTurnBoxes,
  type StageLayout,
  setPiecesFor,
  STAGE_WIDTHS,
  skyCorner,
  desktopMetrics,
  phoneMetrics,
  type Box,
  yuProps,
  type YuProp,
  shelfSlot,
  yuLooks,
  defaultShelfBox,
} from './stageLayout'

// The stage grows when the label or a bubble wraps (on phones it is often
// 150–170 px high, not 96): check the minimum and taller stages.
const STAGE_EXTRA_HEIGHTS = [0, 30, 70, 120]
const allSkies: SkyState[] = [...skies.map((sky) => ({ sky, lightNight: false })), { sky: 'night', lightNight: true }]
const days: Array<{ outfit: Outfit | null; solstice: boolean; label: string }> = [
  { outfit: null, solstice: false, label: 'outfits off' },
  ...outfits.map((outfit) => ({ outfit, solstice: false, label: outfit })),
  { outfit: 'christmas', solstice: true, label: '21 Dec' },
]
const props: Array<YuProp | null> = [null, ...yuProps]

const fmt = (b: Box) => `[${b.x.toFixed(1)},${b.y.toFixed(1)} ${b.w.toFixed(1)}×${b.h.toFixed(1)}]`

describe('stage zones never overlap (§7)', () => {
  it('the modelled stage is never wider than the real one (scrollbar included)', () => {
    // Measured in Chromium with a page scrollbar (PR #28 review): 313 and 273 px.
    expect(layoutStage(360, [], { sky: 'day', lightNight: false }, null).width).toBeLessThanOrEqual(313)
    expect(layoutStage(320, [], { sky: 'day', lightNight: false }, null).width).toBeLessThanOrEqual(273)
  })

  it('set pieces, Yu, talk column, moon/sun, bats and Pause are disjoint at every width', () => {
    const failures: string[] = []
    let combos = 0
    for (const width of STAGE_WIDTHS) {
      for (const day of days) {
        for (const sky of allSkies) {
          const pieces = setPiecesFor(day.outfit, sky, day.solstice)
          for (const extra of STAGE_EXTRA_HEIGHTS) {
          const s = layoutStage(width, pieces, sky, day.outfit, extra)
          combos++
          const zones: Array<[string, Box | null]> = [
            ['yu', s.yu],
            ['talk', s.talk],
            ['label row', s.labelRow],
            ['pause', s.pause],
            ['celestial', s.celestial],
            ['bats', s.bats],
          ]
          for (const piece of s.pieces) {
            if (!(piece.box.x >= s.slot.x - 0.01 && piece.box.x + piece.box.w <= s.slot.x + s.slot.w + 0.01)) failures.push(`${width}/${day.label}: ${piece.id} wider than the slot`)
            for (const [name, z] of zones) if (z && intersects(piece.box, z)) failures.push(`${width}/${day.label}/${sky.sky}: ${piece.id} ${fmt(piece.box)} hits ${name} ${fmt(z)}`)
          }
          for (let i = 0; i < s.pieces.length; i++)
            for (let j = i + 1; j < s.pieces.length; j++)
              if (intersects(s.pieces[i].box, s.pieces[j].box)) failures.push(`${width}/${day.label}: set pieces overlap`)
          if (s.bats && s.celestial && intersects(s.bats, s.celestial)) failures.push(`${width}/${day.label}: bats cross the moon`)
          if (s.bats && s.celestial && s.bats.x + s.bats.w > s.celestial.x - 8 + 0.01) failures.push(`${width}/${day.label}: bats closer than 8 px to the moon`)
          if (s.celestial && s.pieces.length > 0 && s.slot.y - (s.celestial.y + s.celestial.h) < 10) failures.push(`${width}: sky corner within 10 px of the slot`)
          if (intersects(s.yu, s.talk)) failures.push(`${width}: Yu overlaps the talk column`)
          if (s.celestial && intersects(s.celestial, s.pause)) failures.push(`${width}: moon/sun under Pause`)
          // §7 part 2: no label or bubble ever covers the moon, sun or bats.
          for (const [name, box] of [['celestial', s.celestial], ['bats', s.bats]] as const) {
            if (!box) continue
            for (const [tn, t] of [['talk', s.talk], ['label row', s.labelRow], ['pause', s.pause]] as const)
              if (intersects(box, t)) failures.push(`${width}/${day.label}/${sky.sky}+${extra}: ${name} ${fmt(box)} under ${tn} ${fmt(t)}`)
          }
          }
        }
      }
    }
    expect(combos).toBe(STAGE_WIDTHS.length * days.length * allSkies.length * STAGE_EXTRA_HEIGHTS.length)
    expect(failures).toEqual([])
  })

  it('21 Dec shows tree and lantern side by side in the slot, at desktop and phone sizes', () => {
    const sky: SkyState = { sky: 'night', lightNight: false }
    for (const width of [1280, 360]) {
      const s = layoutStage(width, setPiecesFor('christmas', sky, true), sky, 'christmas')
      expect(s.pieces.map((p) => p.id)).toEqual(['lantern', 'tree'])
      expect(intersects(s.pieces[0].box, s.pieces[1].box)).toBe(false)
    }
  })

  it('the Halloween pumpkin stands in the slot, not in Yu\'s hand', () => {
    expect(setPiecesFor('halloween', { sky: 'day', lightNight: false }, false).map((p) => p.id)).toEqual(['pumpkin'])
    expect(outfitBoxes('halloween').every((b) => b.x + b.w <= 117)).toBe(true)
  })
})

describe('the sky corner on phones and the desktop talk margin (§7 part 2)', () => {
  const halloweenNight: SkyState = { sky: 'night', lightNight: false }
  const day: SkyState = { sky: 'day', lightNight: false }
  const phoneStage = (width: number, sky: SkyState, extra = 0) => layoutStage(width, setPiecesFor('halloween', sky, false), sky, 'halloween', extra)

  it.each([360, 320])('%i px: the moon (20 px) and the bats sit in the strip above Yu, at least 5 px clear of its box', (width) => {
    for (const extra of STAGE_EXTRA_HEIGHTS) {
      const s = phoneStage(width, halloweenNight, extra)
      expect(s.celestial).toEqual({ x: 52, y: 6, w: 20, h: 20 })
      expect(s.bats).toEqual({ x: 12, y: 10, w: 28, h: 11 })
      for (const b of [s.celestial!, s.bats!]) {
        expect(b.y + b.h + 5, `${width}+${extra}`).toBeLessThanOrEqual(s.yu.y)
        expect(b.x >= s.yu.x && b.x + b.w <= s.yu.x + s.yu.w).toBe(true)
      }
    }
    // The sun takes the moon's place by day; the top-right corner holds only Pause.
    expect(phoneStage(width, day).celestial).toEqual({ x: 52, y: 6, w: 20, h: 20 })
  })

  it('phones: the label row keeps only Pause\'s 36 px; bubbles keep the slot\'s 36 px only while a set piece is shown', () => {
    const withPiece = phoneStage(360, halloweenNight)
    const none = layoutStage(360, [], day, null)
    const right = (b: Box) => b.x + b.w
    expect(right(withPiece.labelRow)).toBe(withPiece.width - phoneMetrics.pad - 36)
    expect(right(none.labelRow)).toBe(none.width - phoneMetrics.pad - 36)
    expect(right(withPiece.talk)).toBe(withPiece.width - phoneMetrics.pad - 36)
    expect(right(none.talk)).toBe(none.width - phoneMetrics.pad)
  })

  it('desktop: the talk column always keeps 152 px on the right, clear of Pause, the moon, the bats and the slot', () => {
    for (const width of [1280, 1024]) {
      for (const sky of allSkies) {
        for (const outfit of [null, 'halloween', 'christmas'] as const) {
          const s: StageLayout = layoutStage(width, setPiecesFor(outfit, sky, false), sky, outfit, 120)
          expect(s.talk.x + s.talk.w).toBe(s.width - desktopMetrics.pad - 152)
          expect(s.labelRow.x + s.labelRow.w).toBe(s.width - desktopMetrics.pad - 152)
          for (const z of [s.pause, s.celestial, s.bats, s.slot]) if (z) expect(intersects(s.talk, z)).toBe(false)
        }
      }
    }
  })
})

describe('holiday outfits stay clear of the face and the mood extras (§6.4 "Holiday outfits")', () => {
  // The face window (eyes and mouth) and the upper-right mood-extras corner.
  const FACE: Box = { x: 38, y: 40, w: 64, h: 28 }
  const EXTRAS_CORNER: Box = { x: 108, y: 0, w: 32, h: 36 }

  it.each(['lucia', 'halloween'] as const)('%s: every part, with its Lively swing, misses the face and the corner', (outfit) => {
    const boxes = outfitBoxes(outfit)
    expect(boxes.length).toBeGreaterThan(0)
    for (const b of boxes) {
      expect(intersects(b, FACE), `${fmt(b)} over the face`).toBe(false)
      expect(intersects(b, EXTRAS_CORNER), `${fmt(b)} in the mood-extras corner`).toBe(false)
      // Inside Yu's box, and never beyond the body's sides where props are held.
      expect(b.x >= 24 && b.x + b.w <= 116 && b.y >= 0 && b.y + b.h <= 110, fmt(b)).toBe(true)
    }
  })

  it('Lucia day: the tree and one candle stand side by side in the slot, at desktop and phone sizes', () => {
    for (const sky of allSkies) {
      expect(setPiecesFor('lucia', sky, false).map((p) => p.id)).toEqual(['tree', 'candle'])
      // The candle burns at every hour; the tree lights up at dusk and night.
      expect(setPiecesFor('lucia', sky, false)[1].lit).toBe(true)
    }
    const sky: SkyState = { sky: 'night', lightNight: false }
    for (const width of [1280, 360]) {
      const s = layoutStage(width, setPiecesFor('lucia', sky, false), sky, 'lucia')
      expect(intersects(s.pieces[0].box, s.pieces[1].box)).toBe(false)
      for (const p of s.pieces) expect(p.box.x >= s.slot.x && p.box.x + p.box.w <= s.slot.x + s.slot.w).toBe(true)
    }
  })
})

describe("Yu's box: fixed prop sides (§7)", () => {
  // Hauling's speed lines pass behind the workshop's toolbox: the prop layer
  // is drawn after the mood extras (yu-stage.test.tsx checks the order).
  const behindToolbox = (a: string, b: string) => [a, b].includes('prop workshop') && [a, b].includes('mood hauling')
  it('no prop, mood extra or outfit part overlaps another, for every prop × mood × outfit', () => {
    const failures: string[] = []
    for (const look of yuLooks)
    for (const prop of props) {
      for (const mood of moods) {
        for (const outfit of [null, ...outfits]) {
          const items: Array<[string, Box]> = []
          if (prop) for (const b of propBoxes(prop, look)) items.push([`prop ${prop}`, b])
          // The TV cart's default three parcels, wherever no prop takes the shelf.
          if (look === 'tv-cart' && prop !== 'parcels' && prop !== 'workshop') items.push(['shelf parcels', defaultShelfBox])
          for (const b of moodExtraBox(mood)) items.push([`mood ${mood}`, b])
          for (const b of outfitBoxes(outfit)) items.push([`outfit ${outfit}`, b])
          for (let i = 0; i < items.length; i++)
            for (let j = i + 1; j < items.length; j++)
              if (items[i][0] !== items[j][0] && intersects(items[i][1], items[j][1]) && !behindToolbox(items[i][0], items[j][0])) failures.push(`${items[i][0]} ${fmt(items[i][1])} × ${items[j][0]} ${fmt(items[j][1])}`)
        }
      }
    }
    expect([...new Set(failures)]).toEqual([])
  })

  it('left-hand props stay in x 0–24, right-hand props in x 117–140, shelf props in the TV cart\'s shelf slot', () => {
    const inShelf = (b: Box) => b.x >= shelfSlot.x && b.x + b.w <= shelfSlot.x + shelfSlot.w && b.y >= shelfSlot.y && b.y + b.h <= 97
    for (const look of yuLooks)
    for (const prop of yuProps) {
      for (const b of propBoxes(prop, look)) {
        if (look === 'tv-cart' && (prop === 'parcels' || prop === 'workshop') && inShelf(b)) continue
        // The wrench's head reaches x 26.5 beside the body's rounded corner,
        // below every hat brim (§7 workshop props).
        const left = b.x >= 0 && b.x + b.w <= (prop === 'workshop' ? 26.5 : 24)
        const right = b.x >= 115 && b.x + b.w <= 140
        expect(left || right, `${prop} ${fmt(b)}`).toBe(true)
      }
    }
  })

  it('the workshop: wrench in the left hand, the toolbox on the ground (Classic) or the shelf (TV cart), the head below Proud\'s sparkle', () => {
    const [head, handle, toolbox] = propBoxes('workshop', 'classic')
    expect(toolbox.y + toolbox.h).toBeGreaterThanOrEqual(101)
    expect(toolbox.y + toolbox.h).toBeLessThanOrEqual(110)
    const shelfBox = propBoxes('workshop', 'tv-cart')[2]
    expect(shelfBox.x >= shelfSlot.x && shelfBox.x + shelfBox.w <= shelfSlot.x + shelfSlot.w).toBe(true)
    expect(propBoxes('workshop', 'tv-cart').slice(0, 2)).toEqual([head, handle])
    const sparkle = moodExtraBox('proud')[0]
    for (const b of [head, handle]) expect(intersects(b, sparkle), fmt(b)).toBe(false)
    // Never over the eyes or mouth, never past the face window.
    const FACE: Box = { x: 38, y: 40, w: 64, h: 28 }
    for (const look of yuLooks) for (const b of propBoxes('workshop', look)) expect(intersects(b, FACE)).toBe(false)
  })

  it('the wrench turn (Ready, Lively) stays inside Yu\'s box and clear of every outfit part', () => {
    for (const b of wrenchTurnBoxes()) {
      expect(b.x >= 0 && b.y >= 0 && b.x + b.w <= 140 && b.y + b.h <= 110, fmt(b)).toBe(true)
      for (const outfit of outfits) for (const o of outfitBoxes(outfit)) expect(intersects(b, o), `${outfit} ${fmt(o)} × ${fmt(b)}`).toBe(false)
      for (const m of moodExtraBox('ready')) expect(intersects(b, m)).toBe(false)
    }
  })
})

describe('the model and yu.css agree (§7)', () => {
  const css = readFileSync(join(process.cwd(), 'src/yu/yu.css'), 'utf8')
  it('sky corner, Yu size and stage padding are the numbers the model checks', () => {
    const c = skyCorner
    expect(css).toContain(`.yu-celestial { position: absolute; top: ${c.celestialTop * 100}%; right: ${c.celestialRight}px; width: ${c.celestial}px; height: ${c.celestial}px;`)
    expect(css).toContain(`.yu-bats { top: ${c.bats.top}px; right: calc(${c.celestialRight}px + ${c.celestial}px + ${c.bats.clearance}px);`)
    expect(css).toMatch(new RegExp(`\\.yu-stage__pause \\{[^}]*width: ${c.pause}px;\\s*height: ${c.pause}px;`))
    expect(css).toMatch(new RegExp(`\\.yu-stage \\{[^}]*min-height: ${desktopMetrics.minHeight}px;\\s*padding: 10px ${desktopMetrics.pad}px;`))
    expect(css).toContain(`.yu-stage { min-height: ${phoneMetrics.minHeight}px; padding: ${phoneMetrics.pad}px; gap: ${phoneMetrics.gap}px; }`)
    expect(css).toContain(`.yu-stage__yu svg { width: ${phoneMetrics.yuWidth}px; height: auto; }`)
    const p = skyCorner.phone
    expect(css).toContain(`.yu-celestial { top: ${p.celestial.y}px; left: ${p.celestial.x}px; right: auto; width: ${p.celestial.w}px; height: ${p.celestial.h}px; }`)
    expect(css).toContain(`.yu-bats { top: ${p.bats.y}px; left: ${p.bats.x}px; right: auto; width: ${p.bats.w}px; height: ${p.bats.h}px; }`)
  })

  it('the talk margins are applied where the model puts them', () => {
    expect(desktopMetrics.talkMargin).toBe(152)
    expect(phoneMetrics.talkMargin).toBe(36)
    const desktop = css.split('@media (min-width: 1024px) {')[1].split('\n}\n')[0]
    const phone = css.split('@media (max-width: 1023px) {')[1].split('\n}\n')[0]
    // Desktop: the talk column's two rows keep the margin (the column itself
    // has none, so Pause sits in the stage's corner).
    expect(desktop).toMatch(/\.yu-stage__top,\s*\.yu-stage__top:has\(\.yu-stage__pause\),\s*\.yu-stage__bubbles \{ padding-right: var\(--yu-talk-margin\); \}/)
    expect(css).not.toMatch(/\.yu-stage__talk \{[^}]*padding-right/)
    expect(phone).toContain('.yu-stage--slot .yu-stage__bubbles { padding-right: var(--yu-talk-margin); }')
    expect(css).not.toMatch(/\.yu-stage--slot \.yu-stage__talk \{/)
  })
})
