// Yu cover art (Depot Board design §9.1 "Yu cover art", checks 1–5).
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { normalise, scoreThemes, themes, themeKeywords } from './themes'
import { fnv1a32, mulberry32 } from './seed'
import { composeCover, composeStack, coverLibrary, expressions, poses } from './compose'
import { CoverArt } from './CoverArt'
import { moods } from '../mood'

const card = (videoId: string, title: string, channel = '', routes: string[] = []) => ({ videoId, title, channel, routes })

describe('normalising and keywords', () => {
  it('NFKD, marks removed, lower case, "&" read as "and", other characters as spaces', () => {
    expect(normalise('Liquid Drum & Bass | Azure Mirage')).toBe(' liquid drum and bass azure mirage ')
    expect(normalise('Café—Jazz!!')).toBe(' cafe jazz ')
    // Locale-independent: dotted capital I and sharp s don't depend on the browser language.
    expect(normalise('İSTANBUL Jazz')).toBe(' istanbul jazz ')
    expect(normalise('Straße Lo-Fi')).toBe(' straße lo fi ')
  })

  it('keywords match whole words or word sequences only', () => {
    expect(scoreThemes('Trap Anthems', '', []).hiphop).toBe(3)
    // "rap" doesn't match "trap"; "trap" itself is a hip-hop word once.
    expect(scoreThemes('Trap Anthems', '', []).hiphop).not.toBe(6)
    expect(scoreThemes('Scrap metal', '', []).hiphop ?? 0).toBe(0)
    expect(scoreThemes('Liquid Drum & Bass', '', []).dnb).toBe(6)
  })

  it('scores 3 per keyword in the title, 2 in a route name, 1 in the channel', () => {
    expect(scoreThemes('', '', ['Drum & Bass']).dnb).toBe(2)
    expect(scoreThemes('', 'Liquicity', []).dnb).toBe(1)
    expect(scoreThemes('Late Night Jazz Mix', 'Smooth Jazz Café', ['Jazz']).jazz).toBe(3 + 2 + 2)
  })

  it('every theme but neutral has keywords; the starting library is complete', () => {
    expect(themes).toHaveLength(14)
    expect(themes[themes.length - 1]).toBe('neutral')
    for (const t of themes) expect(themeKeywords[t].length > 0).toBe(t !== 'neutral')
  })
})

describe('theme choice (check 2)', () => {
  it.each([
    ['Liquid Drum & Bass | Azure Mirage', '', [], 'dnb'],
    ['Late Night Jazz Mix', '', [], 'jazz'],
    ['Pop Hit 2026 (Live)', '', [], 'pop'],
    ['dindee - BIG BIG BIG', 'Dindee', ['New Discoveries'], 'neutral'],
  ] as const)('%s → %s', (title, channel, routes, theme) => {
    expect(composeCover(card('abc', title, channel, [...routes])).theme).toBe(theme)
  })

  it('a route name decides when the title says nothing, and outweighs the channel', () => {
    expect(composeCover(card('x1', 'Angrybaby - WALK INTO MY MEMORIES', 'Chill Out', ['Drum & Bass'])).theme).toBe('dnb')
    expect(composeCover(card('x2', 'Untitled', 'Lofi Girl', ['Jazz'])).theme).toBe('jazz')
    // The design's walkthrough card: "Chill Nation" holds two lo-fi words
    // ("chill", "chill nation": 1 + 1), the route two points for drum & bass,
    // so the seed decides between them.
    expect(scoreThemes('Angrybaby - WALK INTO MY MEMORIES', 'Chill Nation', ['Drum & Bass'])).toEqual({ lofi: 2, dnb: 2 })
  })

  it('a tie is broken by the seed: the same video always gets the same theme, and both themes occur', () => {
    const tied = new Set<string>()
    for (let i = 0; i < 40; i++) {
      const id = `tie${i}`
      const a = composeCover(card(id, 'Ambient Study Session')).theme
      expect(['ambient', 'lofi']).toContain(a)
      expect(composeCover(card(id, 'Ambient Study Session')).theme).toBe(a)
      tied.add(a)
    }
    expect(tied).toEqual(new Set(['ambient', 'lofi']))
  })

  it('"İ" and "ß" titles keep their theme whatever the language', () => {
    expect(composeCover(card('i', 'İLK JAZZ')).theme).toBe('jazz')
    expect(composeCover(card('s', 'Straße Techno')).theme).toBe('electronic')
  })
})

