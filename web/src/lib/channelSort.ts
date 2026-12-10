import type { ChannelStats } from '../types'

// Sorting of the Insights → Channels table (design: depot-board-redesign §9.6).
// Each column owns its comparator, so a column can later gain a value that is
// not known (for example "not assessed") and still sort last.

export type SortDir = 'asc' | 'desc'
export type ChannelSortKey = 'channel' | 'discovered' | 'routed' | 'retained' | 'usefulness'
export interface ChannelSort {
  key: ChannelSortKey
  dir: SortDir
}

export const DEFAULT_CHANNEL_SORT: ChannelSort = { key: 'usefulness', dir: 'desc' }

const collator = new Intl.Collator(undefined, { sensitivity: 'base' })

// A column's value: a string or number, or null when the value is unknown.
type Value = string | number | null

interface Column {
  value: (c: ChannelStats) => Value
  // Direction chosen when the column first becomes active.
  firstDir: SortDir
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

// Usefulness as the table shows it: a percentage rounded to one decimal, or
// null when the server sent no value.
function usefulnessPercent(rate: number | null | undefined): number | null {
  const r = num(rate)
  return r === null ? null : Number((r * 100).toFixed(1))
}

export function formatUsefulness(rate: number | null | undefined): string {
  const p = usefulnessPercent(rate)
  return p === null ? '—' : `${p.toFixed(1)}%`
}

const columns: Record<ChannelSortKey, Column> = {
  channel: { value: (c) => c.channel_name ?? null, firstDir: 'asc' },
  discovered: { value: (c) => num(c.total_discovered), firstDir: 'desc' },
  routed: { value: (c) => num(c.total_routed), firstDir: 'desc' },
  retained: { value: (c) => num(c.total_retained), firstDir: 'desc' },
  // Sorted by the percentage as displayed, so rows that look equal tie on name.
  usefulness: { value: (c) => usefulnessPercent(c.usefulness_rate), firstDir: 'desc' },
}

function isKey(v: string | null): v is ChannelSortKey {
  return v !== null && Object.hasOwn(columns, v)
}

export function parseChannelSort(params: URLSearchParams): ChannelSort {
  const key = params.get('sort')
  const dir = params.get('dir')
  if (isKey(key) && (dir === 'asc' || dir === 'desc')) return { key, dir }
  return DEFAULT_CHANNEL_SORT
}

export function nextChannelSort(current: ChannelSort, key: ChannelSortKey): ChannelSort {
  if (current.key === key) return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
  return { key, dir: columns[key].firstDir }
}

function compareValues(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return collator.compare(String(a), String(b))
}

export function sortChannels(channels: readonly ChannelStats[], sort: ChannelSort): ChannelStats[] {
  const { value } = columns[sort.key]
  const sign = sort.dir === 'asc' ? 1 : -1
  const byName = (a: ChannelStats, b: ChannelStats) => collator.compare(a.channel_name ?? '', b.channel_name ?? '')
  return [...channels].sort((a, b) => {
    const va = value(a)
    const vb = value(b)
    // Unknown values sort last in both directions.
    if (va === null || vb === null) {
      if (va !== vb) return va === null ? 1 : -1
      return byName(a, b)
    }
    return sign * compareValues(va, vb) || byName(a, b)
  })
}
