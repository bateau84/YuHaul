import type { ChannelFigures, FigureCount, FigureRate, FigureTrend } from '../types'

// Sorting of the Insights → Channels table (design: Channel Figures, and
// depot-board-redesign §9.6; BR-045 AC9). A value that is not measured or has
// no data is unknown and sorts last in both directions; ties fall back to the
// channel name.

export type SortDir = 'asc' | 'desc'
export type ChannelSortKey =
  | 'channel'
  | 'picked_up'
  | 'delivered'
  | 'kept'
  | 'kept_of_picked_up'
  | 'kept_of_delivered'
  | 'duplicates'
  | 'duplicate_share'
  | 'trend'
export interface ChannelSort {
  key: ChannelSortKey
  dir: SortDir
}
/** Which trend the table shows: the delivery rate or the keep rate. */
export type TrendMode = 'delivery' | 'keep'

export const DEFAULT_CHANNEL_SORT: ChannelSort = { key: 'picked_up', dir: 'desc' }

const collator = new Intl.Collator(undefined, { sensitivity: 'base' })

type Value = string | number | null

interface Column {
  value: (c: ChannelFigures, trend: TrendMode) => Value
  // Direction chosen when the column first becomes active.
  firstDir: SortDir
}

const count = (c: FigureCount): number | null => (c.status === 'measured' ? c.value : null)
const rateValue = (r: FigureRate): number | null => (r.status === 'measured' ? r.value : null)
const shownTrend = (c: ChannelFigures, mode: TrendMode): FigureTrend => (mode === 'keep' ? c.keep_trend : c.delivery_trend)

/** The label a channel is known by: its name, or its ID when no name is held. */
export const channelLabel = (c: ChannelFigures): string => c.channel_name ?? c.channel_id

const columns: Record<ChannelSortKey, Column> = {
  channel: { value: (c) => channelLabel(c), firstDir: 'asc' },
  picked_up: { value: (c) => c.picked_up, firstDir: 'desc' },
  delivered: { value: (c) => c.delivered, firstDir: 'desc' },
  kept: { value: (c) => count(c.kept), firstDir: 'desc' },
  kept_of_picked_up: { value: (c) => rateValue(c.kept_of_picked_up), firstDir: 'desc' },
  kept_of_delivered: { value: (c) => rateValue(c.kept_of_delivered), firstDir: 'desc' },
  duplicates: { value: (c) => c.duplicates, firstDir: 'desc' },
  duplicate_share: { value: (c) => rateValue(c.duplicate_share), firstDir: 'desc' },
  trend: { value: (c, mode) => shownTrend(c, mode).change, firstDir: 'desc' },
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

export function sortChannels(channels: readonly ChannelFigures[], sort: ChannelSort, trend: TrendMode): ChannelFigures[] {
  const { value } = columns[sort.key]
  const sign = sort.dir === 'asc' ? 1 : -1
  const byName = (a: ChannelFigures, b: ChannelFigures) => collator.compare(channelLabel(a), channelLabel(b))
  return [...channels].sort((a, b) => {
    const va = value(a, trend)
    const vb = value(b, trend)
    if (va === null || vb === null) {
      if (va !== vb) return va === null ? 1 : -1
      return byName(a, b)
    }
    return sign * compareValues(va, vb) || byName(a, b)
  })
}
