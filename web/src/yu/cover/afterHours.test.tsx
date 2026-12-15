// Yu After Hours (Depot Board design §9.1, "Yu After Hours — animated cover
// art", owner decision 2026-12-14): a costume, an expressive face, a setting
// and matching motion for all 14 themes and both looks.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import {
  afterHours,
  afterHoursBackgrounds,
  afterHoursCostumes,
  afterHoursExpressions,
  backgrounds,
  composeCover,
  coverLibrary,
  expressions,
  headwear,
  items,
  objectsOf,
  type Cover,
} from './compose'
import { CoverArt } from './CoverArt'
import { backgroundParts, expressionParts, headwearParts, itemParts } from './parts'
import { themeKeywords, themes, type Theme } from './themes'
import { outfits } from '../calendar'
import type { MotionLevel, YuLook } from '../prefs'

const looks: readonly YuLook[] = ['tv-cart', 'classic']
const motions: readonly MotionLevel[] = ['still', 'cozy', 'lively']

// The design's table: theme → the gesture Lively adds (§9.1).
const gestureOf: Record<Theme, string> = {
  electronic: 'bounce', lofi: 'slow-sway', ambient: 'float', jazz: 'sway', house: 'side-step', dnb: 'nod', live: 'bounce',
  rock: 'headbang', hiphop: 'lean', classical: 'conduct', folk: 'sway', pop: 'hop', games: 'hop', neutral: 'tilt',
}

// The card with every After Hours choice of the theme.
function afterHoursCover(theme: Theme, over: Partial<Cover> = {}): Cover {
  const lib = coverLibrary[theme]
  const ah = afterHours[theme]
  return {
    theme,
    pose: 0,
    expression: ah.expression,
    item: lib.items[0],
    headwear: ah.costume,
    background: lib.backgrounds.findIndex((b) => b.id === ah.background),
    palette: 0,
    ...over,
  }
}

const art = (cover: Cover, look: YuLook = 'tv-cart', motion: MotionLevel = 'still', outfit: (typeof outfits)[number] | null = null) =>
  render(<CoverArt cover={cover} look={look} outfit={outfit} motion={motion} />).container

