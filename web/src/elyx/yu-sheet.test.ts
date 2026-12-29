// The Yu sheet (docs/design/elyx/yu.elyx) lists Yu's variants by hand: moods in
// both looks, the page props and the outfits. This keeps those lists equal to
// the code's own lists, so a variant added or renamed in code cannot silently
// go missing from the sheet.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { moods } from '../yu/mood'
import { yuLooks, yuProps } from '../yu/stageLayout'
import { outfits, stageOutfitForDate } from '../yu/calendar'

const sheet = readFileSync(resolve(import.meta.dirname, '../../../docs/design/elyx/yu.elyx'), 'utf8')
const sections = ['moodsTv', 'moodsClassic', 'pageProps', 'outfits'] as const

// The props of every Yu figure in one section of the sheet, in sheet order.
function figures(section: (typeof sections)[number]): Record<string, string>[] {
  const start = sheet.indexOf(`  ${section} = frame {`)
  if (start < 0) throw new Error(`yu.elyx has no "${section}" section`)
  const next = sections.slice(sections.indexOf(section) + 1).map((s) => sheet.indexOf(`  ${s} = frame {`)).find((i) => i > start)
  const body = sheet.slice(start, next)
  return [...body.matchAll(/yuCode\.Yu \{[^\n]*?props: \{([^}]*)\}/g)].map((m) =>
    Object.fromEntries([...m[1].matchAll(/([\w-]+): "([^"]*)"/g)].map((p) => [p[1], p[2]])),
  )
}

// A readable verdict: which variants the sheet lacks and which it has extra.
function sync(name: string, onSheet: string[], inCode: readonly string[]): string {
  const missing = inCode.filter((v) => !onSheet.includes(v))
  const extra = onSheet.filter((v) => !inCode.includes(v))
  if (missing.length === 0 && extra.length === 0) return 'in sync'
  return `${name}: missing on yu.elyx [${missing.join(', ')}], not in code [${extra.join(', ')}]`
}

describe('yu.elyx variant lists match the code', () => {
  it.each([
    ['moodsTv', 'tv-cart'],
    ['moodsClassic', 'classic'],
  ] as const)('%s shows every mood, highest priority first, in the %s look', (section, look) => {
    const shown = figures(section)
    expect(sync(`${section} moods`, shown.map((f) => f.mood), moods)).toBe('in sync')
    expect(shown.map((f) => f.mood), `${section} is not in mood priority order (mood.ts moods)`).toEqual([...moods])
    expect(new Set(shown.map((f) => f.look))).toEqual(new Set([look]))
  })

  it('shows every look', () => {
    const looks = [...new Set([...figures('moodsTv'), ...figures('moodsClassic')].map((f) => f.look))]
    expect(sync('looks', looks, yuLooks)).toBe('in sync')
  })

  it('shows every page prop', () => {
    expect(sync('page props', figures('pageProps').map((f) => f.prop), yuProps)).toBe('in sync')
  })

  it('shows every outfit and the Santa stage costume', () => {
    expect(sync('outfits', figures('outfits').map((f) => f.outfit), [...outfits, 'santa'])).toBe('in sync')
  })
})

it('describes both days of the Santa stage costume', () => {
  const days = Array.from({ length: 31 }, (_, i) => i + 1)
    .filter(day => stageOutfitForDate(new Date(2026, 11, day), true) === 'santa')
  expect(days).toEqual([24, 25])
  expect(sheet).toContain(`Santa is a stage-only costume on ${days.join(' and ')} December.`)
})
