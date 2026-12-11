import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BAT_COLOUR, EXTRA, WITCH } from '../yu/palette'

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
    ['focus-on-dark', 'board', 3], // focus outline on the board surfaces
    ['focus-on-dark', 'board-cell', 3],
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

// Yu's stage sky (design §6.4 "Mood extras and bats on every sky", revised
// 2026-12-11 after the PR #29 review). "z z", "?" and the witch rim are a
// light fill over a dark outline on every sky. The skies are vertical
// gradients across the whole stage, so the check samples the gradient at every
// CSS px row each glyph or rim actually covers: Yu bottom-aligned on the
// stage's padding, at the minimum stage heights and on taller stages.
describe("Yu's extras and the witch hat on every sky (§6.4)", () => {
  const yuCss = readFileSync(join(process.cwd(), 'src/yu/yu.css'), 'utf8')
  const skyNames = ['morning', 'day', 'dusk', 'night', 'light-night']
  // [colour, position 0–1] stops of a sky's gradient, as written in yu.css.
  function stops(sky: string): Array<[string, number]> {
    const body = yuCss.match(new RegExp(`\\.yu-sky--${sky} \\{ background: linear-gradient\\(([^;]*)\\);`))![1]
    const parts = body.split(',').map((p) => p.trim())
    const out = parts.map((p, i): [string, number | null] => {
      const m = p.match(/^(#[0-9a-fA-F]{6})(?:\s+([\d.]+)%)?$/)!
      return [m[1], m[2] !== undefined ? Number(m[2]) / 100 : i === 0 ? 0 : i === parts.length - 1 ? 1 : null]
    })
    // Stops without a position are spread evenly between their neighbours.
    for (let i = 1; i < out.length - 1; i++) {
      if (out[i][1] !== null) continue
      let j = i
      while (out[j][1] === null) j++
      const a = out[i - 1][1]!
      const b = out[j][1]!
      for (let k = i; k < j; k++) out[k][1] = a + ((b - a) * (k - i + 1)) / (j - i + 1)
    }
    return out as Array<[string, number]>
  }
  const hex = (n: number[]) => '#' + n.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  // The sky's colour at fraction t of the stage height (sRGB interpolation).
  function skyAt(sky: string, t: number): string {
    const s = stops(sky)
    if (t <= s[0][1]) return s[0][0]
    for (let i = 1; i < s.length; i++) {
      if (t <= s[i][1]) {
        const f = (t - s[i - 1][1]) / (s[i][1] - s[i - 1][1])
        const [a, b] = [rgb(s[i - 1][0]), rgb(s[i][0])]
        return hex(a.map((c, k) => c + (b[k] - c) * f))
      }
    }
    return s[s.length - 1][0]
  }

  // Where the glyphs and the rim are, in drawing units of Yu's 140 × 110 box
  // (top and bottom, the outline or dark edge included).
  const parts = [
    { name: 'big z', top: 17, bottom: 28.5, fill: EXTRA.fill, outline: EXTRA.outline },
    { name: 'small z', top: 6.5, bottom: 16, fill: EXTRA.fill, outline: EXTRA.outline },
    { name: '?', top: 10, bottom: 28.5, fill: EXTRA.fill, outline: EXTRA.outline },
    { name: 'witch rim', top: 0, bottom: 38.5, fill: WITCH.rim, outline: WITCH.edge },
  ]
  // Stage heights: the minimum, and taller stages (a wrapped label, a
  // three-line bubble). Yu stands on the stage's bottom padding (yu.css).
  const stages = [
    { name: 'desktop', yuWidth: 120, pad: 10, heights: [140, 170, 210, 260] },
    { name: 'phone', yuWidth: 72, pad: 8, heights: [96, 126, 166, 216] },
  ]

  it('fill against outline is at least 4.5:1, and the better of the two against the sky at least 3:1, on every row', () => {
    expect(yuCss).toMatch(/\.yu-stage \{[^}]*padding: 10px 12px;/)
    expect(yuCss).toContain('.yu-stage { min-height: 96px; padding: 8px;')
    const failures: string[] = []
    let rows = 0
    for (const part of parts) {
      if (ratio(part.fill, part.outline) < 4.5) failures.push(`${part.name}: fill/outline ${ratio(part.fill, part.outline).toFixed(2)}`)
      for (const st of stages) {
        const scale = st.yuWidth / 140
        for (const H of st.heights) {
          const yuTop = H - st.pad - 110 * scale
          for (let y = Math.floor(yuTop + part.top * scale); y < Math.ceil(yuTop + part.bottom * scale); y++) {
            for (const sky of skyNames) {
              rows++
              const bg = skyAt(sky, (y + 0.5) / H)
              const best = Math.max(ratio(part.fill, bg), ratio(part.outline, bg))
              if (best < 3) failures.push(`${part.name} ${st.name} ${H}px row ${y} ${sky} ${bg}: ${best.toFixed(2)}`)
            }
          }
        }
      }
    }
    expect(rows).toBeGreaterThan(1000)
    expect(failures).toEqual([])
  })

  it('the sampling reaches the light part of the dusk gradient, where the fill alone is not enough', () => {
    // On a tall phone stage Yu stands low, where dusk is already orange: the
    // old light-only colour falls below 3:1 there and the outline carries it.
    const H = 216
    const yuTop = H - 8 - 110 * (72 / 140)
    const bg = skyAt('dusk', (yuTop + 28 * (72 / 140)) / H)
    expect(ratio(EXTRA.fill, bg)).toBeLessThan(3)
    expect(ratio(EXTRA.outline, bg)).toBeGreaterThanOrEqual(3)
  })

  it('the witch rim stands out from the hat fill (10:1)', () => {
    expect(ratio(WITCH.rim, WITCH.fill)).toBeGreaterThanOrEqual(10)
  })

  it('the bats reach 9:1 against the night sky', () => {
    expect(BAT_COLOUR).toBe('#cbbfe6')
    for (const t of [0, 0.35, 0.7]) expect(ratio(BAT_COLOUR, skyAt('night', t))).toBeGreaterThanOrEqual(9)
  })

  it('the witch hat fill carries the shape by day (10:1) and on the light night (4.5:1)', () => {
    for (const t of [0, 0.5]) {
      expect(ratio(WITCH.fill, skyAt('morning', t))).toBeGreaterThanOrEqual(10)
      expect(ratio(WITCH.fill, skyAt('day', t))).toBeGreaterThanOrEqual(10)
      expect(ratio(WITCH.fill, skyAt('light-night', t))).toBeGreaterThanOrEqual(4.5)
    }
  })
})
