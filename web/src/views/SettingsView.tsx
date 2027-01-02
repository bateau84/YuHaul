import { SourceLabel } from '../components/SourceAttribution'
import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../api/client'
import { ApiError } from '../api/core'
import { usePlaylistList } from '../hooks/usePlaylistList'
import { PlaylistListLine } from '../components/PlaylistListLine'
import { loadedPlaylists, pickerPlaceholder } from '../lib/playlist-list'
import { useToast } from '../hooks/useToast'
import { Link, useLocation } from 'react-router-dom'
import { Panel, YuStage } from '../components/ui'
import { accountNeed } from '../yu/board'
import { accountBubble, scheduleBubble } from '../yu/speech'
import { scheduleNeedsYou } from '../lib/schedule'
import { ScheduleSettings } from '../components/ScheduleSettings'
import { YuLooksSettings } from '../yu/YuLooksSettings'
import { formatClock, useYuPrefs } from '../yu/prefs'
import { isPreviewing, previewStageProps, todaysLook, type WardrobePreview } from '../yu/wardrobe'
import type {
  Settings,
  RetentionPlaylist,
  CorpusImportJobStatus,
  CorpusImportMetadata,
  CorpusImportPreview,
  CorpusImportStatus,
} from '../types'

// Session-scoped job id for same-process status recovery. Status itself lives
// in the server process (ARS-002); this id only lets Settings re-read it after
// navigation/reload and detect a process restart (404) honestly.
const CORPUS_IMPORT_ID_KEY = 'yuhaul.corpus_import_id'
const CORPUS_STATUS_POLL_MS = 1000

const CORPUS_STATUS_LABELS: Record<CorpusImportJobStatus, string> = {
  queued: 'Import queued',
  running: 'Importing…',
  cancel_requested: 'Cancelling — stopping at the next committed chunk…',
  cancelled: 'Import cancelled',
  completed: 'Import complete',
  failed: 'Import failed',
}

// Stable ARS-002 error-reason codes to user-facing wording; unknown codes fall
// back to the code itself so no count is ever hidden.
const CORPUS_ERROR_REASON_LABELS: Record<string, string> = {
  row_read_failed: 'source row could not be read',
  empty_video_id: 'missing video ID',
  empty_fingerprint: 'title produced no fingerprint tokens',
  destination_lookup_failed: 'destination lookup failed',
  fingerprint_insert_failed: 'fingerprint insert failed',
}

const MUTED_STYLE: React.CSSProperties = { color: 'var(--ink-faint)', fontSize: '0.875rem' }

const CORPUS_NOTICE_STYLE: React.CSSProperties = {
  border: '1px solid var(--line)',
  borderLeft: '4px solid var(--info-text)',
  borderRadius: 4,
  padding: '8px 12px',
  margin: '0 0 12px',
  fontSize: '0.875rem',
}

const CORPUS_ERROR_STYLE: React.CSSProperties = {
  ...CORPUS_NOTICE_STYLE,
  borderLeftColor: 'var(--bad-text)',
}

// Initial upload lookback card (BR-002 AC12; Settings design). The wording of a
// rejection is chosen by the server's closed reason code, never by its text; an
// unknown code gets the generic sentence.
const LOOKBACK_REJECTIONS: Record<string, string> = {
  blank: 'Enter a duration, such as 1 year or 30 days and 24 hours.',
  not_positive: 'Use a whole number greater than zero.',
  fractional: 'Use whole numbers, such as 2 days, not 1.5 days.',
  unsupported: 'Use years, days or hours, such as 1 year or 30 days and 24 hours.',
  repeated_unit: 'Use each unit once, such as 1 year and 2 days.',
  unrepresentable: 'That duration is too long to use. Enter a shorter one.',
}
const LOOKBACK_GENERIC_REJECTION = LOOKBACK_REJECTIONS.unsupported

type LookbackMessage = { kind: 'saved' | 'error'; text: string }

// The saved lookback has its own owner (the state and its Save button below).
// Every response carrying general settings goes through this split, so a
// general save or load that was in flight while the lookback was saved can
// never put its older copy back.
type GeneralSettings = Omit<Settings, 'initial_upload_lookback'>
type SavedLookback = string | null | undefined // undefined: not reported; null: unreadable

function splitSettings(s: Settings): { general: GeneralSettings; lookback: SavedLookback } {
  const { initial_upload_lookback: reported, ...general } = s
  // Anything but a non-blank string cannot be shown as a value, so it is the
  // repair state, never the default.
  const lookback = reported === undefined ? undefined : typeof reported === 'string' && reported.trim() !== '' ? reported : null
  return { general, lookback }
}

function isTerminalImportStatus(status: CorpusImportJobStatus): boolean {
  return status === 'cancelled' || status === 'completed' || status === 'failed'
}

function isNotFound(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : 'Unexpected error'
}

// Design amendment (Settings corpus import recency): exact accepted copy for
// the null state. Null means no reliable timestamp is recorded, never that the
// corpus is empty or that no import ever occurred.
const CORPUS_RECENCY_NULL_VALUE = 'Not recorded'
const CORPUS_RECENCY_NULL_HELPER =
  'No reliable import date is available. This can occur when the database predates import tracking. Run a successful import to establish a timestamp.'

// Renders the durable RFC 3339 value in the user's local timezone as
// "<Month> <Day>, <Year> at <Time>". A malformed wire value yields null and is
// presented like the recorded-null state rather than crashing Settings.
function formatCorpusRecency(iso: string, format: 'default' | '12-hour' | '24-hour'): string | null {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return null
  const date = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(at)
  const time = formatClock(at, { hour: 'numeric', minute: '2-digit' }, format, 'en-US')
  return `${date} at ${time}`
}

