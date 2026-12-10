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
  it('draws Yu at about 72 px wide on phones, with compact label, pause and bubble text', () => {
    const phone = block(read('yu/yu.css'), '@media (max-width: 1023px)')
    expect(phone).toMatch(/\.yu-stage__yu svg\s*\{[^}]*width:\s*72px/)
    expect(phone).toMatch(/\.ui-bubble__text\s*\{[^}]*font-size:\s*0\.8125rem/)
    // "Pause" beside the label on phones; the full name "Pause animation" contains it.
    expect(phone).toMatch(/\.yu-stage__pause-long\s*\{\s*display:\s*none/)
  })
})

describe('board reflow at 480 px and below (§11.10)', () => {
  const narrow = block(read('views/board.css'), '@media (max-width: 480px)')

  it('never removes the Status header from the accessibility tree', () => {
    expect(narrow).not.toMatch(/display:\s*none/)
    expect(narrow).not.toMatch(/visibility:\s*hidden/)
  })

  it('keeps each row on one line: route, then count and status (decision by General 2026-12-10)', () => {
    expect(narrow).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) auto auto/)
    expect(narrow).not.toMatch(/grid-column:\s*1 \/ -1/)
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
