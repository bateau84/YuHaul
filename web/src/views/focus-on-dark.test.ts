import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The board is dark in both themes, so the ink focus ring (#2b1a05 in light)
// is about 1.2:1 there. Depot Board design §10.2 `focus-on-dark`, §9.1 fold
// rule 1, §11 item 7. jsdom does not apply stylesheets, so read index.css; the
// headless browser check covers the rendered ring. Token contrast is checked
// in contrast.test.ts.
const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
// One level of nesting: an at-rule block holding plain rules.
const atRule = /@[^{}]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g
const base = css.replace(atRule, '')
const hasBlock = css.match(atRule)?.find((b) => b.startsWith('@supports selector(:has(*))')) ?? ''
const light = css.split('@media (prefers-color-scheme: dark)')[0]
const dark = css.split('@media (prefers-color-scheme: dark)')[1].split('\n}\n')[0]

const token = (block: string, name: string) => block.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1]
// The declarations of the rule whose selector list contains `selector`, in
// `block` only (base: outside every at-rule).
const rule = (block: string, selector: string) =>
  [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => m[1].split(',').map((s) => s.trim()).includes(selector))?.[2] ?? ''
const outside = /outline:\s*2px solid var\(--focus-on-dark\);[\s\S]*outline-offset:\s*2px/

describe('focus-on-dark ring on the board surfaces (§10.2)', () => {
  it('is cream #fff3e0 in both themes', () => {
    expect(token(light, 'focus-on-dark')).toBe('#fff3e0')
    // The board stays dark in dark mode, so the token is not themed.
    expect(token(dark, 'focus-on-dark')).toBeUndefined()
  })

  it.each(['.ui-board', '.ui-count-strip'])('every control on %s draws its own ring outside, 2 px offset, without :has()', (surface) => {
    expect(rule(base, `${surface} :focus-visible`)).toMatch(outside)
  })

  it.each([
    ['.ui-board__row:has(th :focus-visible)', '.ui-board__row th :focus-visible'],
    ['.ui-count-strip__item:has(:focus-visible)', '.ui-count-strip__item :focus-visible'],
  ])('where :has() works, %s draws the ring inside its edge and the control none', (block, control) => {
    const r = rule(hasBlock, block)
    expect(r).toMatch(/outline:\s*2px solid var\(--focus-on-dark\)/)
    expect(r).toMatch(/outline-offset:\s*-2px/)
    expect(rule(hasBlock, control)).toMatch(/outline:\s*none/)
    // Not in the base rules: without :has() the control keeps its own ring.
    expect(rule(base, control)).toBe('')
  })

  it('a second link in a row (No entry →) keeps its own outside ring, so Tab between the two links moves the ring', () => {
    const rules = (block: string) =>
      [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selectors: m[1].split(',').map((x) => x.trim()), decl: m[2] }))
    // No rule, in either block, removes the ring of a link in a td.
    for (const block of [base, hasBlock]) {
      for (const r of rules(block).filter((r) => /outline:\s*none/.test(r.decl))) {
        expect(r.selectors).not.toContain('.ui-board__row :focus-visible')
        expect(r.selectors).not.toContain('.ui-board__row td :focus-visible')
      }
    }
    // The row ring follows only the row-header cell's control.
    const ring = rules(hasBlock).find((r) => /outline-offset:\s*-2px/.test(r.decl))!
    expect(ring.selectors.filter((x) => x.startsWith('.ui-board__row'))).toEqual(['.ui-board__row:has(th :focus-visible)'])
    expect(rule(base, '.ui-board :focus-visible')).toMatch(outside)
  })

  it('light surfaces keep the ink ring', () => {
    expect(rule(base, ':focus-visible')).toMatch(/outline:\s*2px solid var\(--ink\)/)
  })
})
