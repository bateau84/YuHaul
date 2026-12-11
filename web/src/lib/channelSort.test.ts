import { describe, it, expect } from 'vitest'
import { parseChannelSort, sortChannels, nextChannelSort, DEFAULT_CHANNEL_SORT, type ChannelSortKey } from './channelSort'
import type { ChannelFigures, FigureRate } from '../types'

const notMeasured = { status: 'not_measured', reason: 'no_keeper_designated' } as const
const rate = (n: number, d: number): FigureRate =>
  d === 0 ? { status: 'no_data', numerator: n, denominator: 0 } : { status: 'measured', numerator: n, denominator: d, value: n / d }

function ch(name: string, over: Partial<ChannelFigures> = {}): ChannelFigures {
  return {
    channel_id: `UC${name}`,
    channel_name: name,
    last_discovered_at: null,
    picked_up: 0,
    delivered: 0,
    kept: notMeasured,
    kept_of_picked_up: notMeasured,
    kept_of_delivered: notMeasured,
    duplicates: 0,
    duplicate_share: rate(0, 0),
    delivery_trend: { recent: rate(0, 0), earlier: rate(0, 0), direction: null, change: null, left_out_initial_backlog: null },
    keep_trend: { recent: notMeasured, earlier: notMeasured, direction: null, change: null, left_out_initial_backlog: null },
    ...over,
  }
}

const names = (cs: ChannelFigures[]) => cs.map((c) => c.channel_name)

describe('parseChannelSort', () => {
  it('defaults to picked up, highest first', () => {
    expect(parseChannelSort(new URLSearchParams())).toEqual({ key: 'picked_up', dir: 'desc' })
    expect(DEFAULT_CHANNEL_SORT).toEqual({ key: 'picked_up', dir: 'desc' })
  })

  it('reads every new key', () => {
    for (const key of ['channel', 'picked_up', 'delivered', 'kept', 'kept_of_picked_up', 'kept_of_delivered', 'duplicates', 'duplicate_share', 'trend'] as ChannelSortKey[]) {
      expect(parseChannelSort(new URLSearchParams(`sort=${key}&dir=asc`))).toEqual({ key, dir: 'asc' })
    }
  })

  it.each(['sort=discovered&dir=asc', 'sort=routed&dir=desc', 'sort=retained&dir=asc', 'sort=usefulness&dir=desc', 'sort=channel&dir=up', 'sort=__proto__&dir=asc'])(
    'falls back to the default for the retired or invalid %s',
    (q) => expect(parseChannelSort(new URLSearchParams(q))).toEqual(DEFAULT_CHANNEL_SORT),
  )
})

describe('nextChannelSort', () => {
  it('reverses the active column and starts numbers high, names low', () => {
    expect(nextChannelSort({ key: 'picked_up', dir: 'desc' }, 'picked_up')).toEqual({ key: 'picked_up', dir: 'asc' })
    expect(nextChannelSort(DEFAULT_CHANNEL_SORT, 'channel')).toEqual({ key: 'channel', dir: 'asc' })
    expect(nextChannelSort(DEFAULT_CHANNEL_SORT, 'trend')).toEqual({ key: 'trend', dir: 'desc' })
  })
})

describe('sortChannels', () => {
  it('sorts counts both ways with ties by name', () => {
    const cs = [ch('b', { picked_up: 5 }), ch('a', { picked_up: 5 }), ch('c', { picked_up: 9 })]
    expect(names(sortChannels(cs, { key: 'picked_up', dir: 'desc' }, 'delivery'))).toEqual(['c', 'a', 'b'])
    expect(names(sortChannels(cs, { key: 'picked_up', dir: 'asc' }, 'delivery'))).toEqual(['a', 'b', 'c'])
  })

  // W1: no data and not measured sort last in both directions.
  it('puts no-data rates last in both directions', () => {
    const cs = [ch('empty', { duplicate_share: rate(0, 0) }), ch('half', { duplicate_share: rate(1, 2) }), ch('tenth', { duplicate_share: rate(1, 10) })]
    expect(names(sortChannels(cs, { key: 'duplicate_share', dir: 'desc' }, 'delivery'))).toEqual(['half', 'tenth', 'empty'])
    expect(names(sortChannels(cs, { key: 'duplicate_share', dir: 'asc' }, 'delivery'))).toEqual(['tenth', 'half', 'empty'])
  })

  it('puts not-measured kept last in both directions, ties by name', () => {
    const measuredKept = (v: number) => ({ status: 'measured', value: v }) as const
    const cs = [ch('z'), ch('two', { kept: measuredKept(2) }), ch('y'), ch('one', { kept: measuredKept(1) })]
    expect(names(sortChannels(cs, { key: 'kept', dir: 'desc' }, 'delivery'))).toEqual(['two', 'one', 'y', 'z'])
    expect(names(sortChannels(cs, { key: 'kept', dir: 'asc' }, 'delivery'))).toEqual(['one', 'two', 'y', 'z'])
  })

  it('sorts rates by exact value, not the rounded display', () => {
    // 1/3 and 333/1000 both show 33.3%.
    const cs = [ch('third', { duplicate_share: rate(1, 3) }), ch('close', { duplicate_share: rate(333, 1000) })]
    expect(names(sortChannels(cs, { key: 'duplicate_share', dir: 'desc' }, 'delivery'))).toEqual(['third', 'close'])
  })

  it('sorts the shown trend by its change, unknown last', () => {
    const tr = (change: number | null) => ({ recent: rate(1, 2), earlier: rate(1, 2), direction: change === null ? null : ('up' as const), change, left_out_initial_backlog: null })
    const cs = [ch('none', { delivery_trend: tr(null) }), ch('down', { delivery_trend: tr(-0.2) }), ch('up', { delivery_trend: tr(0.1) })]
    expect(names(sortChannels(cs, { key: 'trend', dir: 'desc' }, 'delivery'))).toEqual(['up', 'down', 'none'])
    expect(names(sortChannels(cs, { key: 'trend', dir: 'asc' }, 'delivery'))).toEqual(['down', 'up', 'none'])
    // With the keep trend shown, every row is not measured: name order.
    expect(names(sortChannels(cs, { key: 'trend', dir: 'desc' }, 'keep'))).toEqual(['down', 'none', 'up'])
  })

  it('orders a channel without a name by its ID', () => {
    const cs = [ch('Zed'), { ...ch('x'), channel_name: null, channel_id: 'UCa' }]
    expect(sortChannels(cs, { key: 'channel', dir: 'asc' }, 'delivery').map((c) => c.channel_id)).toEqual(['UCa', 'UCZed'])
  })
})