describe('seeded selection (check 1)', () => {
  it('FNV-1a 32 and mulberry32 are the specified functions', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5)
    expect(fnv1a32('a')).toBe(0xe40c292c)
    const r = mulberry32(1)
    const first = r()
    expect(first).toBeGreaterThanOrEqual(0)
    expect(first).toBeLessThan(1)
    expect(mulberry32(1)()).toBe(first)
  })

  it('the same video ID gives the same parts on every run; different IDs differ', () => {
    const v = card('dQw4w9WgXcQ', 'Late Night Jazz Mix', 'Smooth Jazz Café', ['New Discoveries'])
    const a = composeCover(v)
    expect(composeCover({ ...v })).toEqual(a)
    // A known card, so a changed library or generator is noticed in review.
    expect(a).toMatchInlineSnapshot(`
      {
        "background": 0,
        "expression": "happy",
        "headwear": "beret",
        "item": "mic",
        "palette": 3,
        "pose": 0,
        "theme": "jazz",
      }
    `)
    const others = new Set(Array.from({ length: 30 }, (_, i) => JSON.stringify(composeCover({ ...v, videoId: `id${i}` }))))
    expect(others.size).toBeGreaterThan(25)
  })
})

describe('parts library (targets) and even use (check 3)', () => {
  it('meets the targets: 8 poses, 10 expressions (6 per theme), 4 items, 3 headwear, 3 backgrounds, 4 palettes per theme', () => {
    expect(poses).toHaveLength(8)
    expect(expressions).toHaveLength(10)
    for (const t of themes) {
      const lib = coverLibrary[t]
      expect(lib.expressions, t).toHaveLength(6)
      expect(new Set(lib.items).size, t).toBe(4)
      expect(new Set(lib.headwear).size, t).toBe(3)
      expect(lib.backgrounds, t).toHaveLength(3)
      expect(lib.palettes, t).toHaveLength(4)
      for (const e of lib.expressions) expect(expressions).toContain(e)
    }
  })

  it('over 1,000 IDs in one theme no part is used more than twice its fair share', () => {
    const N = 1000
    const counts: Record<string, Map<string | number, number>> = { pose: new Map(), expression: new Map(), item: new Map(), headwear: new Map(), background: new Map(), palette: new Map() }
    for (let i = 0; i < N; i++) {
      const c = composeCover(card(`vid-${i}-${i * 7919}`, 'Late Night Jazz Mix'))
      for (const k of Object.keys(counts) as Array<keyof typeof counts>) {
        const m = counts[k]
        const v = c[k as keyof typeof c] as string | number
        m.set(v, (m.get(v) ?? 0) + 1)
      }
    }
    const sizes = { pose: 8, expression: 6, item: 4, headwear: 3, background: 3, palette: 4 }
    for (const [k, m] of Object.entries(counts)) {
      expect(m.size, k).toBe(sizes[k as keyof typeof sizes])
      for (const [part, n] of m) expect(n, `${k} ${part}`).toBeLessThanOrEqual((2 * N) / m.size)
    }
  })

  it('no two adjacent cards in a stack share background and item', () => {
    const videos = Array.from({ length: 1000 }, (_, i) => card(`s${i}`, 'Late Night Jazz Mix'))
    const stack = composeStack(videos)
    for (let i = 1; i < stack.length; i++) {
      const same = stack[i].background === stack[i - 1].background && stack[i].item === stack[i - 1].item
      expect(same, `cards ${i - 1} and ${i}`).toBe(false)
    }
    // Moving the item is deterministic for that order.
    expect(composeStack(videos)).toEqual(stack)
  })
})