describe('the After Hours library (14 themes)', () => {
  it('adds one costume, one expression and one setting to every theme and keeps the existing choices', () => {
    expect(afterHoursCostumes).toHaveLength(14)
    expect(afterHoursExpressions).toHaveLength(14)
    expect(afterHoursBackgrounds).toHaveLength(14)
    for (const t of themes) {
      const lib = coverLibrary[t]
      const ah = afterHours[t]
      expect(lib.headwear.slice(0, 3), t).toEqual(lib.headwear.filter((h) => (headwear as readonly string[]).includes(h)))
      expect(lib.headwear.filter((h) => (headwear as readonly string[]).includes(h)), t).toHaveLength(3)
      expect(lib.headwear[3], t).toBe(ah.costume)
      expect(lib.expressions.filter((e) => (expressions as readonly string[]).includes(e)), t).toHaveLength(6)
      expect(lib.expressions[6], t).toBe(ah.expression)
      expect(lib.backgrounds.filter((b) => (backgrounds as readonly string[]).includes(b.id)), t).toHaveLength(3)
      expect(lib.backgrounds[3].id, t).toBe(ah.background)
      expect(lib.palettes, t).toHaveLength(4)
    }
  })

  it('every After Hours part belongs to exactly one theme and can be drawn', () => {
    for (const [kind, ids, parts] of [
      ['costume', afterHoursCostumes, headwearParts],
      ['expression', afterHoursExpressions, expressionParts],
      ['background', afterHoursBackgrounds, backgroundParts],
    ] as const) {
      expect(new Set(ids).size, kind).toBe(14)
      const owners = themes.map((t) => afterHours[t][kind === 'costume' ? 'costume' : kind])
      expect(new Set(owners), kind).toEqual(new Set(ids))
      for (const id of ids) expect((parts as Record<string, unknown>)[id], `${kind} ${id}`).toBeDefined()
    }
  })

  it('adds the speaker, parcel, candy, coin and paper plane to the themes that lack them, as drawable items', () => {
    for (const [theme, item] of [['electronic', 'speaker'], ['ambient', 'parcel'], ['pop', 'candy'], ['games', 'coin'], ['neutral', 'paper-plane']] as const) {
      expect(coverLibrary[theme].items, theme).toContain(item)
      expect(items).toContain(item)
      expect(itemParts[item]).toBeDefined()
    }
    // The other Electronic props stay.
    expect(coverLibrary.electronic.items).toEqual(['synth', 'laser', 'mixer', 'headphones', 'speaker'])
  })

  // The approved neon-highway walkthrough (§9.1): Electronic's cap, visor and highway with its speaker, whose cone pulses.
  it('Electronic can show the neon-highway card with its speaker, and the cone pulses only when Lively', () => {
    const lib = coverLibrary.electronic
    const cover = afterHoursCover('electronic', { item: 'speaker' })
    expect(lib.items).toContain(cover.item)
    for (const look of looks) {
      const lively = art(cover, look, 'lively')
      expect(lively.querySelector('[data-headwear="neon-cap"]')).not.toBeNull()
      expect(lively.querySelector('[data-expression="smug-visor"]')).not.toBeNull()
      expect(lively.querySelector('[data-background="sunset-highway"]')).not.toBeNull()
      expect([...lively.querySelectorAll('[data-item="speaker"] [data-fx]')].map((n) => n.getAttribute('data-fx'))).toEqual(['pulse'])
      expect(lively.querySelector('svg')).toHaveAttribute('data-motion', 'lively')
    }
    // The seeded generator really reaches it: some Electronic cards draw the speaker.
    const drawn = new Set(Array.from({ length: 400 }, (_, i) => composeCover({ videoId: `neon${i}`, title: 'synthwave', channel: '', routes: [] }).item))
    expect(drawn.has('speaker')).toBe(true)
    expect(drawn.has('synth') && drawn.has('laser') && drawn.has('mixer') && drawn.has('headphones')).toBe(true)
  })

  it('the original keywords, themes and a mood-free face stay: the mirrored visor counts as eyewear and the headset as headphones', () => {
    expect(themeKeywords.jazz).toContain('bossa nova')
    expect(objectsOf('smug-visor')).toContain('shades')
    expect(objectsOf('racing-goggles')).toContain('shades')
    expect(objectsOf('blocky-headset')).toContain('headphones')
  })

  it('no card shows the same object twice across the whole costume, the face and the item', () => {
    for (const t of themes)
      for (let i = 0; i < 300; i++) {
        const c = composeCover({ videoId: `ah${t}${i}`, title: themeKeywords[t][0] ?? '', channel: '', routes: [] })
        const held = new Set([...objectsOf(c.item), ...objectsOf(c.expression)])
        for (const o of objectsOf(c.headwear)) expect(held.has(o), `${t} ${c.item}/${c.expression} with ${c.headwear}`).toBe(false)
      }
  })

  it('every theme shows each After Hours part independently, across the cards of that theme', () => {
    for (const t of themes) {
      const seen = { expression: 0, headwear: 0, background: 0 }
      const N = 700
      for (let i = 0; i < N; i++) {
        const c = composeCover({ videoId: `ind-${t}-${i}`, title: themeKeywords[t][0] ?? '', channel: '', routes: [] })
        if (c.expression === afterHours[t].expression) seen.expression++
        if (c.headwear === afterHours[t].costume) seen.headwear++
        if (coverLibrary[t].backgrounds[c.background].id === afterHours[t].background) seen.background++
      }
      // 1 in 7, 1 in 4 and 1 in 4 of the cards, within a generous tolerance.
      expect(seen.expression / N, `${t} expression`).toBeGreaterThan(0.08)
      expect(seen.expression / N, `${t} expression`).toBeLessThan(0.22)
      expect(seen.background / N, `${t} background`).toBeGreaterThan(0.15)
      expect(seen.background / N, `${t} background`).toBeLessThan(0.35)
      // The costume can be skipped by the no-doubled-objects rule, so only a floor.
      expect(seen.headwear / N, `${t} costume`).toBeGreaterThan(0.12)
      expect(seen.headwear / N, `${t} costume`).toBeLessThan(0.4)
    }
  })
})

