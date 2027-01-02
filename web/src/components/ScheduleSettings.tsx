// Settings → Schedule and its time zone (admin design "Settings → Schedule and
// Its Time Zone"; BR-016 AC6–AC7.8; ARS-025 §2–§4). The card owns its draft
// and saves only on Save, sending the browser's zone only when the box is
// ticked. The facts come from the server's schedule_status.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useLocation } from 'react-router-dom'
import { TIME_FORMAT_CHANGE, useYuPrefs } from '../yu/prefs'
import * as api from '../api/client'
import { ApiError } from '../api/core'
import type { Settings } from '../types'
import {
  browserZone,
  nextHaulLine,
  saveSuccessMessage,
  scheduleZoneLabel,
  stoppedWarning,
  zoneControl,
  zoneLine,
  zoneOffsetAt,
  type RichText,
  type ScheduleStatus,
  type ZoneCheck,
  type ZoneControl,
} from '../lib/schedule'

const MUTED: CSSProperties = { color: 'var(--ink-faint)', fontSize: '0.875rem', margin: '4px 0 8px' }
const LINE: CSSProperties = { margin: '0 0 8px' }

type Message =
  | { kind: 'saved'; text: string; confirmation?: { before: ScheduleStatus | undefined; after: ScheduleStatus; now: Date } }
  | { kind: 'alert'; text: string } // "Saved, but …"
  | { kind: 'invalid' | 'zone' | 'unknown'; text: string }

export interface ScheduleSettingsProps {
  schedule: string
  status: ScheduleStatus | null | undefined
  // A save's response: the page adopts it (it carries every setting).
  onSaved: (settings: Settings) => void
}

function Rich({ parts }: { parts: RichText }) {
  return <>{parts.map((p, i) => (typeof p === 'string' ? p : 'wide' in p ? p.wide : <time key={i} dateTime={p.dateTime}>{p.text}</time>))}</>
}