describe('the drawing (checks 4 and 5)', () => {
  it('never shows a mood face, on either look', () => {
    for (const look of ['tv-cart', 'classic'] as const)
      for (let i = 0; i < 60; i++) {
        const { container, unmount } = render(<CoverArt cover={composeCover(card(`f${i}`, ['Jazz', 'Lofi', 'Techno', 'Rock', ''][i % 5]))} look={look} outfit={null} />)
        expect(container.querySelector('[data-face]')).toBeNull()
        const expr = container.querySelector('[data-expression]')!.getAttribute('data-expression')!
        expect(moods as readonly string[]).not.toContain(expr)
        unmount()
      }
    for (const m of moods) expect(expressions as readonly string[]).not.toContain(m)
  })

  it('is decorative YuHaul art: aria-hidden, no title, Yu always in the picture', () => {
    const { container } = render(<CoverArt cover={composeCover(card('a', 'Jazz'))} look="tv-cart" outfit={null} />)
    const svg = container.querySelector('svg')!
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg.querySelector('title')).toBeNull()
    expect(svg.querySelector('[data-tv]')).not.toBeNull()
    expect(svg.querySelector('text')).toBeNull()
  })

  it('in a season the outfit replaces the theme headwear and adds at most one accent; the item and background stay', () => {
    const c = composeCover(card('season', 'Late Night Jazz Mix'))
    const plain = render(<CoverArt cover={c} look="tv-cart" outfit={null} />).container
    expect(plain.querySelector(`[data-headwear="${c.headwear}"]`)).not.toBeNull()
    expect(plain.querySelector('[data-accent]')).toBeNull()
    for (const [outfit, accent] of [['christmas', 'snow'], ['lucia', 'snow'], ['deep-winter', 'snow'], ['new-year', 'confetti'], ['may17', 'bunting'], ['spring', 'petals'], ['easter', 'petals'], ['autumn', 'leaves']] as const) {
      const { container, unmount } = render(<CoverArt cover={c} look="tv-cart" outfit={outfit} />)
      expect(container.querySelector('[data-headwear]'), outfit).toBeNull()
      expect(container.querySelector(`g[data-outfit="${outfit}"]`), outfit).not.toBeNull()
      expect(container.querySelectorAll('[data-accent]'), outfit).toHaveLength(1)
      expect(container.querySelector('[data-accent]')).toHaveAttribute('data-accent', accent)
      expect(container.querySelector(`[data-item="${c.item}"]`)).not.toBeNull()
      expect(container.querySelector('[data-background]')).toHaveAttribute('data-background', plain.querySelector('[data-background]')!.getAttribute('data-background'))
      unmount()
    }
  })

  it('Halloween adds bats only to night-themed backgrounds', () => {
    let night = 0
    let day = 0
    for (let i = 0; i < 80; i++) {
      const c = composeCover(card(`h${i}`, ['Ambient', 'Pop', 'Folk', 'Jazz'][i % 4]))
      const { container, unmount } = render(<CoverArt cover={c} look="classic" outfit="halloween" />)
      const bats = container.querySelector('[data-accent="bats"]')
      if (coverLibrary[c.theme].backgrounds[c.background].night) {
        night++
        expect(bats).not.toBeNull()
      } else {
        day++
        expect(bats).toBeNull()
      }
      expect(container.querySelector('g[data-outfit="halloween"]')).not.toBeNull()
      unmount()
    }
    expect(night).toBeGreaterThan(0)
    expect(day).toBeGreaterThan(0)
  })

  it('shows the parcel when the parts cannot be drawn', () => {
    const broken = { ...composeCover(card('b', 'Jazz')), item: 'no-such-item' as never }
    const { container } = render(<CoverArt cover={broken} look="tv-cart" outfit={null} />)
    expect(container.querySelector('[data-cover-fallback]')).toHaveTextContent('📦')
    expect(container.querySelector('svg')).toBeNull()
  })
})
