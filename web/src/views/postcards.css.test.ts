// The postcard fan stays inside its stack box at every width, and the text
// and buttons sit above it (Depot Board design §9.1; PR #40 review: from 500
// to 1023 px the last card behind covered the top of Next).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(process.cwd(), 'src/views/board.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const phone = css.split('@media (max-width: 1023px) {')[1].split('\n}\n')[0]
const narrow = css.split('@media (max-width: 399px) {')[1].split('\n}\n')[0]
const desktop = css.split('@media (max-width: 1023px) {')[0]

const rule = (block: string, selector: string) => {
  const m = [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((r) => r[1].trim() === selector)
  return m ? m[2] : ''
}
const px = (decl: string, prop: string) => Number(decl.match(new RegExp(`(?:^|[;\\s])${prop}:\\s*(-?[\\d.]+)px`))?.[1])
const fan = (block: string, cls: string) => {
  const m = (rule(block, cls) || rule(desktop, cls)).match(/rotate\((-?[\d.]+)deg\)(?: translate\((-?[\d.]+)px, (-?[\d.]+)px\))?/)!
  return { rot: Number(m[1]), tx: Number(m[2] ?? 0), ty: Number(m[3] ?? 0) }
}

// The rotated card's bounding box (transform-origin: centre; translate first).
function box(card: { left: number; top: number; w: number; h: number }, t: { rot: number; tx: number; ty: number }) {
  const [cx, cy, r] = [card.left + card.w / 2, card.top + card.h / 2, (t.rot * Math.PI) / 180]
  const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
    const [qx, qy] = [(sx * card.w) / 2 + t.tx, (sy * card.h) / 2 + t.ty]
    return [cx + qx * Math.cos(r) - qy * Math.sin(r), cy + qx * Math.sin(r) + qy * Math.cos(r)]
  })
  return { right: Math.max(...pts.map((p) => p[0])), bottom: Math.max(...pts.map((p) => p[1])) }
}

describe('postcard fan geometry', () => {
  it.each([
    ['desktop', [desktop]],
    ['phones (< 1024 px)', [phone, desktop]],
    ['narrow phones (< 400 px)', [narrow, phone, desktop]],
  ] as const)('%s: every card fits the stack box', (_, blocks) => {
    const block = blocks[0]
    const pick = (sel: string, prop: string) => blocks.map((b) => px(rule(b, sel), prop)).find((v) => !Number.isNaN(v))!
    const card = { left: pick('.postcard', 'left'), top: pick('.postcard', 'top'), w: pick('.postcard', 'width'), h: pick('.postcard', 'height') }
    const stack = { w: pick('.postcards__stack', 'width'), h: pick('.postcards__stack', 'height') }
    for (const cls of ['.postcard--top', '.postcard--behind-1', '.postcard--behind-2', '.postcard--behind-3']) {
      const b = box(card, fan(block, cls))
      expect(b.bottom, `${cls} bottom`).toBeLessThanOrEqual(stack.h)
      expect(b.right, `${cls} right`).toBeLessThanOrEqual(stack.w)
    }
  })

  it('narrow phones: a 128 × 72 picture and a stack at most 150 px wide', () => {
    expect(px(rule(narrow, '.postcards__stack'), 'width')).toBeLessThanOrEqual(150)
    expect(rule(narrow, '.postcard__picture')).toMatch(/height:\s*72px/)
    expect(px(rule(narrow, '.postcard'), 'width') - 12).toBe(128)
  })

  it('titles break between words, inside a word only as a last resort', () => {
    expect(rule(desktop, '.postcards__info')).toMatch(/overflow-wrap:\s*break-word/)
    expect(css).not.toMatch(/postcards[^{]*\{[^}]*(overflow-wrap:\s*anywhere|word-break:\s*break-all)/)
  })

  it('the text and buttons are layered above every card', () => {
    const z = (sel: string) => Number(rule(desktop, sel).match(/z-index:\s*(\d+)/)?.[1])
    const cards = ['.postcard--top', '.postcard--behind-1', '.postcard--behind-2', '.postcard--behind-3'].map(z)
    for (const sel of ['.postcards__info', '.postcards__controls']) {
      expect(rule(desktop, sel)).toMatch(/position:\s*relative/)
      expect(z(sel)).toBeGreaterThan(Math.max(...cards))
    }
  })
})