export function ScheduleSettings({ schedule, status: rawStatus, onSaved }: ScheduleSettingsProps) {
  useYuPrefs()
  const status = rawStatus ?? undefined
  const [draft, setDraft] = useState<string | null>(null)
  const [ticked, setTicked] = useState(false)
  const [saving, setSaving] = useState(false)
  const [announceSavedMessage, setAnnounceSavedMessage] = useState(true)
  const savingRef = useRef(false)
  const [message, setMessage] = useState<Message | null>(null)
  const [browser, setBrowser] = useState<string | undefined>(browserZone)
  const [check, setCheck] = useState<ZoneCheck | undefined>(undefined)
  // The server refused this browser's zone on save: it is not offered again.
  const [refusedZone, setRefusedZone] = useState<string | null>(null)
  // Where focus goes once a save has ended and its message has rendered.
  const focusAfterSave = useRef<'field' | 'message' | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const warningRef = useRef<HTMLDivElement>(null)
  const messageRef = useRef<HTMLParagraphElement>(null)
  const location = useLocation()
  const focusedHash = useRef(false)

  // A format change can update a saved confirmation's clock, but is not a
  // second save and must not announce that visual reformatting as new status.
  useEffect(() => {
    const suppressAnnouncement = () => setAnnounceSavedMessage(false)
    window.addEventListener(TIME_FORMAT_CHANGE, suppressAnnouncement)
    return () => window.removeEventListener(TIME_FORMAT_CHANGE, suppressAnnouncement)
  }, [])

  // The browser's zone is read when Settings opens and when the page becomes
  // visible again. A changed zone unticks the box; nothing was saved yet.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const z = browserZone()
      setBrowser((old) => {
        if (old !== z) setTicked(false)
        return z
      })
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  // Whether this browser's zone is recognised, and whether it keeps the same
  // time as the schedule zone in use, is known before the box is offered.
  const savedZoneKey = `${status?.zone.source ?? ''}:${status?.zone.name ?? ''}`
  useEffect(() => {
    if (!browser) return
    let cancelled = false
    api.checkScheduleZone(browser)
      .then((c) => { if (!cancelled) setCheck(c) })
      .catch(() => { if (!cancelled) setCheck(undefined) })
    return () => { cancelled = true }
  }, [browser, savedZoneKey])

  let control: ZoneControl = zoneControl(status, browser, check)
  if (browser !== undefined && refusedZone === browser) control = { kind: 'unrecognised', zone: browser.slice(0, 64) }
  const boxOffered = control.kind === 'checkbox'
  const boxTicked = boxOffered && ticked
  const value = draft ?? schedule
  const dirty = value !== schedule || boxTicked
  const warning = stoppedWarning(status, control, browser, schedule)

  // Yu's [Fix the schedule] and the Board link land here: focus the warning
  // block, or the heading if the problem has meanwhile ended.
  useEffect(() => {
    if (location.hash !== '#schedule' || focusedHash.current) return
    focusedHash.current = true
    ;(warningRef.current ?? headingRef.current)?.focus()
  }, [location.hash])

  // Runs after the render that ends the busy state, so the refusal message
  // exists (and the field is editable) when it takes focus.
  useEffect(() => {
    const target = focusAfterSave.current
    if (target === null || saving) return
    focusAfterSave.current = null
    ;(target === 'message' ? messageRef.current : inputRef.current)?.focus()
  }, [saving, message])

  const now = new Date()
  const tickedZone = boxTicked && control.kind === 'checkbox'
    ? { name: control.zone, offset: check?.utc_offset_seconds ?? zoneOffsetAt(control.zone, now) }
    : undefined
  const zoneText = zoneLine(status, { ticked: tickedZone, every: schedule.trim().startsWith('@every') })
  const viewer = browser ? { iana: browser } : { local: true as const }
  const next = status ? nextHaulLine(status, now, { viewerZone: viewer, viewerName: browser, dirty }) : null
  const invalid = message?.kind === 'invalid' || (status?.state === 'expression_invalid' && draft === null)

  async function save() {
    if (savingRef.current || !dirty) return
    savingRef.current = true
    setSaving(true)
    setAnnounceSavedMessage(true)
    setMessage(null)
    const before = status
    const sentZone = boxTicked && control.kind === 'checkbox' ? control.zone : undefined
    let focus: 'field' | 'message' = 'field'
    try {
      const updated = await api.updateSettings({ schedule: value, ...(sentZone ? { schedule_zone: sentZone } : {}) })
      onSaved(updated)
      setDraft(null)
      setTicked(false)
      const after = updated.schedule_status ?? undefined
      if (after) {
        setAnnounceSavedMessage(true)
        const savedAt = new Date()
        const m = saveSuccessMessage(before, after, savedAt)
        setMessage({
          kind: m.alert ? 'alert' : 'saved',
          text: m.text,
          ...(m.alert ? {} : { confirmation: { before, after, now: savedAt } }),
        })
      } else {
        setMessage({ kind: 'saved', text: 'Saved.' })
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 400 && err.reason === 'unknown_time_zone' && sentZone) {
        setRefusedZone(sentZone)
        setTicked(false)
        const still = before ? scheduleZoneLabel(before) : 'the saved time zone'
        setMessage({ kind: 'zone', text: `Not saved. YuHaul doesn't recognise this browser's time zone (${sentZone}), so nothing was changed. Times are still in ${still}.` })
        focus = 'message'
      } else if (err instanceof ApiError && err.status === 400) {
        setMessage({
          kind: 'invalid',
          text: "Not saved. YuHaul doesn't understand this schedule. Use five fields, such as 0 6 * * * for 06:00 every day, or @every 6h. Nothing was changed.",
        })
      } else {
        setMessage({
          kind: 'unknown',
          text: 'Could not confirm the save. The schedule and its time zone may or may not have changed. Press Save schedule to try again, or reload Settings to check.',
        })
      }
    } finally {
      savingRef.current = false
      setSaving(false)
      focusAfterSave.current = focus
    }
  }

  const described = ['schedule-hint', warning && status?.state !== 'zone_unavailable' ? 'schedule-warning' : '', invalid && message?.kind === 'invalid' ? 'schedule-message' : '']
    .filter(Boolean)
    .join(' ')
  const errorMessage = message && message.kind !== 'saved' ? message : null

  return (
    <section className="card" style={{ marginBottom: 16 }} id="schedule" aria-labelledby="schedule-title">
      <h2 className="section-title" id="schedule-title" ref={headingRef} tabIndex={-1}>Schedule</h2>
      {warning && (
        <div className="schedule-warning" id="schedule-warning" ref={warningRef} tabIndex={-1}>
          <strong>▲ {warning.lead}</strong> {warning.rest}
        </div>
      )}
      <form
        aria-busy={saving}
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <label className="form-label" htmlFor="schedule-expression">Cron expression</label>
        <input
          id="schedule-expression"
          ref={inputRef}
          className="form-input"
          autoComplete="off"
          spellCheck={false}
          value={value}
          readOnly={saving}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={described}
          onChange={(e) => {
            setDraft(e.target.value)
            if (message?.kind === 'invalid') setMessage(null)
          }}
        />
        <p id="schedule-hint" style={MUTED}>
          Five fields: minute, hour, day of month, month, day of week. For example, 0 6 * * * is 06:00 every day and 0 */6 * * * is every 6 hours from midnight. @every 6h repeats every 6 hours. Leave the field empty to turn scheduling off.
        </p>
        <p style={LINE}>{zoneText}</p>
        {next && <p style={LINE}><Rich parts={next} /></p>}
        {boxOffered && (
          <label className="schedule-zone-choice">
            <input type="checkbox" checked={ticked} disabled={saving} onChange={(e) => setTicked(e.target.checked)} />
            Use this browser's time zone ({control.kind === 'checkbox' ? control.zone : ''})
          </label>
        )}
        {control.kind === 'equivalent' && (
          <p style={LINE}>This browser's time zone, {control.zone}, keeps the same time as {control.saved}, so there's nothing to change.</p>
        )}
        {control.kind === 'no-zone' && status?.state !== 'zone_unavailable' && (
          <p style={LINE}>This browser doesn't report its time zone, so it can't set the schedule's time zone. Open Settings in another browser to change it.</p>
        )}
        {control.kind === 'unrecognised' && (
          <p style={LINE}>This browser's time zone ({control.zone}) isn't one YuHaul recognises, so it can't be used for the schedule.</p>
        )}
        <div className="schedule-save-row">
          <button type="submit" className="button button--primary" disabled={saving || !dirty}>
            {saving ? 'Saving…' : 'Save schedule'}
          </button>
          {dirty && !saving && <span>Not saved yet.</span>}
        </div>
        <p
          role="status"
          aria-live={message?.kind === 'saved' && !announceSavedMessage ? 'off' : undefined}
          style={{ margin: '8px 0 0' }}
          className={message?.kind === 'saved' ? 'form-success' : undefined}
        >
          {message?.kind === 'saved'
            ? message.confirmation
              ? saveSuccessMessage(message.confirmation.before, message.confirmation.after, message.confirmation.now).text
              : message.text
            : ''}
        </p>
        {errorMessage && (
          <p role="alert" id="schedule-message" ref={messageRef} tabIndex={-1} className="form-error">
            {errorMessage.text}
          </p>
        )}
      </form>
      <p style={MUTED}>
        Saving never starts a haul. When you change the schedule or its time zone, scheduled times that have already passed are skipped, and the first haul is the next scheduled time after you save.
      </p>
    </section>
  )
}