export function SettingsView() {
  const { timeFormat } = useYuPrefs()
  // The wardrobe preview shown on this page's one Yu stage. Page state only:
  // leaving Settings drops it.
  const [wardrobe, setWardrobe] = useState<WardrobePreview>(todaysLook)
  const outfitSelectRef = useRef<HTMLSelectElement>(null)
  const backToToday = () => {
    setWardrobe(todaysLook)
    // The Back to today button disappears with the preview bubble.
    outfitSelectRef.current?.focus()
  }
  const [settings, setSettings] = useState<GeneralSettings | null>(null)
  const [lookbackSaved, setLookbackSaved] = useState<SavedLookback>(undefined)
  const [playlists, setPlaylists] = useState<RetentionPlaylist[]>([])
  const [selectedPlaylistId, setSelectedPlaylistId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [retryKey, setRetryKey] = useState(0)
  // The lookback is edited and saved on its own: neither its saved value nor its
  // draft is part of `settings`, so no other field's save can carry or replace
  // it (Settings design).
  const [lookbackDraft, setLookbackDraft] = useState<string | null>(null)
  const [lookbackSaving, setLookbackSaving] = useState(false)
  const [lookbackMessage, setLookbackMessage] = useState<LookbackMessage | null>(null)
  const lookbackInput = useRef<HTMLInputElement>(null)
  const { addToast } = useToast()
  // Yu's [Connect] / [Reconnect] link here: once the page has loaded, move
  // focus to the account section so the person lands where they act.
  const location = useLocation()
  // Insights links to #keeper-playlists and #channel-trend the same way.
  const accountRef = useRef<HTMLElement>(null)
  const keeperRef = useRef<HTMLElement>(null)
  const trendRef = useRef<HTMLElement>(null)
  const focusedHashRef = useRef<string | null>(null)
  const loaded = settings !== null
  useEffect(() => {
    const target = { '#youtube-account': accountRef, '#keeper-playlists': keeperRef, '#channel-trend': trendRef }[location.hash]
    if (!loaded || !target || focusedHashRef.current === location.hash) return
    focusedHashRef.current = location.hash
    target.current?.focus()
  }, [loaded, location.hash])

  useEffect(() => {
    let cancelled = false
    Promise.all([api.getSettings(), api.listRetentionPlaylists()])
      .then(([s, p]) => {
        if (cancelled) return
        const split = splitSettings(s)
        setSettings(split.general)
        setLookbackSaved(split.lookback)
        setPlaylists(p)
        setLoading(false)
      })
      .catch((err) => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Failed to load settings')
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [retryKey])

  // The saved playlist list backing the retention selector (ADR-039). It is
  // read (free) only while the account is connected; only the line's button
  // asks YouTube.
  const accountConnected = settings?.account_connected ?? false
  const userPlaylistList = usePlaylistList(accountConnected)
  const userPlaylists = loadedPlaylists(userPlaylistList)
  const addablePlaylists = userPlaylists.filter((p) => !playlists.some((r) => r.playlist_id === p.playlist_id))
  const allChosen = userPlaylists.length > 0 && addablePlaylists.length === 0

  function retry() {
    setLoading(true)
    setError(null)
    setRetryKey((k) => k + 1)
  }

  // Handle OAuth callback result in the URL query string.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const auth = params.get('auth')
    if (!auth) return

    if (auth === 'connected') {
      addToast('YouTube account connected', 'success')
    } else if (auth === 'error') {
      addToast('Account connection failed. Please try again.', 'error')
    }

    // Refresh account status and strip the query parameter.
    api.getAccountStatus().then((status) => {
      setSettings((s) =>
        s
          ? {
              ...s,
              account_connected: status.connected,
              authorization_state: status.authorization_state,
              authorization_reason: status.authorization_reason,
              account_email: status.email,
            }
          : s,
      )
    })

    params.delete('auth')
    const qs = params.toString()
    const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname
    window.history.replaceState({}, '', url)
  }, [addToast])

  const [corpusFile, setCorpusFile] = useState<File | null>(null)
  const [corpusPreview, setCorpusPreview] = useState<CorpusImportPreview | null>(null)
  const [corpusPreviewing, setCorpusPreviewing] = useState(false)
  const [corpusPreviewError, setCorpusPreviewError] = useState<string | null>(null)
  const [corpusStarting, setCorpusStarting] = useState(false)
  const [corpusStartError, setCorpusStartError] = useState<string | null>(null)
  const [corpusJob, setCorpusJob] = useState<CorpusImportStatus | null>(null)
  const [corpusStatusError, setCorpusStatusError] = useState<string | null>(null)
  const [corpusCancelPending, setCorpusCancelPending] = useState(false)
  const [corpusRestartLost, setCorpusRestartLost] = useState(false)
  const [corpusRecoveryKey, setCorpusRecoveryKey] = useState(0)
  // Durable recency (ARS-002 metadata), independent of process-local job state.
  const [corpusRecency, setCorpusRecency] = useState<CorpusImportMetadata | null>(null)
  const [corpusRecencyError, setCorpusRecencyError] = useState<string | null>(null)
  // Bumped when the displayed recency must be re-read (import completion,
  // explicit retry); same key pattern as corpusRecoveryKey below.
  const [corpusRecencyKey, setCorpusRecencyKey] = useState(0)

  // Durable recency survives restarts and is read independently of the
  // in-process job-status endpoints (ARS-002). A failed read is surfaced as a
  // fetch error distinct from a recorded null; no other date is substituted.
  useEffect(() => {
    let cancelled = false
    api
      .getCorpusImportMetadata()
      .then((metadata) => {
        if (cancelled) return
        setCorpusRecency(metadata)
        setCorpusRecencyError(null)
      })
      .catch((err) => {
        if (cancelled) return
        setCorpusRecencyError(messageOf(err))
      })
    return () => {
      cancelled = true
    }
  }, [corpusRecencyKey])

  const adoptCorpusJob = useCallback((state: CorpusImportStatus) => {
    sessionStorage.setItem(CORPUS_IMPORT_ID_KEY, state.import_id)
    setCorpusJob(state)
    setCorpusStatusError(null)
    setCorpusRestartLost(false)
  }, [])

  const markCorpusStatusLost = useCallback(() => {
    // The server process restarted: job status is gone for good while rows
    // already committed to the database remain. Drop to the neutral ready
    // state without a fabricated summary.
    sessionStorage.removeItem(CORPUS_IMPORT_ID_KEY)
    setCorpusJob(null)
    setCorpusStatusError(null)
    setCorpusRestartLost(true)
  }, [])

  const applyCorpusJobUpdate = useCallback(
    (state: CorpusImportStatus) => {
      const wasActive = corpusJob !== null && !isTerminalImportStatus(corpusJob.status)
      adoptCorpusJob(state)
      if (state.status === 'completed') {
        // The durable marker commits before completed is reported, even when
        // a newly started job finishes before its first status read.
        setCorpusRecencyKey((k) => k + 1)
      }
      // SC-004 completion toast, only when this session observed the transition
      // (never when a terminal job is merely recovered on mount).
      if (wasActive && state.status === 'completed') {
        const total =
          typeof state.total_corpus_size === 'number' ? ` Total corpus: ${state.total_corpus_size.toLocaleString()} titles.` : ''
        addToast(
          `Imported ${state.inserted.toLocaleString()} new historical titles (${state.skipped.toLocaleString()} already present, ${state.errors.toLocaleString()} errors).${total}`,
          'success',
        )
      }
    },
    [corpusJob, adoptCorpusJob, addToast],
  )

  const readCorpusJobStatus = useCallback(
    async (importId: string, isActive: () => boolean): Promise<void> => {
      try {
        const state = await api.getCorpusImportStatus(importId)
        if (!isActive()) return
        applyCorpusJobUpdate(state)
      } catch (err) {
        if (!isActive()) return
        if (isNotFound(err)) markCorpusStatusLost()
        else setCorpusStatusError(`Could not read import status: ${messageOf(err)}`)
      }
    },
    [applyCorpusJobUpdate, markCorpusStatusLost],
  )

  // Recover process-local import status when Settings is entered or re-entered
  // (ARS-002). Same-process navigation/reload recovers through
  // GET /api/corpus/import; a stored job id that then 404s means the server
  // process restarted and the status was lost.
  useEffect(() => {
    let cancelled = false

    async function recover() {
      try {
        const latest = await api.getLatestCorpusImport()
        if (cancelled) return
        if (latest) {
          adoptCorpusJob(latest)
          return
        }
        const storedId = sessionStorage.getItem(CORPUS_IMPORT_ID_KEY)
        if (!storedId) return
        try {
          const state = await api.getCorpusImportStatus(storedId)
          if (!cancelled) adoptCorpusJob(state)
        } catch (err) {
          if (cancelled) return
          if (isNotFound(err)) markCorpusStatusLost()
          else setCorpusStatusError(`Could not read import status: ${messageOf(err)}`)
        }
      } catch (err) {
        if (cancelled) return
        setCorpusStatusError(`Could not check import status: ${messageOf(err)}`)
      }
    }

    void recover()
    return () => {
      cancelled = true
    }
  }, [corpusRecoveryKey, adoptCorpusJob, markCorpusStatusLost])

  // Poll the active job. Leaving Settings never cancels: the timer is cleared
  // on unmount while the server keeps importing until cancelled explicitly.
  useEffect(() => {
    if (!corpusJob || isTerminalImportStatus(corpusJob.status) || corpusStatusError) return
    let active = true
    const timer = setTimeout(() => {
      void readCorpusJobStatus(corpusJob.import_id, () => active)
    }, CORPUS_STATUS_POLL_MS)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [corpusJob, corpusStatusError, readCorpusJobStatus])

  async function retryCorpusStatusCheck() {
    if (corpusJob) await readCorpusJobStatus(corpusJob.import_id, () => true)
    else setCorpusRecoveryKey((k) => k + 1)
  }

  async function previewCorpusFile(file: File) {
    setCorpusFile(file)
    setCorpusPreview(null)
    setCorpusPreviewError(null)
    setCorpusStartError(null)
    setCorpusPreviewing(true)
    try {
      setCorpusPreview(await api.previewCorpusImport(file))
    } catch (err) {
      setCorpusPreviewError(messageOf(err))
    } finally {
      setCorpusPreviewing(false)
    }
  }

  function onCorpusFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // Reset so choosing the same file again re-triggers the change event.
    event.target.value = ''
    if (!file) return
    void previewCorpusFile(file)
  }

  function resetCorpusSelection() {
    setCorpusFile(null)
    setCorpusPreview(null)
    setCorpusPreviewError(null)
    setCorpusStartError(null)
  }

  async function startCorpusImportJob() {
    if (!corpusFile) return
    setCorpusStarting(true)
    setCorpusStartError(null)
    try {
      // Confirmation re-submits the selected file; the server repeats preflight
      // rather than trusting the preview (ARS-002).
      const started = await api.startCorpusImport(corpusFile)
      sessionStorage.setItem(CORPUS_IMPORT_ID_KEY, started.import_id)
      setCorpusPreview(null)
      setCorpusFile(null)
      try {
        applyCorpusJobUpdate(await api.getCorpusImportStatus(started.import_id))
      } catch (err) {
        if (isNotFound(err)) markCorpusStatusLost()
        else setCorpusStatusError(`Import started, but its status could not be read: ${messageOf(err)}`)
      }
    } catch (err) {
      setCorpusStartError(messageOf(err))
    } finally {
      setCorpusStarting(false)
    }
  }

  async function cancelCorpusImportJob() {
    if (!corpusJob) return
    setCorpusCancelPending(true)
    try {
      applyCorpusJobUpdate(await api.cancelCorpusImport(corpusJob.import_id))
    } catch (err) {
      if (isNotFound(err)) markCorpusStatusLost()
      else setCorpusStatusError(`Could not cancel the import: ${messageOf(err)}`)
    } finally {
      setCorpusCancelPending(false)
    }
  }

  function resetCorpusImport() {
    setCorpusJob(null)
    setCorpusFile(null)
    setCorpusPreview(null)
    setCorpusPreviewError(null)
    setCorpusStartError(null)
    setCorpusStatusError(null)
  }

  async function saveSettings(patch: Partial<Settings>) {
    if (!settings) return
    // The schedule is saved only by its own card: a schedule read before
    // another tab or browser saved a new one would silently put the old one
    // back (admin design, Settings → Schedule).
    const { schedule: _schedule, schedule_status: _status, ...others } = settings
    try {
      const updated = await api.updateSettings({ ...others, ...patch })
      setSettings(splitSettings(updated).general)
      addToast('Settings saved', 'success')
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to save settings', 'error')
    }
  }

  // Validation happens on the server only when Save is pressed, never per
  // keystroke or on blur. The field then shows the server's canonical value.
  async function saveLookback() {
    if (lookbackSaved === undefined) return
    const saved = lookbackSaved
    const entered = lookbackDraft ?? saved ?? ''
    const savedSentence = saved ? `The saved lookback is still ${saved}.` : 'No readable lookback is saved.'
    setLookbackSaving(true)
    setLookbackMessage(null)
    try {
      const result = await api.setInitialUploadLookback(entered)
      setLookbackSaved(result.initial_upload_lookback)
      setLookbackDraft(null)
      setLookbackMessage({ kind: 'saved', text: `Saved: ${result.initial_upload_lookback}.` })
    } catch (err) {
      if (err instanceof ApiError && err.status === 400) {
        const reason = (err.reason && LOOKBACK_REJECTIONS[err.reason]) || LOOKBACK_GENERIC_REJECTION
        setLookbackMessage({ kind: 'error', text: `Not saved. ${reason} ${savedSentence}` })
      } else {
        // The server may have committed before the failure was reported, so
        // never say nothing was saved. Saving the same value again is safe.
        const maybe = saved ? `${saved} or ${entered}` : entered
        setLookbackMessage({
          kind: 'error',
          text: `Could not confirm the save. The saved lookback may be ${maybe}. Press Save lookback to try again, or reload Settings to check.`,
        })
      }
    } finally {
      setLookbackSaving(false)
      lookbackInput.current?.focus()
    }
  }

  async function addPlaylist() {
    const chosen = userPlaylists.find((p) => p.playlist_id === selectedPlaylistId)
    if (!chosen) return
    try {
      const created = await api.createRetentionPlaylist({
        playlist_id: chosen.playlist_id,
        playlist_name: chosen.playlist_name,
      })
      setPlaylists((prev) => [...prev, created])
      setSelectedPlaylistId('')
      addToast('Retention playlist added', 'success')
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to add playlist', 'error')
    }
  }

  async function removePlaylist(id: number) {
    try {
      await api.deleteRetentionPlaylist(id)
      setPlaylists((prev) => prev.filter((p) => p.id !== id))
      addToast('Retention playlist removed', 'success')
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to remove playlist', 'error')
    }
  }

  async function connectAccount() {
    try {
      const res = await api.initiateOAuth()
      window.location.assign(res.auth_url)
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to start OAuth flow', 'error')
    }
  }

  async function disconnect() {
    try {
      await api.disconnectAccount()
      setSettings((s) =>
        s ? { ...s, account_connected: false, authorization_state: 'disconnected', authorization_reason: null, account_email: undefined } : s,
      )
      addToast('Account disconnected', 'success')
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to disconnect account', 'error')
    }
  }

  if (loading) return <div className="empty-state">Loading settings...</div>
  if (error) {
    return (
      <>
        <div className="page-header">
          <h1 className="page-title">Settings</h1>
        </div>
        <YuStage prop="workshop" offline onRetry={retry} />
        <div className="card" role="alert">
          <h2 className="section-title">Error loading settings</h2>
          <p>{error}</p>
          <button className="button button--primary" onClick={retry}>Retry</button>
        </div>
      </>
    )
  }
  if (!settings) return null

  const lookbackSavedText = lookbackSaved ?? ''
  const lookbackValue = lookbackDraft ?? lookbackSavedText
  const lookbackError = lookbackMessage?.kind === 'error' ? lookbackMessage.text : null

  // An account that is not usable makes Yu ask for help (design §6.2), and the
  // bubble says so first.
  const need = accountNeed({ connected: settings.account_connected, authorization_state: settings.authorization_state })
  // A saved schedule zone this server can't load stops scheduled hauls; the
  // account comes first among Needs you reasons (design §6.3).
  const scheduleStatus = settings.schedule_status
  const scheduleNeed = scheduleNeedsYou(scheduleStatus)

  return (
    <>
      <div className="page-header">
        <h1 className="page-title">Settings</h1>
      </div>
      {/* Yu's workshop (§7, owner decision 2026-12-11); the mirror only while a
          wardrobe preview is shown. */}
      <YuStage
        prop={isPreviewing(wardrobe) ? 'mirror' : 'workshop'}
        mood={need || scheduleNeed ? 'needs-you' : undefined}
        {...previewStageProps(wardrobe)}
        moodLead={need ? [accountBubble(need)] : scheduleNeed && scheduleStatus ? [scheduleBubble(scheduleStatus, '#schedule-warning')] : undefined}
        bubbles={[
          isPreviewing(wardrobe)
            ? { text: 'Preview only. Nothing is saved.', actions: [{ label: 'Back to today', onClick: backToToday }] }
            : { text: 'This is how I look today.' },
        ]}
      />

      <YuLooksSettings preview={wardrobe} onPreviewChange={setWardrobe} outfitSelectRef={outfitSelectRef} />

      <ScheduleSettings
        schedule={settings.schedule}
        status={settings.schedule_status}
        onSaved={(s) => setSettings(splitSettings(s).general)}
      />

      <div className="card" style={{ marginBottom: 16 }}>
        <h2 className="section-title">Discovery</h2>
        {lookbackSaved === undefined ? (
          <p style={MUTED_STYLE}>Saved lookback: unavailable. Reload Settings.</p>
        ) : (
          <form
            aria-busy={lookbackSaving}
            onSubmit={(e) => {
              e.preventDefault()
              if (!lookbackSaving && lookbackValue !== lookbackSavedText) void saveLookback()
            }}
          >
            <label className="form-label" htmlFor="initial-upload-lookback">Initial upload lookback</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <input
                id="initial-upload-lookback"
                ref={lookbackInput}
                type="text"
                className="form-input"
                style={{ flex: '1 1 14rem', minWidth: 0, width: 'auto' }}
                autoComplete="off"
                spellCheck={false}
                value={lookbackValue}
                readOnly={lookbackSaving}
                aria-invalid={lookbackError ? true : undefined}
                aria-describedby={lookbackError ? 'initial-upload-lookback-hint initial-upload-lookback-error' : 'initial-upload-lookback-hint'}
                onChange={(e) => {
                  setLookbackDraft(e.target.value)
                  setLookbackMessage(null)
                }}
              />
              <button
                type="submit"
                className="button button--primary"
                disabled={lookbackSaving || lookbackValue === lookbackSavedText}
              >
                {lookbackSaving ? 'Saving…' : 'Save lookback'}
              </button>
            </div>
            <p id="initial-upload-lookback-hint" style={MUTED_STYLE}>
              Whole years, days and hours, joined by “and”. Examples: 1 year, 30 days and 24 hours. The default is 1 year.
            </p>
            <p style={{ margin: '0 0 4px' }}>
              {lookbackSaved === null
                ? 'Saved lookback: unreadable. Save a new value to repair it.'
                : `Saved lookback: ${lookbackSaved}`}
            </p>
            <p role="status" id="initial-upload-lookback-status" style={{ margin: 0 }}>
              {lookbackMessage?.kind === 'saved' ? lookbackMessage.text : ''}
            </p>
            {lookbackError && (
              <p id="initial-upload-lookback-error" className="form-error">{lookbackError}</p>
            )}
          </form>
        )}
        <p style={MUTED_STYLE}>
          Used when YuHaul scans a channel that has no saved scan point. YuHaul counts back from when that scan starts, using the date YouTube says each video was published, and imports uploads published since then. An upload YouTube returns without a publication date is not imported, and the channel's scan point is not saved until it can be dated.
        </p>
        <p style={MUTED_STYLE}>
          A channel's scan point is saved only when its scan finishes and imports at least one upload. Later scans look only at uploads added since that point, whatever this setting says. A scan that stops before it finishes, or finishes with nothing to import, saves no scan point, so the next scan of that channel counts back again from its own start, using the lookback saved then. Uploads published between the earlier window's start and the new start, and not yet imported, can then be missed.
        </p>
        <p style={MUTED_STYLE}>
          Saving does not start a scan or change any saved scan point. This limits which videos are imported, not how many pages YouTube has to be asked for. Backtest and other simulations are not affected.
        </p>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2 className="section-title">Quota</h2>
        <label className="form-label" htmlFor="quota-limit">Daily quota limit</label>
        <input
          id="quota-limit"
          type="number"
          className="form-input"
          value={settings.quota_limit}
          onChange={(e) => setSettings({ ...settings, quota_limit: Number(e.target.value) })}
          onBlur={() => saveSettings({ quota_limit: settings.quota_limit })}
        />
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2 className="section-title">Duplicate detection</h2>
        <label className="form-label" htmlFor="threshold">Similarity threshold: {settings.duplicate_threshold}</label>
        <input
          id="threshold"
          type="range"
          min={0}
          max={1}
          step={0.01}
          className="form-input"
          value={settings.duplicate_threshold}
          onChange={(e) => setSettings({ ...settings, duplicate_threshold: Number(e.target.value) })}
          onBlur={() => {
            api.setDuplicateThreshold(settings.duplicate_threshold)
            addToast('Threshold updated', 'success')
          }}
        />
        <p style={{ color: 'var(--ink-faint)', fontSize: '0.875rem' }}>
          Only different videos in the historical corpus can be duplicate matches. Exact title matches do not depend on this threshold; fuzzy title matches use it. A video never matches itself by video ID.
        </p>
        <p className="duplicate-handling-explanation">
          Duplicate matches do not stop routing. Videos continue through eligible routes and playlist actions; exclusions, route conditions and order, final-route rules, quota and failure handling, and completed-action checks still apply.
        </p>
      </div>

      <section className="card" style={{ marginBottom: 16 }} id="youtube-account" aria-labelledby="youtube-account-title" tabIndex={-1} ref={accountRef}>
        <h2 className="section-title" id="youtube-account-title">Account</h2>
        {settings.account_connected ? (
          <>
            <p>{settings.account_email ? `Connected as ${settings.account_email}` : 'Connected'}</p>
            {settings.authorization_state === 'renewal_unavailable' && (
              <p role="status" style={{ color: 'var(--ink-faint)' }}>
                Access renewal is temporarily failing; it will be retried automatically.
              </p>
            )}
            <button className="button button--danger" onClick={disconnect}>Disconnect account</button>
          </>
        ) : (
          <>
            <p>
              {settings.authorization_state === 'reconnect_required'
                ? 'YouTube access was revoked or can no longer be renewed. Reconnect your account.'
                : 'Account not connected.'}
            </p>
            <button className="button button--primary" onClick={connectAccount}>Connect YouTube account</button>
          </>
        )}
      </section>

      <section className="card" style={{ marginBottom: 16 }} id="keeper-playlists" aria-labelledby="keeper-playlists-title" tabIndex={-1} ref={keeperRef}>
        <div className="source-row">
          <h2 className="section-title" id="keeper-playlists-title">Retention playlists</h2>
          {playlists.length > 0 && <SourceLabel text="names from YouTube" details="Playlist names come from YouTube." />}
        </div>
        <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 16px' }}>
          {playlists.map((p) => (
            <li key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
              <span>{p.playlist_name} ({p.playlist_id})</span>
              <button className="button" onClick={() => removePlaylist(p.id)}>Remove</button>
            </li>
          ))}
        </ul>
        {settings.account_connected ? (
          <>
            <PlaylistListLine state={userPlaylistList} connectLink={false} />
            <label className="form-label" htmlFor="retention-playlist-select">
              Add a retention playlist
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <select
                id="retention-playlist-select"
                className="form-select"
                value={selectedPlaylistId}
                onChange={(e) => setSelectedPlaylistId(e.target.value)}
                disabled={addablePlaylists.length === 0}
              >
                <option value="">
                  {allChosen ? 'All listed playlists are already retention playlists' : pickerPlaceholder(userPlaylistList)}
                </option>
                {addablePlaylists.map((p) => (
                  <option key={p.playlist_id} value={p.playlist_id}>
                    {p.playlist_name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="button button--primary"
                onClick={() => void addPlaylist()}
                disabled={!selectedPlaylistId}
              >
                Add
              </button>
            </div>
          </>
        ) : (
          <p style={MUTED_STYLE}>
            Connect your YouTube account to choose your playlists for retention.
          </p>
        )}
      </section>

      <ChannelTrendSettings
        sectionRef={trendRef}
        recent={settings.channel_trend_recent_days ?? 30}
        earlier={settings.channel_trend_earlier_days ?? 90}
        onSaved={(recent, earlier) => setSettings({ ...settings, channel_trend_recent_days: recent, channel_trend_earlier_days: earlier })}
      />

      <div className="card">
        <h2 className="section-title">Data</h2>
        <CorpusImportRecency
          timeFormat={timeFormat}
          metadata={corpusRecency}
          error={corpusRecencyError}
          onRetry={() => setCorpusRecencyKey((k) => k + 1)}
        />
        <div style={{ fontWeight: 600, margin: '0 0 8px' }}>Historical corpus import</div>
        <p style={{ ...MUTED_STYLE, margin: '0 0 12px' }}>
          Select the prior application&apos;s SQLite database (.db or .sqlite) to preview it and append its historical titles to
          the duplicate-detection corpus. Import is append-only: video IDs already in the corpus are skipped, and no existing
          entry is replaced.
        </p>

        {corpusRestartLost && (
          <div role="status" aria-live="polite" style={CORPUS_NOTICE_STYLE}>
            Import status is unavailable because the server restarted — this import&apos;s progress and result cannot be shown.
            Rows already committed remain in the corpus. Select the same SQLite file and start the import again to retry;
            existing video IDs are skipped.
          </div>
        )}

        {corpusStatusError && (
          <div role="alert" aria-live="assertive" style={CORPUS_ERROR_STYLE}>
            <p style={{ margin: '0 0 8px' }}>{corpusStatusError}</p>
            <button type="button" className="button" onClick={() => void retryCorpusStatusCheck()}>Retry</button>
          </div>
        )}

        {corpusJob ? (
          <CorpusImportJobPanel
            job={corpusJob}
            cancelPending={corpusCancelPending}
            onCancel={() => void cancelCorpusImportJob()}
            onReset={resetCorpusImport}
          />
        ) : (
          <>
            {corpusPreviewError && (
              <div role="alert" aria-live="assertive" style={CORPUS_ERROR_STYLE}>
                <p style={{ margin: '0 0 8px' }}>{corpusPreviewError}</p>
                {corpusFile && (
                  <button type="button" className="button" onClick={() => void previewCorpusFile(corpusFile)}>
                    Retry preview
                  </button>
                )}
              </div>
            )}

            {corpusStartError && (
              <div role="alert" aria-live="assertive" style={CORPUS_ERROR_STYLE}>
                <p style={{ margin: 0 }}>{corpusStartError}</p>
              </div>
            )}

            {corpusPreviewing ? (
              <p role="status" aria-live="polite" style={{ margin: 0 }}>
                Reading preview…
              </p>
            ) : corpusPreview ? (
              <div>
                <div role="status" aria-live="polite">
                  <p style={{ margin: '0 0 4px' }}>
                    {corpusPreview.source_row_count.toLocaleString()} titles found in source database.
                  </p>
                  <p style={{ margin: '0 0 4px' }}>
                    {corpusPreview.already_present_count.toLocaleString()} video identifiers already exist in corpus (will be
                    skipped).
                  </p>
                  {corpusPreview.sample_titles.length > 0 ? (
                    <>
                      <p style={{ margin: '0 0 4px' }}>
                        First {corpusPreview.sample_titles.length} sample titles shown for confirmation:
                      </p>
                      <ul style={{ margin: '0 0 8px', paddingLeft: 20 }}>
                        {corpusPreview.sample_titles.map((title, index) => (
                          <li key={`${index}-${title}`}>{title}</li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p style={{ margin: '0 0 4px' }}>No sample titles are available in this source.</p>
                  )}
                  <p style={{ ...MUTED_STYLE, margin: '0 0 12px' }}>
                    Preview only — nothing is written to the corpus until you start the import. The source database has no date
                    column, so no dates are reported.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="button button--primary"
                    onClick={() => void startCorpusImportJob()}
                    disabled={corpusStarting}
                  >
                    {corpusStarting ? 'Starting import…' : 'Start import'}
                  </button>
                  <button type="button" className="button" onClick={resetCorpusSelection}>
                    Choose a different file
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <label className="form-label" htmlFor="corpus-import-file">
                  SQLite database file
                </label>
                <input
                  id="corpus-import-file"
                  type="file"
                  className="form-input"
                  accept=".db,.sqlite"
                  onChange={onCorpusFileChange}
                />
              </div>
            )}
          </>
        )}
      </div>

      <Panel title="Test drives & backtest" style={{ marginTop: 16 }}>
        <p style={{ marginTop: 0 }}>Try a configuration against past videos without changing any playlist.</p>
        <Link to="/backtest">Open test drives &amp; backtest</Link>
      </Panel>

      <Panel title="Change history">
        <p style={{ marginTop: 0 }}>Every saved configuration, with differences and restore.</p>
        <Link to="/history">Open change history</Link>
      </Panel>
    </>
  )
}

interface CorpusImportJobPanelProps {
  job: CorpusImportStatus
  cancelPending: boolean
  onCancel: () => void
  onReset: () => void
}

function CorpusImportJobPanel({ job, cancelPending, onCancel, onReset }: CorpusImportJobPanelProps) {
  const terminal = isTerminalImportStatus(job.status)
  const cancelling = cancelPending || job.status === 'cancel_requested'
  const percent = job.total > 0 ? Math.round((job.processed / job.total) * 100) : 0
  const rateText = job.rate_per_second != null ? ` — ~${Math.round(job.rate_per_second).toLocaleString()} titles/sec` : ''
  const etaText =
    job.estimated_seconds_remaining != null ? ` — estimated ${job.estimated_seconds_remaining} seconds remaining` : ''
  const totalCorpusLine =
    typeof job.total_corpus_size === 'number' ? (
      <p style={{ margin: '0 0 4px' }}>
        Total corpus: {job.total_corpus_size.toLocaleString()} titles (actual destination row count after import)
      </p>
    ) : (
      <p style={{ margin: '0 0 4px' }}>Total corpus size unavailable.</p>
    )
  const errorReasons = Object.entries(job.error_counts_by_reason)

  return (
    <div>
      <div
        role={job.status === 'failed' ? 'alert' : 'status'}
        aria-live={job.status === 'failed' ? 'assertive' : 'polite'}
      >
        <p style={{ fontWeight: 600, margin: '0 0 8px' }}>{CORPUS_STATUS_LABELS[job.status]}</p>

        {job.status === 'queued' && <p style={{ ...MUTED_STYLE, margin: '0 0 4px' }}>Waiting for the import to start.</p>}

        {(job.status === 'running' || job.status === 'cancel_requested') && (
          <>
            <progress
              max={job.total > 0 ? job.total : 1}
              value={job.processed}
              aria-label="Import progress"
              style={{ width: '100%' }}
            />
            <p style={{ margin: '8px 0 4px' }}>
              {`Importing: ${job.processed.toLocaleString()} of ${job.total.toLocaleString()} titles (${percent}%)${rateText}${etaText}`}
            </p>
            <p style={{ ...MUTED_STYLE, margin: '0 0 4px' }}>
              {job.inserted.toLocaleString()} inserted · {job.skipped.toLocaleString()} already present ·{' '}
              {job.errors.toLocaleString()} failed
            </p>
          </>
        )}

        {terminal && (
          <>
            <p style={{ margin: '0 0 4px' }}>
              {job.inserted.toLocaleString()} newly inserted, {job.skipped.toLocaleString()} already present,{' '}
              {job.errors.toLocaleString()} failed.
            </p>
            {job.errors > 0 && errorReasons.length > 0 && (
              <ul style={{ margin: '0 0 8px', paddingLeft: 20 }}>
                {errorReasons.map(([reason, count]) => (
                  <li key={reason}>
                    {CORPUS_ERROR_REASON_LABELS[reason] ?? reason}: {count.toLocaleString()}
                  </li>
                ))}
              </ul>
            )}
            {totalCorpusLine}
            {job.status === 'completed' && job.errors > 0 && (
              <p style={{ ...MUTED_STYLE, margin: '0 0 4px' }}>
                Some source rows failed and were not imported; see the reasons above.
              </p>
            )}
            {job.status === 'cancelled' && (
              <p style={{ ...MUTED_STYLE, margin: '0 0 4px' }}>
                Rows committed before the cancellation remain in the corpus. Select the same SQLite file again to continue;
                existing video IDs are skipped.
              </p>
            )}
            {job.status === 'failed' && (
              <p style={{ ...MUTED_STYLE, margin: '0 0 4px' }}>
                Rows committed before the failure remain in the corpus. Select the same SQLite file again to retry; existing
                video IDs are skipped.
              </p>
            )}
          </>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        {terminal ? (
          <button type="button" className="button button--primary" onClick={onReset}>
            Import another file
          </button>
        ) : (
          <button
            type="button"
            className="button button--danger"
            onClick={onCancel}
            disabled={cancelling}
          >
            {cancelling ? 'Cancelling…' : 'Cancel import'}
          </button>
        )}
      </div>

      {!terminal && (
        <p style={{ ...MUTED_STYLE, margin: '8px 0 0' }}>
          Leaving Settings does not cancel the import — only the Cancel button stops it.
        </p>
      )}
    </div>
  )
}

interface CorpusImportRecencyProps {
  timeFormat: 'default' | '12-hour' | '24-hour'
  metadata: CorpusImportMetadata | null
  error: string | null
  onRetry: () => void
}

// Durable recency of the last successful corpus import, adjacent to the
// import controls (design amendment: Settings corpus import recency display).
// Three distinct states: a formatted local-time timestamp, a recorded null
// ("Not recorded", not an error state), and a fetch error ("unavailable"),
// which is shown as such rather than being conflated with a recorded null.
function CorpusImportRecency({ metadata, error, onRetry, timeFormat }: CorpusImportRecencyProps) {
  if (error) {
    return (
      <div style={{ margin: '0 0 16px' }}>
        <p style={{ margin: '0 0 4px' }}>
          <span id="corpus-recency-label">Last corpus import</span>{' '}
          <span id="corpus-recency-value" aria-labelledby="corpus-recency-label" aria-describedby="corpus-recency-help">
            unavailable
          </span>
        </p>
        <p id="corpus-recency-help" style={{ ...MUTED_STYLE, margin: '0 0 8px' }} role="status">
          Could not read the last import date: {error}
        </p>
        <button type="button" className="button" onClick={onRetry}>
          Retry
        </button>
      </div>
    )
  }

  // Nothing is shown until the durable value resolves.
  if (!metadata) return null

  const timestamp = metadata.last_successful_corpus_import_at
    ? formatCorpusRecency(metadata.last_successful_corpus_import_at, timeFormat)
    : null

  return (
    <div style={{ margin: '0 0 16px' }}>
      <p style={{ margin: '0 0 4px' }}>
        <span id="corpus-recency-label">Last corpus import</span>{' '}
        <span
          id="corpus-recency-value"
          aria-labelledby="corpus-recency-label"
          aria-describedby={timestamp ? undefined : 'corpus-recency-help'}
        >
          {timestamp ?? CORPUS_RECENCY_NULL_VALUE}
        </span>
      </p>
      {!timestamp && (
        <p id="corpus-recency-help" style={{ ...MUTED_STYLE, margin: 0 }}>
          {CORPUS_RECENCY_NULL_HELPER}
        </p>
      )}
    </div>
  )
}

// Settings → Channel trend (BR-045 AC7, ARS-022 §2.3): the lengths of the two
// periods each channel's trend compares. Only the owner changes them.
const TREND_FIELDS = [
  { key: 'recent', label: 'Recent period', max: 365 },
  { key: 'earlier', label: 'Earlier period', max: 730 },
] as const

function ChannelTrendSettings({ sectionRef, recent, earlier, onSaved }: {
  sectionRef: React.RefObject<HTMLElement | null>
  recent: number
  earlier: number
  onSaved: (recent: number, earlier: number) => void
}) {
  const { addToast } = useToast()
  const [draft, setDraft] = useState({ recent: String(recent), earlier: String(earlier) })
  const [errors, setErrors] = useState<{ recent?: string; earlier?: string }>({})
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const inputs = { recent: useRef<HTMLInputElement>(null), earlier: useRef<HTMLInputElement>(null) }

  async function save() {
    const parsed: Record<'recent' | 'earlier', number> = { recent: Number.NaN, earlier: Number.NaN }
    const next: typeof errors = {}
    for (const f of TREND_FIELDS) {
      const text = draft[f.key].trim()
      const n = Number(text)
      if (!/^\d+$/.test(text) || n < 1 || n > f.max) next[f.key] = `Enter a whole number of days from 1 to ${f.max}.`
      else parsed[f.key] = n
    }
    setErrors(next)
    setFailed(false)
    const firstInvalid = TREND_FIELDS.find((f) => next[f.key])
    if (firstInvalid) {
      inputs[firstInvalid.key].current?.focus()
      return
    }
    setSaving(true)
    try {
      const updated = await api.updateSettings({ channel_trend_recent_days: parsed.recent, channel_trend_earlier_days: parsed.earlier })
      onSaved(updated.channel_trend_recent_days ?? parsed.recent, updated.channel_trend_earlier_days ?? parsed.earlier)
      addToast('Trend periods saved.', 'success')
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="card" style={{ marginBottom: 16 }} id="channel-trend" aria-labelledby="channel-trend-title" tabIndex={-1} ref={sectionRef}>
      <h2 className="section-title" id="channel-trend-title">Channel trend</h2>
      <p>Insights compares each channel&apos;s recent period with the period just before it.</p>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          if (!saving) void save()
        }}
      >
        <div className="u-two-col">
          {TREND_FIELDS.map((f) => (
            <div key={f.key}>
              <label className="form-label" htmlFor={`channel-trend-${f.key}`}>{f.label}</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  id={`channel-trend-${f.key}`}
                  ref={inputs[f.key]}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={f.max}
                  step={1}
                  className="form-input"
                  value={draft[f.key]}
                  aria-invalid={errors[f.key] ? true : undefined}
                  aria-describedby={errors[f.key] ? `channel-trend-hint channel-trend-${f.key}-error` : 'channel-trend-hint'}
                  onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                />
                <span>days</span>
              </div>
              {errors[f.key] && <p id={`channel-trend-${f.key}-error`} className="form-error">{errors[f.key]}</p>}
            </div>
          ))}
        </div>
        <p id="channel-trend-hint" style={MUTED_STYLE}>YuHaul never changes these by itself.</p>
        <button type="submit" className="button button--primary" aria-disabled={saving || undefined}>
          {saving ? 'Saving…' : 'Save trend periods'}
        </button>
        {failed && <p role="alert" className="form-error">Couldn&apos;t save the trend periods. Nothing was changed.</p>}
      </form>
    </section>
  )
}
