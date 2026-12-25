import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Board, BoardRow } from '../components/ui'

// Phone layout (Depot Board design §7, §11.10). jsdom does not apply CSS, so the
// stylesheets are read directly; real layout is checked in a browser.
const read = (p: string) => readFileSync(join(process.cwd(), 'src', p), 'utf8')
const block = (css: string, media: string) => {
  const at = css.indexOf(media)
  expect(at, `${media} block`).toBeGreaterThanOrEqual(0)
  let depth = 0
  for (let i = css.indexOf('{', at); i < css.length; i++) {
    if (css[i] === '{') depth++
    if (css[i] === '}' && --depth === 0) return css.slice(at, i + 1)
  }
  return ''
}

describe('phone Yu stage (§7)', () => {
  it('draws Yu at about 72 px wide on phones, with compact label and bubble text', () => {
    const phone = block(read('yu/yu.css'), '@media (max-width: 1023px)')
    expect(phone).toMatch(/\.yu-stage__yu svg\s*\{[^}]*width:\s*72px/)
    expect(phone).toMatch(/\.ui-bubble__text\s*\{[^}]*font-size:\s*0\.8125rem/)
  })
})

describe('board reflow at 480 px and below (§11.10)', () => {
  const narrow = block(read('views/board.css'), '@media (max-width: 480px)')

  it('never removes the Status header from the accessibility tree', () => {
    // Only .board-narrow-none hides anything: words whose meaning stays in
    // the row (the "No entry →" link, the long countdown), §9.1 "The phone fold".
    const hiding = [...narrow.matchAll(/([^{}]+)\{([^{}]*display:\s*none[^{}]*)\}/g)].map((m) => m[1].trim())
    expect(hiding).toEqual(['.board-narrow-none', '.postcards__info .postcards__counter'])
    expect(narrow).not.toMatch(/visibility:\s*hidden/)
  })

  it('keeps each row on one line: route, then count and status (decision by General 2026-12-10)', () => {
    expect(narrow).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) auto auto/)
    // No board cell takes a line of its own.
    const boardRules = [...narrow.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].includes('ui-board'))
    expect(boardRules.length).toBeGreaterThan(0)
    for (const m of boardRules) expect(m[2], m[1].trim()).not.toMatch(/grid-column:\s*1 \/ -1/)
  })

  it('keeps table semantics with explicit roles, which a grid display cannot remove', () => {
    render(
      <Board caption="Departures" columns={['Route', 'Delivered', 'Status']}>
        <BoardRow cells={['01 Jazz', '+2', '● ON TIME']} />
      </Board>,
    )
    const table = screen.getByRole('table', { name: 'Departures' })
    expect(table).toHaveAttribute('role', 'table')
    expect(screen.getByRole('columnheader', { name: 'Status' })).toHaveAttribute('role', 'columnheader')
    expect(screen.getByRole('rowheader', { name: '01 Jazz' })).toHaveAttribute('role', 'rowheader')
    expect(screen.getByRole('cell', { name: '● ON TIME' })).toHaveAttribute('role', 'cell')
    for (const row of screen.getAllByRole('row')) expect(row).toHaveAttribute('role', 'row')
  })
})

// The Pause animation toggle (decision by General, §7, §8): a small icon in
// the stage corner, the same at every width.
describe('Yu stage pause toggle', () => {
  const yu = read('yu/yu.css')
  const rule = (sel: string) => yu.match(new RegExp(`\\n${sel.replace(/[.:]/g, (c) => `\\${c}`)}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
  const px = (r: string, prop: string) => Number(r.match(new RegExp(`(?:^|[;\\s])${prop}:\\s*(\\d+)(?:px)?[;\\s]`))?.[1] ?? NaN)

  it('is at least 24 × 24 CSS px (2.5.8) and has no text label class left', () => {
    const r = rule('.yu-stage__pause')
    expect(px(r, 'width')).toBeGreaterThanOrEqual(24)
    expect(px(r, 'height')).toBeGreaterThanOrEqual(24)
    expect(yu).not.toMatch(/yu-stage__pause-long/)
  })

  it('shows its tooltip on hover and keyboard focus, unless dismissed', () => {
    expect(yu).toMatch(/\.yu-stage__pause:hover:not\(\[data-tip='dismissed'\]\) \.yu-stage__tip,\s*\n?\s*\.yu-stage__pause:focus-visible:not\(\[data-tip='dismissed'\]\) \.yu-stage__tip/)
  })

  // The tooltip sits beside the toggle in the top row, never below it where
  // the bubbles are (review finding: below 1024 px it covered the bubble).
  it('places the tooltip to the left of the toggle, in the top row', () => {
    const tip = rule('.yu-stage__tip')
    expect(tip).toMatch(/right:\s*calc\(100% \+ 8px\)/)
    expect(tip).toMatch(/top:\s*50%/)
    expect(tip).toMatch(/transform:\s*translateY\(-50%\)/)
  })

  it('keeps the moon and sun clear of the toggle in the top-right corner', () => {
    const celestialRight = px(rule('.yu-celestial'), 'right')
    const toggleRight = px(rule('.yu-stage__pause'), 'right')
    // The toggle spans [right, right + width]; the moon starts beyond it.
    expect(celestialRight).toBeGreaterThan(toggleRight + px(rule('.yu-stage__pause'), 'width') + 4)
  })

  // 1.4.11: the icon against its fill, and the toggle's boundary against every
  // sky (morning, day, dusk, night, light night; the stage paints the same
  // skies in both themes). The fill and the ring are fixed colours, not theme
  // tokens, so the check holds in light and dark.
  it('meets 3:1 non-text contrast against every sky in both themes', () => {
    const lin = (c: number) => (c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    const lum = (hex: string) => {
      const n = parseInt(hex.slice(1), 16)
      return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
    }
    const ratio = (a: string, b: string) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
      return (hi + 0.05) / (lo + 0.05)
    }
    const r = rule('.yu-stage__pause')
    const fill = r.match(/background:\s*(#[0-9a-f]{6})/i)![1]
    const icon = r.match(/(?:^|[;\s])color:\s*(#[0-9a-f]{6})/i)![1]
    const ring = r.match(/box-shadow:\s*0 0 0 2px (#[0-9a-f]{6})/i)![1]
    expect(r).not.toMatch(/var\(/)
    expect(ratio(icon, fill)).toBeGreaterThanOrEqual(3)
    const skies = [...yu.matchAll(/\.yu-sky--[\w-]+\s*\{\s*background:\s*linear-gradient\(([^)]*)\)/g)]
    expect(skies).toHaveLength(5)
    for (const [, stops] of skies) {
      for (const sky of stops.match(/#[0-9a-f]{6}/gi)!) {
        expect(Math.max(ratio(fill, sky), ratio(ring, sky))).toBeGreaterThanOrEqual(3)
      }
    }
  })
})
