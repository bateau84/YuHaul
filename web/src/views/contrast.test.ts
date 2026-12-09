import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// jsdom does not apply index.css, so read the stylesheet and check the colours.
const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8')

const lin = (c: number) => (c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
}
function ratio(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const light = css.split('@media (prefers-color-scheme: dark)')[0]
const dark = css.split('@media (prefers-color-scheme: dark)')[1].split('\n}\n')[0]
const v = (block: string, name: string) => block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))![1]

describe('colour contrast (WCAG 1.4.3, 4.5:1)', () => {
  it('.form-error uses the error text colour, not the status colour', () => {
    expect(css).toMatch(/\.form-error\s*\{\s*color:\s*var\(--color-text-error\)/)
  })
  it('error text reaches 4.5:1 on the card in light and dark', () => {
    expect(ratio(v(light, '--color-text-error'), v(light, '--color-surface-card'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(v(dark, '--color-text-error'), v(dark, '--color-surface-card'))).toBeGreaterThanOrEqual(4.5)
  })
  it('the mobile More button uses the bar surface and the app text colour, not the browser face', () => {
    const rule = css.match(/\nbutton\.bottom-nav-link\s*\{([^}]*)\}/)![1]
    expect(rule).toMatch(/background:\s*var\(--color-surface-elevated\)/)
    expect(rule).toMatch(/color:\s*var\(--color-text-primary\)/)
    // The bar itself is painted with --color-surface-elevated.
    expect(css).toMatch(/\.bottom-nav\s*\{[^}]*background:\s*var\(--color-surface-elevated\)/)
    for (const block of [light, dark]) {
      expect(ratio(v(block, '--color-text-primary'), v(block, '--color-surface-elevated'))).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('the More button shows a visible focus ring', () => {
    expect(css).toMatch(/button\.bottom-nav-link:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--color-focus-ring\)/)
    expect(ratio(v(light, '--color-focus-ring'), v(light, '--color-surface-elevated'))).toBeGreaterThanOrEqual(3)
  })
  it('dialogs take the app text colour instead of the browser black', () => {
    expect(css).toMatch(/dialog\.card\s*\{\s*color:\s*var\(--color-text-primary\)/)
    expect(ratio(v(dark, '--color-text-primary'), v(dark, '--color-surface-card'))).toBeGreaterThanOrEqual(4.5)
  })
})

// Depot Board tokens (design docs/design/depot-board-redesign §10.2).
describe('Depot Board token contrast (§10.2)', () => {
  const T = (name: string, block = light) => v(block, `--${name}`)
  const AA = 4.5
  it.each([
    ['ink', 'paper', AA],
    ['ink-muted', 'paper', AA],
    ['ink-muted', 'panel', AA],
    ['ink-faint', 'paper', AA],
    ['orange-text', 'paper', AA],
    ['danger-text', 'paper', AA],
    ['board-text', 'board', AA],
    ['board-muted', 'board', AA],
    ['board-muted', 'board-cell', AA],
    ['board-text', 'board-cell', AA],
    ['board-ok', 'board-cell', AA],
    ['board-warn', 'board-cell', AA],
    ['board-bad', 'board-cell', AA],
    ['ok-chip-fg', 'ok-chip-bg', AA],
    ['warn-chip-fg', 'warn-chip-bg', AA],
    ['bad-chip-fg', 'bad-chip-bg', AA],
    ['neutral-chip-fg', 'neutral-chip-bg', AA],
    // Non-text (SC 1.4.11): switch tracks, both states.
    ['switch-on', 'paper', 3],
    ['ink-faint', 'panel', 3],
    ['ink', 'paper', 3], // focus outline
  ])('light: %s on %s ≥ %s:1', (fg, bg, min) => {
    expect(ratio(T(fg), T(bg))).toBeGreaterThanOrEqual(min)
  })

  it('text on orange is ink (≥ 4.5:1) and never white', () => {
    expect(ratio(T('ink'), T('orange'))).toBeGreaterThanOrEqual(AA)
    expect(ratio('#ffffff', T('orange'))).toBeLessThan(3) // why white is banned
    for (const sel of ['\\.ui-button--primary', '\\.button--primary']) {
      const rule = css.match(new RegExp(`\\n${sel}\\s*\\{([^}]*)\\}`))![1]
      expect(rule).toMatch(/background:\s*var\(--orange\)/)
      expect(rule).toMatch(/color:\s*#2b1a05/)
    }
  })

  it('switch off tracks use ink-faint, on tracks switch-on', () => {
    expect(css).toMatch(/\.ui-switch__track\s*\{[^}]*background:\s*var\(--ink-faint\)/)
    expect(css).toMatch(/\.switch-track\s*\{[^}]*background:\s*var\(--ink-faint\)/)
  })

  it.each([
    ['ink', 'paper', AA],
    ['ink', 'panel', AA],
    ['ink-muted', 'paper', AA],
    ['ink-muted', 'panel', AA],
    ['ink-faint', 'paper', AA],
    ['orange-text', 'paper', AA],
    ['danger-text', 'paper', AA],
    ['danger-text', 'panel', AA],
    ['switch-on', 'paper', 3],
    ['ink-faint', 'panel', 3],
  ])('dark: %s on %s ≥ %s:1', (fg, bg, min) => {
    expect(ratio(T(fg, dark), T(bg, dark))).toBeGreaterThanOrEqual(min)
  })

  it('dark mode: segmented selection (paper on ink) and the skip link stay readable', () => {
    expect(ratio(T('paper', dark), T('ink', dark))).toBeGreaterThanOrEqual(AA)
    expect(ratio(T('paper'), T('ink'))).toBeGreaterThanOrEqual(AA)
  })
})
