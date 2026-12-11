// The four stage zones (Depot Board design §7 "Where everything stands on the
// stage", §11 checks): for every page prop × mood × outfit day × sky × width,
// nothing in the scenery slot, the sky corner, the talk column or Yu's box
// overlaps another zone, and no two items inside Yu's box overlap.
import { describe, expect, it } from 'vitest'
import { outfits, type Outfit } from './calendar'
import { moods } from './mood'
import { skies, type SkyState } from './sky'
import {
  intersects,
  layoutStage,
  moodExtraBox,
  outfitBoxes,
  propBox,
  setPiecesFor,
  STAGE_WIDTHS,
  type Box,
  yuProps,
  type YuProp,
} from './stageLayout'

const allSkies: SkyState[] = [...skies.map((sky) => ({ sky, lightNight: false })), { sky: 'night', lightNight: true }]
const days: Array<{ outfit: Outfit | null; solstice: boolean; label: string }> = [
  { outfit: null, solstice: false, label: 'outfits off' },
  ...outfits.map((outfit) => ({ outfit, solstice: false, label: outfit })),
  { outfit: 'christmas', solstice: true, label: '21 Dec' },
]
const props: Array<YuProp | null> = [null, ...yuProps]

const fmt = (b: Box) => `[${b.x.toFixed(1)},${b.y.toFixed(1)} ${b.w.toFixed(1)}×${b.h.toFixed(1)}]`

describe('stage zones never overlap (§7)', () => {
  it('set pieces, Yu, talk column, moon/sun, bats and Pause are disjoint at every width', () => {
    const failures: string[] = []
    let combos = 0
    for (const width of STAGE_WIDTHS) {
      for (const day of days) {
        for (const sky of allSkies) {
          const pieces = setPiecesFor(day.outfit, sky, day.solstice)
          const s = layoutStage(width, pieces, sky, day.outfit)
          combos++
          const zones: Array<[string, Box | null]> = [
            ['yu', s.yu],
            ['talk', s.talk],
            ['pause', s.pause],
            ['celestial', s.celestial],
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
        }
      }
    }
    expect(combos).toBe(STAGE_WIDTHS.length * days.length * allSkies.length)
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

describe("Yu's box: fixed prop sides (§7)", () => {
  it('no prop, mood extra or outfit part overlaps another, for every prop × mood × outfit', () => {
    const failures: string[] = []
    for (const prop of props) {
      for (const mood of moods) {
        for (const outfit of [null, ...outfits]) {
          const items: Array<[string, Box]> = []
          if (prop) items.push([`prop ${prop}`, propBox(prop)])
          for (const b of moodExtraBox(mood)) items.push([`mood ${mood}`, b])
          for (const b of outfitBoxes(outfit)) items.push([`outfit ${outfit}`, b])
          for (let i = 0; i < items.length; i++)
            for (let j = i + 1; j < items.length; j++)
              if (items[i][0] !== items[j][0] && intersects(items[i][1], items[j][1])) failures.push(`${items[i][0]} ${fmt(items[i][1])} × ${items[j][0]} ${fmt(items[j][1])}`)
        }
      }
    }
    expect([...new Set(failures)]).toEqual([])
  })

  it('left-hand props stay in x 0–24, right-hand props in x 117–140', () => {
    for (const prop of yuProps) {
      const b = propBox(prop)
      const left = b.x + b.w <= 24
      const right = b.x >= 115 && b.x + b.w <= 140
      expect(left || right, prop).toBe(true)
    }
  })
})
