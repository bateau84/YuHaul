import { describe, it, expect } from 'vitest'
import { parseSavedList } from './playlists'

describe('parseSavedList', () => {
  it('accepts the three ARS-001 shapes', () => {
    expect(parseSavedList({ status: 'loaded', fetched_at: '2026-12-10T08:40:00Z', playlists: [{ playlist_id: 'PL1', playlist_name: 'A' }] }))
      .toEqual({ status: 'loaded', fetchedAt: '2026-12-10T08:40:00Z', playlists: [{ playlist_id: 'PL1', playlist_name: 'A' }] })
    expect(parseSavedList({ status: 'not_loaded', fetched_at: null, playlists: [] })?.status).toBe('not_loaded')
    expect(parseSavedList({ status: 'not_connected', fetched_at: null, playlists: [] })?.status).toBe('not_connected')
  })

  it.each([
    ['null body', null],
    ['old body without status', { playlists: [] }],
    ['unknown status', { status: 'stale', fetched_at: null, playlists: [] }],
    ['missing fetched_at', { status: 'loaded', playlists: [] }],
    ['unparseable fetched_at', { status: 'loaded', fetched_at: 'yesterday', playlists: [] }],
    ['non-array playlists', { status: 'loaded', fetched_at: '2026-12-10T08:40:00Z', playlists: {} }],
    ['malformed item', { status: 'loaded', fetched_at: '2026-12-10T08:40:00Z', playlists: [{ playlist_id: 1 }] }],
    ['not_loaded with items', { status: 'not_loaded', fetched_at: null, playlists: [{ playlist_id: 'PL1', playlist_name: 'A' }] }],
    ['not_loaded with a time', { status: 'not_loaded', fetched_at: '2026-12-10T08:40:00Z', playlists: [] }],
  ])('treats %s as a failure, never an empty list', (_name, body) => {
    expect(parseSavedList(body)).toBeNull()
  })
})