describe('the drawing of every theme in both looks', () => {
  it.each(themes.flatMap((t) => looks.map((l) => [t, l] as const)))('%s on %s: the costume, face and setting draw, with Yu\'s silhouette intact', (theme, look) => {
    const c = afterHoursCover(theme)
    const el = art(c, look)
    expect(el.querySelector('[data-cover-fallback]')).toBeNull()
    expect(el.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(el.querySelector(`[data-headwear="${afterHours[theme].costume}"]`)).not.toBeNull()
    expect(el.querySelector(`[data-expression="${afterHours[theme].expression}"]`)).not.toBeNull()
    expect(el.querySelector(`[data-background="${afterHours[theme].background}"]`)).not.toBeNull()
    expect(el.querySelector('[data-face]')).toBeNull()
    expect(el.querySelector('text')).toBeNull()
    expect(el.querySelector('title')).toBeNull()
    if (look === 'tv-cart') {
      expect(el.querySelector('[data-tv]')).not.toBeNull()
      expect(el.querySelector('[data-cart]')).not.toBeNull()
      expect(el.querySelectorAll('[data-cart] .yu-wheel')).toHaveLength(4)
    } else {
      expect(el.querySelector('[data-tv]')).toBeNull()
      expect(el.querySelectorAll('.yu-wheel')).toHaveLength(2)
      expect(el.querySelector('[data-yu-figure="classic"]')).not.toBeNull()
    }
  })

  it('a season replaces the whole costume but keeps the face, the item, the setting and the gesture', () => {
    for (const t of themes) {
      const c = afterHoursCover(t)
      const plain = art(c, 'tv-cart', 'lively')
      for (const outfit of ['christmas', 'lucia', 'halloween', 'spring'] as const) {
        const el = art(c, 'tv-cart', 'lively', outfit)
        expect(el.querySelector('[data-headwear]'), `${t} ${outfit}`).toBeNull()
        expect(el.querySelector(`g[data-outfit="${outfit}"]`), `${t} ${outfit}`).not.toBeNull()
        expect(el.querySelector(`[data-expression="${c.expression}"]`)).not.toBeNull()
        expect(el.querySelector(`[data-item="${c.item}"]`)).not.toBeNull()
        expect(el.querySelector(`[data-background="${afterHours[t].background}"]`)).not.toBeNull()
        expect(el.querySelector('.cover-gesture')?.className.baseVal).toBe(plain.querySelector('.cover-gesture')?.className.baseVal)
        // The one seasonal accent stays static.
        expect(el.querySelectorAll('[data-accent] [data-fx]'), `${t} ${outfit}`).toHaveLength(0)
      }
    }
  })
})

describe('motion hooks', () => {
  it('the same art at every level: only data-motion differs, so Journey shows the postcard at rest', () => {
    for (const t of themes)
      for (const look of looks) {
        const still = art(afterHoursCover(t), look, 'still').innerHTML
        for (const m of motions) expect(art(afterHoursCover(t), look, m).innerHTML.replace(`data-motion="${m}"`, 'data-motion="still"'), `${t} ${look} ${m}`).toBe(still)
      }
  })

  it('is still unless told otherwise', () => {
    const el = render(<CoverArt cover={afterHoursCover('jazz')} look="tv-cart" outfit={null} />).container
    expect(el.querySelector('svg')).toHaveAttribute('data-motion', 'still')
  })

  it('every theme performs its table gesture, with Yu planted: the TV (not the cart) or the whole van with its wheels', () => {
    for (const t of themes) {
      const tv = art(afterHoursCover(t), 'tv-cart', 'lively')
      const g = tv.querySelector('.cover-gesture')!
      expect(g.classList.contains(`cover-gesture--${gestureOf[t]}`), `${t} ${gestureOf[t]}`).toBe(true)
      expect(afterHours[t].gesture).toBe(gestureOf[t])
      expect(g.querySelector('[data-tv]')).not.toBeNull()
      expect(g.querySelector('[data-cart]')).toBeNull()
      expect(g.querySelector('[data-item]')).toBeNull()
      const van = art(afterHoursCover(t), 'classic', 'lively')
      const gv = van.querySelector('.cover-gesture')!
      expect(gv.classList.contains(`cover-gesture--${gestureOf[t]}`)).toBe(true)
      expect(gv.querySelectorAll('.yu-wheel')).toHaveLength(2)
      expect(gv.querySelector('[data-item]')).toBeNull()
      expect(van.querySelectorAll('.cover-gesture')).toHaveLength(1)
    }
  })

  it('animates only what is drawn: each moving hook sits in the art of its own part and nothing invents a second prop', () => {
    for (const t of themes) {
      const el = art(afterHoursCover(t), 'tv-cart', 'lively')
      expect(el.querySelectorAll('[data-item]'), t).toHaveLength(1)
      expect(el.querySelector(`[data-background="${afterHours[t].background}"] [data-fx]`), `${t} setting detail`).not.toBeNull()
    }
    // Props that move when Lively, each by its own named movement; an older prop may stay still.
    const moves: Record<string, string> = { vinyl: 'spin', 'disco-ball': 'spin', subwoofer: 'pulse', mic: 'rock', 'electric-guitar': 'rock', speaker: 'pulse', boombox: 'pulse', baton: 'rock', parcel: 'rock', candy: 'spin', coin: 'bob', 'paper-plane': 'float', mug: 'steam', banjo: 'note' }
    for (const [item, kind] of Object.entries(moves)) {
      const el = art({ ...afterHoursCover('jazz'), item: item as Cover['item'] })
      const kinds = new Set([...el.querySelectorAll(`[data-item="${item}"] [data-fx]`)].map((n) => n.getAttribute('data-fx')))
      expect([...kinds], item).toEqual([kind])
    }
    expect(art({ ...afterHoursCover('jazz'), item: 'sax' }).querySelector('[data-item="sax"] [data-fx]')).toBeNull()
  })

  it('every setting, older ones included, has a moving detail, a blink or a small glint for Cozy', () => {
    for (const t of themes)
      for (const [i, b] of coverLibrary[t].backgrounds.entries()) {
        const el = art(afterHoursCover(t, { background: i, expression: 'happy' }))
        expect(el.querySelector(`[data-background="${b.id}"] [data-fx]`) ?? el.querySelector('[data-fx="blink"]'), `${t} ${b.id}`).not.toBeNull()
      }
  })

  it('adds no focus stop, no spoken text and no content a screen reader could find', () => {
    for (const t of themes) {
      const el = art(afterHoursCover(t), 'classic', 'lively')
      expect(el.querySelector('a, button, [tabindex], [role], title, desc, text, foreignObject, image')).toBeNull()
      expect(el.querySelector('svg')).toHaveAttribute('focusable', 'false')
    }
  })
})

// ---- The stylesheet contract (§9.1 "Motion is decorative") ------------------

const css = readFileSync(join(process.cwd(), 'src/yu/cover/cover.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const keyframes = new Map([...css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)].map((m) => [m[1], m[2]]))
const withoutKeyframes = css.replace(/@keyframes\s+[\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '')
const mediaBlocks = [...withoutKeyframes.matchAll(/@media\s*([^{]+)\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)]
const flat = withoutKeyframes.replace(/@media\s*[^{]+\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '')
const rules = (text: string) => [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }))
const animations = rules(flat).filter((r) => /animation(-name)?\s*:/.test(r.body))

describe('cover.css', () => {
  it('animates nothing at rest: every animation sits under Cozy or Lively, gestures and props only under Lively', () => {
    expect(animations.length).toBeGreaterThan(10)
    for (const r of animations) {
      const parts = r.selector.split(',').map((s) => s.trim())
      for (const p of parts) {
        expect(p, r.selector).toMatch(/\[data-motion=('|")?(cozy|lively)\1?\]/)
        if (/cover-gesture|cover-fx--(spin|pulse|rock|bob|float|steam|note)/.test(p)) expect(p, r.selector).toMatch(/\[data-motion=('|")?lively\1?\]/)
      }
    }
    expect(css).not.toMatch(/\[data-motion=('|")?still\1?\][^{]*\{[^}]*animation:\s*[^n]/)
  })

  it('reduced motion switches every cover animation off, whatever the setting', () => {
    const reduce = mediaBlocks.find((m) => /prefers-reduced-motion:\s*reduce/.test(m[1]))
    expect(reduce).toBeDefined()
    expect(reduce![2]).toMatch(/\.cover-art[^{]*\{[^}]*animation:\s*none\s*!important/)
  })

  it('nothing runs faster than 1.6 flashes a second, the blink comes every 4–6 s, energetic beats take 1–2 s and slow ones 3–6 s', () => {
    const slow = ['sway', 'slow-sway', 'float', 'tilt']
    const energetic = ['bounce', 'side-step', 'nod', 'headbang', 'lean', 'conduct', 'hop']
    const seen = new Set<string>()
    for (const r of animations) {
      for (const m of r.body.matchAll(/animation:\s*([\w-]+)\s+([\d.]+)s/g)) {
        const [, name, s] = m
        const seconds = Number(s)
        seen.add(name)
        expect(seconds, `${name} in ${r.selector}`).toBeGreaterThanOrEqual(0.6)
        expect(keyframes.has(name), name).toBe(true)
        const within = (lo: number, hi: number) => {
          expect(seconds, name).toBeGreaterThanOrEqual(lo)
          expect(seconds, name).toBeLessThanOrEqual(hi)
        }
        const g = name.replace(/^cover-g-/, '')
        if (name === 'cover-blink') within(4, 6)
        if (name.startsWith('cover-g-') && slow.includes(g)) within(3, 6)
        if (name.startsWith('cover-g-') && energetic.includes(g)) within(1, 2)
      }
    }
    for (const g of new Set(Object.values(gestureOf))) expect(seen.has(`cover-g-${g}`), g).toBe(true)
  })

  it('a gesture tilts Yu at most 5° and moves it at most 5 units, with no flash or full-frame pulse', () => {
    const numbers = (body: string, fn: RegExp) => [...body.matchAll(fn)].flatMap((m) => m[1].split(/[ ,]+/).filter(Boolean).map((n) => Math.abs(parseFloat(n))))
    for (const [name, body] of keyframes) {
      if (!name.startsWith('cover-g-')) continue
      for (const v of numbers(body, /rotate\(([^)]*)deg\)/g)) expect(v, name).toBeLessThanOrEqual(5)
      for (const v of numbers(body, /translate[XY]?\(([^)]*)px[^)]*\)/g)) expect(v, name).toBeLessThanOrEqual(5)
      expect(body, name).not.toMatch(/opacity|scale\(|filter|brightness/)
    }
    // A fade below 30 % opacity is allowed only as a slow fade (1.5 s or more), never a flash.
    for (const [name, body] of keyframes) {
      if (![...body.matchAll(/opacity:\s*([\d.]+)/g)].some((m) => Number(m[1]) < 0.3)) continue
      const used = animations.flatMap((r) => [...r.body.matchAll(new RegExp(`animation:\\s*${name}\\s+([\\d.]+)s`, 'g'))].map((m) => Number(m[1])))
      expect(used.length, name).toBeGreaterThan(0)
      for (const s of used) expect(s, name).toBeGreaterThanOrEqual(1.5)
    }
  })

  it('a prop moves at card scale, not magnified: its travel is divided by its magnification and stays within 6 units', () => {
    for (const name of ['cover-bob', 'cover-float', 'cover-note', 'cover-steam']) {
      const body = keyframes.get(name)!
      const scaled = [...body.matchAll(/calc\(var\(--prop-k,\s*1\)\s*\*\s*(-?[\d.]+)px\)/g)]
      expect(scaled.length, name).toBeGreaterThan(0)
      for (const m of scaled) expect(Math.abs(Number(m[1])), name).toBeLessThanOrEqual(6)
      // Nothing moves by a bare pixel length that placement.ts's magnification would multiply.
      expect(body.replace(/calc\(var\([^)]*\)[^)]*\)/g, ''), name).not.toMatch(/translate[XY]?\([^)]*\d+px/)
    }
  })

  it('every moving hook the art can draw has a rule', () => {
    const kinds = new Set<string>()
    const collect = (cover: Cover) => art(cover, 'tv-cart', 'lively').querySelectorAll('[data-fx]').forEach((n) => kinds.add(n.getAttribute('data-fx')!))
    for (const t of themes) {
      for (const item of coverLibrary[t].items) collect({ ...afterHoursCover(t), item })
      for (const [i] of coverLibrary[t].backgrounds.entries()) collect({ ...afterHoursCover(t), background: i })
      for (const expression of coverLibrary[t].expressions) collect({ ...afterHoursCover(t), expression })
    }
    expect(kinds.size).toBeGreaterThan(8)
    for (const k of kinds) expect(css, k).toContain(`.cover-fx--${k}`)
  })
})
