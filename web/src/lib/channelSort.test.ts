import { describe, it, expect } from 'vitest'
import { parseChannelSort, sortChannels, nextChannelSort, formatUsefulness, DEFAULT_CHANNEL_SORT } from './channelSort'
import type { ChannelStats } from '../types'

function ch(name: string, over: Partial<ChannelStats> = {}): ChannelStats {
  return {
    channel_id: `UC${name}`,
    channel_name: name,
    total_discovered: 0,
    total_routed: 0,
    total_retained: 0,
    usefulness_rate: 0,
    yield: 0,
    ...over,
  }
}

const names = (cs: ChannelStats[]) => cs.map((c) => c.channel_name)

describe('formatUsefulness', () => {
  it('shows one decimal percent, and a dash when there is no value', () => {
    expect(formatUsefulness(0.4444)).toBe('44.4%')
    expect(formatUsefulness(0)).toBe('0.0%')
    expect(formatUsefulness(null)).toBe('—')
    expect(formatUsefulness(undefined)).toBe('—')
    expect(formatUsefulness(Number.NaN)).toBe('—')
  })
})

describe('parseChannelSort', () => {
  it('defaults to usefulness, highest first', () => {
    expect(parseChannelSort(new URLSearchParams())).toEqual({ key: 'usefulness', dir: 'desc' })
    expect(DEFAULT_CHANNEL_SORT).toEqual({ key: 'usefulness', dir: 'desc' })
  })

  it('reads a valid sort and direction', () => {
    expect(parseChannelSort(new URLSearchParams('sort=channel&dir=asc'))).toEqual({ key: 'channel', dir: 'asc' })
    expect(parseChannelSort(new URLSearchParams('tab=x&sort=routed&dir=desc'))).toEqual({ key: 'routed', dir: 'desc' })
  })

  it.each(['sort=bogus&dir=asc', 'sort=channel&dir=up', 'sort=channel', 'dir=asc', 'sort=__proto__&dir=asc'])(
    'falls back to the default for invalid %s',
    (q) => {
      expect(parseChannelSort(new URLSearchParams(q))).toEqual(DEFAULT_CHANNEL_SORT)
    },
  )
})

describe('nextChannelSort', () => {
  it('reverses the active column', () => {
    expect(nextChannelSort({ key: 'usefulness', dir: 'desc' }, 'usefulness')).toEqual({ key: 'usefulness', dir: 'asc' })
    expect(nextChannelSort({ key: 'usefulness', dir: 'asc' }, 'usefulness')).toEqual({ key: 'usefulness', dir: 'desc' })
  })

  it('starts text ascending and numbers highest first', () => {
    expect(nextChannelSort(DEFAULT_CHANNEL_SORT, 'channel')).toEqual({ key: 'channel', dir: 'asc' })
    expect(nextChannelSort(DEFAULT_CHANNEL_SORT, 'retained')).toEqual({ key: 'retained', dir: 'desc' })
  })
})

describe('sortChannels', () => {
  it('sorts names case-insensitively in both directions', () => {
    const cs = [ch('beta'), ch('Alpha'), ch('gamma')]
    expect(names(sortChannels(cs, { key: 'channel', dir: 'asc' }))).toEqual(['Alpha', 'beta', 'gamma'])
    expect(names(sortChannels(cs, { key: 'channel', dir: 'desc' }))).toEqual(['gamma', 'beta', 'Alpha'])
  })

  it('sorts numbers numerically, not as text', () => {
    const cs = [ch('a', { total_discovered: 9 }), ch('b', { total_discovered: 100 }), ch('c', { total_discovered: 20 })]
    expect(names(sortChannels(cs, { key: 'discovered', dir: 'asc' }))).toEqual(['a', 'c', 'b'])
    expect(names(sortChannels(cs, { key: 'discovered', dir: 'desc' }))).toEqual(['b', 'c', 'a'])
  })

  it.each([
    ['routed', 'total_routed'],
    ['retained', 'total_retained'],
    ['usefulness', 'usefulness_rate'],
  ] as const)('sorts %s by %s', (key, field) => {
    const cs = [ch('a', { [field]: 0.5 }), ch('b', { [field]: 0.9 }), ch('c', { [field]: 0.1 })]
    expect(names(sortChannels(cs, { key, dir: 'desc' }))).toEqual(['b', 'a', 'c'])
  })

  it('puts unknown values last in both directions', () => {
    const unknown = ch('unknown', { usefulness_rate: null as unknown as number })
    const nan = ch('nan', { usefulness_rate: Number.NaN })
    const cs = [unknown, ch('low', { usefulness_rate: 0.1 }), nan, ch('high', { usefulness_rate: 0.9 })]
    expect(names(sortChannels(cs, { key: 'usefulness', dir: 'desc' }))).toEqual(['high', 'low', 'nan', 'unknown'])
    expect(names(sortChannels(cs, { key: 'usefulness', dir: 'asc' }))).toEqual(['low', 'high', 'nan', 'unknown'])
  })

  it('breaks ties by channel name ascending, whatever the direction', () => {
    const cs = [ch('zed', { total_routed: 3 }), ch('Amy', { total_routed: 3 }), ch('mid', { total_routed: 5 })]
    expect(names(sortChannels(cs, { key: 'routed', dir: 'desc' }))).toEqual(['mid', 'Amy', 'zed'])
    expect(names(sortChannels(cs, { key: 'routed', dir: 'asc' }))).toEqual(['Amy', 'zed', 'mid'])
  })

  it('sorts usefulness by the value as displayed, so visibly equal rows fall back to name', () => {
    // 0.4444 and 0.4436 both display as 44.4%.
    const cs = [ch('zed', { usefulness_rate: 0.4444 }), ch('amy', { usefulness_rate: 0.4436 }), ch('low', { usefulness_rate: 0.1 })]
    expect(names(sortChannels(cs, { key: 'usefulness', dir: 'desc' }))).toEqual(['amy', 'zed', 'low'])
    expect(names(sortChannels(cs, { key: 'usefulness', dir: 'asc' }))).toEqual(['low', 'amy', 'zed'])
  })

  it('does not mutate its input', () => {
    const cs = [ch('b'), ch('a')]
    sortChannels(cs, { key: 'channel', dir: 'asc' })
    expect(names(cs)).toEqual(['b', 'a'])
  })
})
