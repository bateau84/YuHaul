import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BAT_COLOUR, LIGHT_EXTRA, WITCH } from '../yu/palette'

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
    expect(css).toMatch(/\.form-error\s*\{\s*color:\s*var\(--danger-text\)/)
  })
  it('error text reaches 4.5:1 on the card in light and dark', () => {
    expect(ratio(v(light, '--danger-text'), v(light, '--panel'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(v(dark, '--danger-text'), v(dark, '--panel'))).toBeGreaterThanOrEqual(4.5)
  })
  it('the mobile More button uses the bar surface and the app text colour, not the browser face', () => {
    const rule = css.match(/\nbutton\.bottom-nav-link\s*\{([^}]*)\}/)![1]
    expect(rule).toMatch(/background:\s*var\(--nav-surface\)/)
    expect(rule).toMatch(/color:\s*var\(--ink\)/)
    // The bar itself is painted with --nav-surface.
    expect(css).toMatch(/\.bottom-nav\s*\{[^}]*background:\s*var\(--nav-surface\)/)
    for (const block of [light, dark]) {
      expect(ratio(v(block, '--ink'), v(block, '--nav-surface'))).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('the More button shows a visible focus ring', () => {
    expect(css).toMatch(/button\.bottom-nav-link:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--ink\)/)
    expect(ratio(v(light, '--ink'), v(light, '--nav-surface'))).toBeGreaterThanOrEqual(3)
  })
  it('dialogs take the app text colour instead of the browser black', () => {
    expect(css).toMatch(/dialog\.card\s*\{\s*color:\s*var\(--ink\)/)
    expect(ratio(v(dark, '--ink'), v(dark, '--panel'))).toBeGreaterThanOrEqual(4.5)
  })
})

// Depot Board tokens (design docs/design/design-spec/depot-board-redesign.md §10.2).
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

  it('the in-progress chip (info) reaches 4.5:1 in light mode', () => {
    expect(ratio(T('info-chip-fg'), T('info-chip-bg'))).toBeGreaterThanOrEqual(AA)
    expect(ratio(T('orange-text-hover'), T('paper'))).toBeGreaterThanOrEqual(AA)
  })

  it('dark mode: segmented selection (paper on ink) and the skip link stay readable', () => {
    expect(ratio(T('paper', dark), T('ink', dark))).toBeGreaterThanOrEqual(AA)
    expect(ratio(T('paper'), T('ink'))).toBeGreaterThanOrEqual(AA)
  })
})

// Status colour as it is actually used (Depot Board §10.2, dark theme note):
// chip foregrounds belong on their own chip background, which stays light in
// dark mode. Status colour used as plain text, an icon, a chart series or a
// border on a page surface uses the theme-aware --{tone}-text tokens instead.
describe('status colour on page surfaces, light and dark', () => {
  const token = (name: string, theme: 'light' | 'dark') => {
    if (theme === 'dark') {
      const m = dark.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))
      if (m) return m[1]
    }
    return v(light, `--${name}`)
  }
  const tones = ['ok', 'warn', 'bad', 'neutral', 'info']
  it.each(tones.flatMap((t) => (['light', 'dark'] as const).flatMap((theme) => ['paper', 'panel'].map((bg) => [t, theme, bg] as const))))(
    '--%s-text in %s on %s ≥ 4.5:1',
    (tone, theme, bg) => {
      expect(ratio(token(`${tone}-text`, theme), token(bg, theme))).toBeGreaterThanOrEqual(4.5)
    },
  )
  it.each(tones.filter((t) => t !== 'info').flatMap((t) => (['light', 'dark'] as const).map((theme) => [t, theme] as const)))(
    '%s chip in %s keeps 4.5:1 on its own background',
    (tone, theme) => {
      expect(ratio(token(`${tone}-chip-fg`, theme), token(`${tone}-chip-bg`, theme))).toBeGreaterThanOrEqual(4.5)
    },
  )

  const files = (dir: string, ext: RegExp): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = join(dir, e.name)
      return e.isDirectory() ? files(p, ext) : ext.test(e.name) && !/\.test\./.test(e.name) ? [p] : []
    })
  const src = join(process.cwd(), 'src')

  it('components never use a chip foreground directly (chips are styled in CSS)', () => {
    const offenders = files(src, /\.tsx?$/).filter((f) => /-chip-fg/.test(readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })

  it('a stylesheet rule uses a chip foreground only together with that chip background', () => {
    const offenders: string[] = []
    for (const f of files(src, /\.css$/)) {
      for (const m of readFileSync(f, 'utf8').matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
        for (const fg of m[2].matchAll(/var\(--(\w+)-chip-fg\)/g)) {
          if (!m[2].includes(`var(--${fg[1]}-chip-bg)`)) offenders.push(`${f.slice(src.length)}: ${m[1].trim()}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })
})

// Yu's stage sky (design §6.4 "Holiday outfits", "Mood extras and bats on
// every sky"). The skies are gradients in yu.css; the drawings sit in their
// upper part, so the pairs use the top stops of each sky (dusk: the violet
// band above the sunset glow, where the extras and the hat are drawn).
describe("Yu's extras and the witch hat on every sky (§6.4)", () => {
  const yuCss = readFileSync(join(process.cwd(), 'src/yu/yu.css'), 'utf8')
  const stops = (sky: string) => [...yuCss.match(new RegExp(`\\.yu-sky--${sky} \\{ background: linear-gradient\\(([^;]*)\\);`))![1].matchAll(/#[0-9a-fA-F]{6}/g)].map((m) => m[0])
  const top = (sky: string, n: number) => stops(sky).slice(0, n)
  const INK = '#2b1a05'
  const min = (fg: string, bgs: string[]) => Math.min(...bgs.map((bg) => ratio(fg, bg)))

  it('"z z" and "?" in ink reach 5:1 on the morning, day and light-night skies', () => {
    for (const sky of ['morning', 'day', 'light-night']) expect(min(INK, top(sky, 2)), sky).toBeGreaterThanOrEqual(5)
  })
  it('"z z" and "?" in light text reach 4.5:1 through the dusk band and 14:1 at night', () => {
    expect(LIGHT_EXTRA).toBe('#fff3e0')
    // The spec rounds this pair to 4.8:1; it measures 4.78:1, above AA's 4.5:1.
    expect(min(LIGHT_EXTRA, top('dusk', 2))).toBeGreaterThanOrEqual(4.5)
    expect(min(LIGHT_EXTRA, top('night', 2))).toBeGreaterThanOrEqual(14)
  })
  it('the bats reach 9:1 against the night sky', () => {
    expect(BAT_COLOUR).toBe('#cbbfe6')
    expect(min(BAT_COLOUR, top('night', 2))).toBeGreaterThanOrEqual(9)
  })
  it('the witch hat fill carries the shape by day (10:1) and on the light night (4.5:1)', () => {
    expect(min(WITCH.fill, top('morning', 2).concat(top('day', 2)))).toBeGreaterThanOrEqual(10)
    expect(min(WITCH.fill, top('light-night', 2))).toBeGreaterThanOrEqual(4.5)
  })
  it('the light rim reaches 6.5:1 against the night sky and 3:1 in the dusk band (SC 1.4.11)', () => {
    expect(min(WITCH.rimDark, top('night', 2))).toBeGreaterThanOrEqual(6.5)
    expect(min(WITCH.rimDark, top('dusk', 1))).toBeGreaterThanOrEqual(3)
  })
})
