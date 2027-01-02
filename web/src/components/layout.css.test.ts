import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// jsdom does not lay out, so read the stylesheet. Focus Not Obscured (WCAG
// 2.4.11, Depot Board design §11.8): the phone bottom bar never covers the
// focused element. The page scroll area must end above the fixed bar, so no
// focusable element can sit under it; padding inside the scroll area alone does
// not stop the browser scrolling a focused element behind the bar.
const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8')
const [mobile, rest] = css.split('@media (min-width: 1024px) {')
const desktop = rest.split('\n}\n')[0]
const px = (block: string, selector: string, prop: string) => {
  const rule = block.match(new RegExp(`\\n${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`))
  const m = rule?.[1].match(new RegExp(`${prop}:\\s*(\\d+)px`))
  return m ? Number(m[1]) : null
}

describe('phone bottom bar never covers the focused element (2.4.11)', () => {
  it('the layout reserves the bar height below the scroll area on phones and tablets', () => {
    const bar = px(mobile, '.bottom-nav', 'height')
    expect(bar).toBeGreaterThan(0)
    expect(px(mobile, '.layout', 'padding-bottom')).toBeGreaterThanOrEqual(bar!)
  })

  it('the reservation is removed on desktop, where there is no bottom bar', () => {
    expect(desktop).toMatch(/\.bottom-nav,[\s\S]*display:\s*none/)
    expect(px(desktop, '  .layout', 'padding-bottom')).toBe(0)
  })
})

const rule = (selector: string) =>
  css.match(new RegExp(`\\n${selector.replace(/[.>*]/g, (c) => `\\${c}`)}\\s*\\{([^}]*)\\}`))?.[1] ?? ''

describe('one scroll area and one page column', () => {
  // Absolutely positioned descendants (visually hidden radios, .sr-only text)
  // whose containing block is the document escape the scroll area's clip and
  // make the document scroll too: a second scrollbar. The scroll area must be
  // their containing block.
  it('the scroll area is the containing block of everything inside it', () => {
    expect(rule('.main-scroll')).toMatch(/position:\s*relative/)
  })

  // Centring each page child with auto margins breaks as soon as a child sets
  // its own margin shorthand (the haul header line, the count strip). One
  // wrapper owns the column; children keep their own margins.
  it('a single page column wrapper owns the width and centring', () => {
    expect(css).not.toMatch(/\.main-scroll\s*>\s*\*/)
    expect(rule('.page-column')).toMatch(/max-width:\s*1200px/)
    expect(rule('.page-column')).toMatch(/margin:\s*0 auto/)
  })
})

describe('selected radio keeps keyboard focus visible', () => {
  it('uses a ring contrasting with the selected ink background', () => {
    const selectedFocus = css.match(/\.ui-segmented__option:has\(input:checked\):has\(input:focus-visible\)\s*\{([^}]*)\}/)?.[1]
    expect(selectedFocus).toMatch(/outline-color:\s*var\(--paper\)/)
  })
})
