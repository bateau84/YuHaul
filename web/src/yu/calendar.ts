// Yu's outfit from the device's local date (Depot Board design §6.4).
// Holidays override the season they fall in; every range includes both ends.

export const outfits = [
  'new-year',
  'deep-winter',
  'spring',
  'easter',
  'may17',
  'summer',
  'midsummer',
  'autumn',
  'halloween',
  'christmas',
  'lucia',
] as const
export type Outfit = (typeof outfits)[number]
// Santa is a stage-only costume; postcards keep the ordinary Christmas look.
export type StageOutfit = Outfit | 'santa'

export const outfitLabels: Record<Outfit, string> = {
  'new-year': 'New Year',
  'deep-winter': 'Deep winter',
  spring: 'Spring',
  easter: 'Easter',
  may17: '17. mai',
  summer: 'Summer',
  midsummer: "Midsummer's Eve",
  autumn: 'Autumn',
  halloween: 'Halloween',
  christmas: 'Christmas',
  lucia: 'Lucia day',
}

// Western (Gregorian) Easter Sunday, anonymous Gregorian algorithm.
// Returns a local-time Date at midnight.
export function westernEaster(year: number): Date {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(year, month - 1, day)
}

function dayIndex(d: Date): number {
  // Whole local days since the epoch, immune to DST hour shifts.
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)
}

export function isEaster(date: Date): boolean {
  const easter = dayIndex(westernEaster(date.getFullYear()))
  const today = dayIndex(date)
  // Palm Sunday (Easter − 7) through Easter Monday (Easter + 1).
  return today >= easter - 7 && today <= easter + 1
}

export function outfitForDate(date: Date): Outfit {
  const m = date.getMonth() + 1
  const d = date.getDate()
  if ((m === 12 && d >= 29) || (m === 1 && d <= 2)) return 'new-year'
  // Lucia day replaces the Christmas outfit for the day (§6.4, 2026-12-11).
  if (m === 12 && d === 13) return 'lucia'
  if (m === 12) return 'christmas'
  if (isEaster(date)) return 'easter'
  if (m === 5 && d === 17) return 'may17'
  if (m === 6 && d === 23) return 'midsummer'
  if (m === 10 && d >= 25) return 'halloween'
  if (m <= 2) return 'deep-winter'
  if (m <= 5) return 'spring'
  if (m <= 8) return 'summer'
  return 'autumn'
}

// A wardrobe preview overrides the seasonal switch, just as on the stage.
export function stageOutfitForDate(date: Date, seasonal: boolean, preview?: Outfit | null): StageOutfit | null {
  if (preview !== undefined) return preview
  if (!seasonal) return null
  if (date.getMonth() === 11 && (date.getDate() === 24 || date.getDate() === 25)) return 'santa'
  return outfitForDate(date)
}

// Lucia day keeps the Christmas scene: snow, the tree, the board's lights and
// the countdown. Only the outfit (and the roof lights) differ.
export function isChristmasScene(outfit: Outfit | null): boolean {
  return outfit === 'christmas' || outfit === 'lucia'
}

export function isWinterSolstice(date: Date): boolean {
  return date.getMonth() === 11 && date.getDate() === 21
}

// "🎄 {n} days to Christmas Eve" is shown 1–23 December only.
export function daysToChristmasEve(date: Date): number | null {
  if (date.getMonth() !== 11 || date.getDate() > 23) return null
  return 24 - date.getDate()
}
