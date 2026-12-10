// The one playlist list line per editing surface (design DD-21, "Playlist
// Pickers — Saved List and Explicit Refresh") and the picker labels that
// depend on the saved list.
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, ExternalLink, Loader2 } from 'lucide-react'
import { Button } from './ui'
import type { PlaylistListState } from '../hooks/usePlaylistList'
import { listTime } from '../lib/playlist-list'
import { useEffectiveMotion } from '../yu/prefs'

function ListTime({ iso }: { iso: string }) {
  return <time dateTime={iso}>{listTime(iso)}</time>
}

export function MissingTargetNote({ id, fetchedAt }: { id: string; fetchedAt: string }) {
  return (
    <p id={id} className="playlist-line__note">
      This playlist isn't in the list from <ListTime iso={fetchedAt} />. If you created it on YouTube after that, refresh
      the list. If it no longer exists on YouTube, choose another playlist.
    </p>
  )
}

interface PlaylistListLineProps {
  state: PlaylistListState
  // Settings shows its own connect sentence, so the line offers no link there.
  connectLink?: boolean
}

export function PlaylistListLine({ state, connectLink = true }: PlaylistListLineProps) {
  const base = useId()
  // Under Still (or reduced motion, or Pause) the busy spinner does not rotate.
  const motion = useEffectiveMotion()
  const connectRef = useRef<HTMLAnchorElement>(null)
  const focusConnect = state.message?.focusConnect
  useEffect(() => {
    if (focusConnect) connectRef.current?.focus()
  }, [state.message, focusConnect])
  const textId = `${base}-text`
  const r = state.read

  if (r.phase === 'reading') {
    return (
      <div className="playlist-line">
        <p className="playlist-line__text">Loading playlists…</p>
      </div>
    )
  }
  if (r.phase === 'failed') {
    return (
      <div className="playlist-line" role="alert">
        <p id={textId} className="playlist-line__text playlist-line__text--bad">
          <AlertCircle size={14} aria-hidden="true" /> Couldn't load your saved playlist list.
        </p>
        <div className="playlist-line__actions">
          <Button
            small
            aria-disabled={r.retrying || undefined}
            aria-describedby={textId}
            onClick={() => state.retryRead()}
          >
            {r.retrying ? 'Trying again…' : 'Try again'}
          </Button>
        </div>
      </div>
    )
  }

  const list = r.list
  const busy = state.busy !== null
  const msg = state.message
  let text: ReactNode
  if (list.status === 'loaded') {
    text = list.playlists.length === 0
      ? (
        <>
          Your YouTube account had no playlists as of <ListTime iso={list.fetchedAt} />. Create one on YouTube, then refresh
          this list.
        </>
      )
      : <>Playlists from YouTube as of <ListTime iso={list.fetchedAt} />.</>
  } else if (list.status === 'not_connected') {
    text = "YouTube isn't connected, so there are no playlists to choose from."
  } else {
    text = "Your playlist list isn't loaded yet. YuHaul keeps a saved copy for 30 days, so opening pages uses no YouTube quota."
  }

  const showButton = list.status !== 'not_connected'
  const label = list.status === 'not_loaded'
    ? state.busy ? 'Loading…' : 'Load playlists from YouTube'
    : state.busy ? 'Refreshing…' : 'Refresh from YouTube'

  return (
    <div className="playlist-line">
      <p id={textId} className="playlist-line__text">{text}</p>
      <div role="status" className="playlist-line__outcome">
        {msg && (
          <p className={`playlist-line__message playlist-line__message--${msg.tone}`}>
            {msg.text}
            {msg.stillWorksFrom && (
              <>
                {' '}The list from <ListTime iso={msg.stillWorksFrom} /> still works.
              </>
            )}
            {msg.accountLink && (
              <>
                {' '}<Link to="/settings#youtube-account">View account status</Link>
              </>
            )}
          </p>
        )}
      </div>
      <div className="playlist-line__actions">
        {list.status === 'not_connected' && connectLink && (
          <Link ref={connectRef} to="/settings#youtube-account">Connect YouTube account</Link>
        )}
        {list.status === 'loaded' && list.playlists.length === 0 && (
          <a href="https://www.youtube.com" target="_blank" rel="noopener noreferrer">
            Create a playlist on YouTube{' '}
            <ExternalLink size={14} aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        )}
        {showButton && (
          <Button
            small={list.status === 'loaded'}
            className="playlist-line__button"
            aria-disabled={busy || undefined}
            aria-describedby={textId}
            onClick={() => state.refresh()}
          >
            {busy && <Loader2 size={14} className={motion === 'still' ? undefined : 'spinner'} aria-hidden="true" />}
            {label}
          </Button>
        )}
      </div>
    </div>
  )
}
