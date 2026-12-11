import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The board is dark in both themes, so the ink focus ring (#2b1a05 in light)
// is about 1.2:1 there. Depot Board design §10.2 `focus-on-dark`, §9.1 fold
// rule 1, §11 item 7. jsdom does not apply stylesheets, so read index.css; the
// headless browser check covers the rendered ring.
const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const light = css.split('@media (prefers-color-scheme: dark)')[0]
const dark = css.split('@media (prefers-color-scheme: dark)')[1].split('\n}\n')[0]

const lin = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const token = (block: string, name: string) => block.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1]
const rule = (selector: string) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => m[1].split(',').map((s) => s.trim()).includes(selector))?.[2] ?? ''

describe('focus-on-dark ring on the board surfaces (§10.2)', () => {
  it('is cream #fff3e0 in both themes and ≥ 3:1 on board and board-cell', () => {
    expect(token(light, 'focus-on-dark')).toBe('#fff3e0')
    // The board stays dark in dark mode, so the token is not themed.
    expect(token(dark, 'focus-on-dark')).toBeUndefined()
    for (const surface of ['board', 'board-cell']) {
      expect(ratio('#fff3e0', token(light, surface)!)).toBeGreaterThanOrEqual(3)
    }
  })

  it.each(['.ui-board__row', '.ui-count-strip__item'])('%s draws the ring inside its own edge when it holds focus', (block) => {
    const r = rule(`${block}:has(:focus-visible)`)
    expect(r).toMatch(/outline:\s*2px solid var\(--focus-on-dark\)/)
    expect(r).toMatch(/outline-offset:\s*-2px/)
    // The control inside draws no second ring of its own.
    expect(rule(`${block} :focus-visible`)).toMatch(/outline:\s*none/)
  })

  it.each(['.ui-board', '.ui-count-strip'])('inline links on %s use the same colour outside, 2 px offset', (surface) => {
    const r = rule(`${surface} :focus-visible`)
    expect(r).toMatch(/outline:\s*2px solid var\(--focus-on-dark\)/)
    expect(r).toMatch(/outline-offset:\s*2px/)
  })

  it('light surfaces keep the ink ring', () => {
    expect(rule(':focus-visible')).toMatch(/outline:\s*2px solid var\(--ink\)/)
  })
})
