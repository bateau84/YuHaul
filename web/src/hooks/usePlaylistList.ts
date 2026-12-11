// Owner of one page's saved playlist list (design "Playlist Pickers — Saved
// List and Explicit Refresh"). It reads the saved list when the page opens
// (free) and asks YouTube only through refresh(), which is wired to the
// load/refresh button and nothing else (ADR-039 rule 7).
import { useCallback, useEffect, useRef, useState } from 'react'
import { getSavedPlaylists, refreshPlaylists, type SavedPlaylistList } from '../api/playlists'
import { getOverview } from '../api/client'

export type ListRead =
  | { phase: 'reading' }
  | { phase: 'failed'; retrying: boolean }
  | { phase: 'ready'; list: SavedPlaylistList }

export interface RefreshMessage {
  tone: 'progress' | 'ok' | 'warn' | 'bad'
  text: string
  // "The list from {when} still works." is added when a list was loaded before the press.
  stillWorksFrom?: string
  accountLink?: boolean
  // 409: the refresh button disappears, so focus moves to the connect link.
  focusConnect?: boolean
}

export interface PlaylistListState {
  read: ListRead
  busy: 'load' | 'refresh' | null
  // Text of the polite status region: the start announcement while busy,
  // then the outcome message.
  message: RefreshMessage | null
  retryRead: () => void
  refresh: () => void
  reload: () => void
}

export const LOADING_ANNOUNCEMENT = 'Loading playlists from YouTube…'

function resetClock(iso: string | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

export function usePlaylistList(enabled = true): PlaylistListState {
  const [read, setRead] = useState<ListRead>({ phase: 'reading' })
  const [busy, setBusy] = useState<'load' | 'refresh' | null>(null)
  const [message, setMessage] = useState<RefreshMessage | null>(null)
  const readSeq = useRef(0)
  const busyRef = useRef(false)
  const mounted = useRef(true)

  // mode 'background' keeps the current line (and its button and status
  // region) until the read answers; used after an unconfirmed refresh.
  const doRead = useCallback(async (mode: 'open' | 'retry' | 'background') => {
    const seq = ++readSeq.current
    if (mode === 'retry') setRead({ phase: 'failed', retrying: true })
    else if (mode === 'open') setRead({ phase: 'reading' })
    try {
      const list = await getSavedPlaylists()
      if (mounted.current && seq === readSeq.current) setRead({ phase: 'ready', list })
      return true
    } catch {
      if (mounted.current && seq === readSeq.current) setRead({ phase: 'failed', retrying: false })
      return false
    }
  }, [])

  /* eslint-disable react/set-state-in-effect -- the free read starts when the page opens */
  useEffect(() => {
    mounted.current = true
    if (enabled) void doRead('open')
    return () => {
      mounted.current = false
    }
  }, [enabled, doRead])
  /* eslint-enable react/set-state-in-effect */

  // The handlers read `read` from the render that drew their button, never a
  // copy synced by an effect: a press can arrive before that effect runs.
  const retryRead = useCallback(() => {
    if (read.phase === 'failed' && read.retrying) return
    void doRead('retry')
  }, [read, doRead])

  const reload = useCallback(() => {
    void doRead('open')
  }, [doRead])

  const refresh = useCallback(() => {
    if (busyRef.current) return
    const r = read
    if (r.phase !== 'ready' || r.list.status === 'not_connected') return
    const mode = r.list.status === 'loaded' ? 'refresh' : 'load'
    const previous = r.list.status === 'loaded' ? r.list.fetchedAt : undefined
    const verb = mode === 'load' ? 'loaded' : 'refreshed'
    busyRef.current = true
    setBusy(mode)
    setMessage({ tone: 'progress', text: LOADING_ANNOUNCEMENT })
    void (async () => {
      const outcome = await refreshPlaylists()
      // A refresh outcome supersedes any read still in flight.
      readSeq.current++
      let next: RefreshMessage
      switch (outcome.kind) {
        case 'ok': {
          const n = outcome.list.playlists.length
          setRead({ phase: 'ready', list: outcome.list })
          next = { tone: 'ok', text: `✓ Loaded ${n} playlist${n === 1 ? '' : 's'} from YouTube.` }
          break
        }
        case 'quota_exhausted': {
          let reset: string | null = null
          try {
            reset = resetClock((await getOverview()).quota?.reset_at)
          } catch {
            reset = null
          }
          next = {
            tone: 'warn',
            text: `◷ YouTube quota is used up for today, so the list wasn't ${verb}. ${reset ? `Try again after ${reset}.` : 'Try again after the quota resets.'}`,
            stillWorksFrom: previous,
          }
          break
        }
        case 'not_connected':
          setRead({ phase: 'ready', list: { status: 'not_connected', fetchedAt: null, playlists: [] } })
          next = { tone: 'bad', text: "⚠ YouTube isn't connected, so the list can't be loaded.", focusConnect: true }
          break
        case 'upstream_failed':
          next = { tone: 'bad', text: "⚠ Couldn't get the list from YouTube. Try again later.", stillWorksFrom: previous, accountLink: true }
          break
        case 'save_failed':
          next = { tone: 'bad', text: "⚠ YuHaul couldn't save the new list. Try again later; the server log has details.", stillWorksFrom: previous }
          break
        default:
          next = { tone: 'bad', text: "⚠ Couldn't confirm whether the list was refreshed. Showing the saved list as YuHaul has it now." }
      }
      if (!mounted.current) return
      setMessage(next)
      if (outcome.kind === 'unknown') await doRead('background')
      busyRef.current = false
      if (mounted.current) setBusy(null)
    })()
  }, [read, doRead])

  return { read, busy, message, retryRead, refresh, reload }
}
