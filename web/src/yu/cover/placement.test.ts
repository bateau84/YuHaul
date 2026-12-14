// The one large prop opposite Yu (Depot Board design §9.1 "Composition"). The
// drawn bounds table is checked against the browser by npm run test:after-hours.
import { describe, expect, it } from 'vitest'
import { items, poses } from './compose'
import { FRAME, POSTMARK, floats, itemBounds, placeItem } from './placement'

// Yu's figure spans about 100 card units from the hat to the casters.
const YU_HEIGHT = 100

describe('placeItem', () => {
  it('has bounds for every item', () => {
    expect(Object.keys(itemBounds).sort()).toEqual([...items].sort())
  })

  it.each(poses.map((p) => [p.name, p] as const))('%s: every prop is large, beside Yu and inside the card', (_, pose) => {
    for (const item of items) {
      const { box, side, scale } = placeItem(item, pose)
      const [x0, y0, x1, y1] = box
      // Large: at least 44 units, which is a quarter-size 160 px card's 24 px and about half Yu's height.
      expect(Math.max(x1 - x0, y1 - y0), `${item} size`).toBeGreaterThanOrEqual(44)
      expect(Math.max(x1 - x0, y1 - y0), `${item} size`).toBeLessThanOrEqual(60 * pose.scale + 0.5)
      expect(scale, item).toBeGreaterThanOrEqual(1.2)
      // Inside the card's safe frame (clear of the paper and of the rows a phone crop can cut).
      expect(x0, `${item} left`).toBeGreaterThanOrEqual(FRAME.left)
      expect(x1, `${item} right`).toBeLessThanOrEqual(FRAME.right)
      expect(y0, `${item} top`).toBeGreaterThanOrEqual(FRAME.top)
      expect(y1, `${item} bottom`).toBeLessThanOrEqual(FRAME.bottom)
      // Opposite Yu: clear of Yu's body, a centred Yu keeps the item's own side, an off-centre Yu leaves the other side.
      const yuLeft = 138 + pose.dx - 47 * pose.scale
      const yuRight = 138 + pose.dx + 47 * pose.scale
      if (side === 'left') expect(x1, `${item} left of Yu`).toBeLessThanOrEqual(yuLeft)
      else expect(x0, `${item} right of Yu`).toBeGreaterThanOrEqual(yuRight)
      if (pose.dx > 0) expect(side, item).toBe('left')
      if (pose.dx === 0) expect(side, item).toBe('left')
      // Yu off to the left leaves the prop on the right, unless a hanging prop would not fit clear of the postmark there.
      if (pose.dx < 0 && side === 'left') expect(floats(item), `${item} left of a left-leaning Yu`).toBe(true)
      // The Board's postmark covers the picture's top-right corner: no prop reaches it.
      expect(x1 <= POSTMARK.left || y0 >= POSTMARK.bottom, `${item} under the postmark`).toBe(true)
      expect(y1 - y0, item).toBeGreaterThan(0.4 * YU_HEIGHT * 0.5)
    }
  })

  it('a hanging prop stays clear of the postmark in every pose, on the left of a centred or right-leaning Yu', () => {
    for (const item of ['disco-ball', 'star', 'laser', 'balloon', 'pixel-heart'] as const)
      for (const pose of poses) {
        const { box } = placeItem(item, pose)
        expect(box[2] <= POSTMARK.left || box[1] >= POSTMARK.bottom, `${item} ${pose.name}`).toBe(true)
        if (pose.dx >= 0) expect(box[2], `${item} ${pose.name}`).toBeLessThan(138)
      }
  })

  it('stands a grounded prop on the ground and hangs a floating one from the top, never the other way round', () => {
    expect(placeItem('mug', poses[0]).box[3]).toBeCloseTo(138, 0)
    expect(placeItem('disco-ball', poses[0]).box[1]).toBeCloseTo(10, 0)
    for (const item of ['disco-ball', 'star', 'laser', 'balloon', 'pixel-heart'] as const) expect(floats(item), item).toBe(true)
    for (const item of ['mug', 'sax', 'banjo', 'coin', 'paper-plane', 'parcel'] as const) expect(floats(item), item).toBe(false)
  })

  it('the transform magnifies the part about its own anchor, so the box is where it is drawn', () => {
    for (const item of ['mug', 'banjo', 'disco-ball']) {
      const p = placeItem(item as never, poses[0])
      const m = p.transform.match(/translate\(([-\d.]+) ([-\d.]+)\) scale\(([-\d.]+)\) translate\(([-\d.]+) ([-\d.]+)\)/)!
      const [tx, ty, s, ox, oy] = m.slice(1).map(Number)
      const [x0, y0, x1, y1] = itemBounds[item as never]
      const mapped = [tx + s * (x0 + ox), ty + s * (y0 + oy), tx + s * (x1 + ox), ty + s * (y1 + oy)]
      mapped.forEach((v, i) => expect(v, `${item} ${i}`).toBeCloseTo(p.box[i], 0))
      expect(s).toBeCloseTo(p.scale, 1)
    }
  })
})
