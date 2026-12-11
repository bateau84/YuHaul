// Insights · Quota (Depot Board design §9.7): where a quota day's units went
// and whether the next haul fits, read from GET /api/analytics/quota
// (ADR-047, ARS-026). Read-only. The page reads when it opens, on Refresh,
// about a minute after the reset and when a haul ends; it never polls.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import * as api from '../api/client'
import type { QuotaDay, QuotaForecast, QuotaInsights, QuotaSpender } from '../api/analytics'
import { FetchErrorRegion } from '../components/FetchErrorRegion'
import { InsightsTabs } from '../components/InsightsTabs'
import { Button, Panel, YuStage } from '../components/ui'
import { YuLoading } from '../components/ui/YuLoading'
import { useDepot } from '../yu/depot'
import { useNow } from '../yu/prefs'
import {
  activityDescriptions, activityName, callName, chosenDay, clock, dayBarShare, dayButtonName, dayInterval, dayName,
  dayWord, didntSucceedText, failedLead, failedTotals, failureNames, failureOrder, fitText, hourSummary, hourUnits,
  isKnownCall, mixText, dayButtonParts, countText, callsCovered, notRecordedTotals, niceCeil, notRecordedUnits, num, pastDayText, quotaBubble, resetScheduleLine, shareText,
  spanText, spenderName, typical, unitsPerCall, untilText, usedUp, whereLead,
} from '../lib/quota'
import './quota.css'

const ACTIVITY_ORDER = ['discovery', 'delivery', 'playlist_list', 'keeper', 'other']

function useMedia(query: string): boolean {
  const get = () => typeof window.matchMedia === 'function' && window.matchMedia(query).matches
  const [match, setMatch] = useState(get)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(query)
    const on = () => setMatch(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return match
}

type Chosen = { date: string; state: 'loading' | 'loaded' | 'error'; data?: QuotaInsights }

export function QuotaView() {
  const [params, setParams] = useSearchParams()
  const phone = useMedia('(max-width: 1023px)')
  const narrow = useMedia('(max-width: 479px)')
  const now = useNow()
  const depot = useDepot()
  const [today, setToday] = useState<QuotaInsights | null>(null)
  const [state, setState] = useState<'loading' | 'loaded' | 'error'>('loading')
  const [retrying, setRetrying] = useState(false)
  const [chosen, setChosen] = useState<Chosen | null>(null)
  const [asOf, setAsOf] = useState<Date | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [announce, setAnnounce] = useState('')
  const dayRequest = useRef(0)
  const chosenRef = useRef<Chosen | null>(null)
  useEffect(() => { chosenRef.current = chosen }, [chosen])

  const loadDay = useCallback((date: string, announceIt: boolean) => {
    const id = ++dayRequest.current
    setChosen((c) => ({ date, state: 'loading', data: c?.date === date ? c.data : undefined }))
    return api.getQuota(date).then(
      (q) => {
        if (id !== dayRequest.current) return
        setChosen({ date, state: 'loaded', data: q })
        if (announceIt) setAnnounce(`Showing ${dayName(date)}: ${num(q.day.units)} units used.`)
      },
      () => { if (id === dayRequest.current) setChosen({ date, state: 'error' }) },
    )
  }, [])

  // Today is always read: Yu's bubble and the picker describe the current day.
  const loadToday = useCallback(() => {
    return api.getQuota().then(
      (q) => {
        setToday(q)
        setState('loaded')
        setAsOf(new Date())
        return q
      },
      () => { setState('error'); return null },
    )
  }, [])

  // The URL is read once on open; choosing a day afterwards owns it.
  const initialDay = useRef(params.get('day'))
  useEffect(() => {
    void loadToday().then((q) => {
      if (!q) return
      const date = chosenDay(initialDay.current, q.days, q.day.date)
      if (date !== q.day.date) void loadDay(date, false)
    })
  }, [loadToday, loadDay])

  const refresh = useCallback(() => {
    setRefreshing(true)
    const c = chosenRef.current
    return Promise.all([loadToday(), c ? loadDay(c.date, false) : Promise.resolve()]).finally(() => setRefreshing(false))
  }, [loadToday, loadDay])

  // About a minute after the reset, read again (§9.7 "Quota day boundary").
  const endsAt = today?.day.ends_at
  useEffect(() => {
    if (!endsAt) return
    const wait = new Date(endsAt).getTime() + 60_000 - Date.now()
    if (wait > 2 ** 31 - 1) return
    const timer = window.setTimeout(() => {
      void loadToday().then((q) => {
        if (q && !chosenRef.current) setAnnounce(`A new quota day started at ${clock(endsAt)}.`)
      })
      if (chosenRef.current) void loadDay(chosenRef.current.date, false)
    }, Math.max(0, wait))
    return () => window.clearTimeout(timer)
  }, [endsAt, loadToday, loadDay])

  // A haul ending while the page is open: the layout's depot read (already
  // refreshed on its own schedule) shows the latest haul leave "running".
  const lastRun = depot?.last_run
  const haulKey = lastRun ? `${lastRun.id}:${lastRun.status}` : ''
  const prevHaul = useRef<string | null>(null)
  useEffect(() => {
    // No depot read yet: nothing to compare. The first read is the baseline,
    // not a haul that ended.
    if (!depot) return
    const prev = prevHaul.current
    prevHaul.current = haulKey
    if (prev === null || prev === haulKey || !lastRun || lastRun.status === 'running') return
    if (prev.endsWith(':running') || !prev.startsWith(`${lastRun.id}:`)) void refresh()
  }, [depot, haulKey, lastRun, refresh])

  const choose = (date: string) => {
    if (!today) return
    const next = new URLSearchParams(params)
    if (date === today.day.date) {
      next.delete('day')
      dayRequest.current++
      setChosen(null)
      setAnnounce(`Showing ${dayName(date)}: ${num(today.day.units)} units used.`)
    } else {
      next.set('day', date)
      void loadDay(date, true)
    }
    setParams(next, { replace: true })
  }

  if (state === 'loading') return <YuLoading>Loading quota…</YuLoading>

  if (state === 'error' || !today) {
    return (
      <>
        <PageHeader />
        <YuStage prop="binoculars" offline />
        <InsightsTabs />
        <FetchErrorRegion
          message="Failed to load quota. Check your connection and try again."
          onRetry={() => { setRetrying(true); void loadToday().finally(() => setRetrying(false)) }}
          retrying={retrying}
        />
      </>
    )
  }

  const limit = today.day.limit
  const left = today.forecast?.remaining ?? Math.max(0, limit - today.day.units)
  const bubble = quotaBubble(today.forecast, left, limit, now, {}, today.day.units)
  const shown: QuotaDay | null = chosen ? (chosen.state === 'loaded' ? chosen.data!.day : null) : today.day
  const shownDate = chosen?.date ?? today.day.date
  const past = shown !== null && !shown.is_today

  const picker = (
    <DayPicker
      today={today}
      selected={shownDate}
      onChoose={choose}
      asOf={asOf}
      shownDay={shown ?? today.day}
      now={now}
      onRefresh={() => void refresh()}
      refreshing={refreshing}
    />
  )

  let below: ReactNode
  if (chosen && chosen.state === 'loading') {
    below = <p className="page-muted quota-loading">Loading {dayName(chosen.date)}…</p>
  } else if (chosen && chosen.state === 'error') {
    below = (
      <DayError
        name={dayName(chosen.date)}
        onRetry={() => void loadDay(chosen.date, true)}
      />
    )
  } else if (shown && past && shown.units === 0) {
    below = <p className="page-plain">Nothing used quota on {dayName(shown.date)}.</p>
  } else if (shown) {
    below = null
  }

  const tiles = shown && !(past && shown.units === 0) && !chosen?.state.match(/loading|error/) ? (
    <TodayQuota day={shown} forecast={today.forecast} now={now} />
  ) : null
  const fit = shown && !chosen?.state.match(/loading|error/) && !(past && shown.units === 0) ? (
    past ? <PastDay day={shown} limit={limit} /> : today.forecast ? <FitPanel forecast={today.forecast} limit={limit} now={now} /> : null
  ) : null
  const detail = shown && below === null ? (
    <>
      <HourChart day={shown} forecast={past ? null : today.forecast} now={now} phone={phone} narrow={narrow} />
      <WhoSpent day={shown} forecast={past ? null : today.forecast} phone={phone} />
      <WhereItWent day={shown} phone={phone} />
      {shown.units > 0 && <Failed day={shown} phone={phone} />}
      <p className="page-muted quota-closing">
        These are YuHaul's own counts of what it asked YouTube for. The quota page in Google Cloud Console may differ slightly.
      </p>
    </>
  ) : null

  return (
    <>
      <PageHeader />
      <YuStage prop="binoculars" bubbles={bubble ? [{ text: bubble }] : []} />
      <InsightsTabs />
      <p className="sr-only" role="status">{announce}</p>
      {phone ? (
        <>
          {tiles}
          {fit}
          {picker}
          {below}
          {detail}
        </>
      ) : (
        <>
          {picker}
          {below}
          {(tiles || fit) && <div className="quota-two">{tiles}{fit}</div>}
          {detail}
        </>
      )}
    </>
  )
}

function PageHeader() {
  return (
    <div className="page-header">
      <h1 className="page-title" tabIndex={-1}>Insights · Quota</h1>
    </div>
  )
}

function DayError({ name, onRetry }: { name: string; onRetry: () => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => { ref.current?.focus() }, [])
  return (
    <div className="quota-day-error" role="alert">
      <p>Failed to load {name}. Check your connection and try again.</p>
      <Button ref={ref} onClick={onRetry}>Retry</Button>
    </div>
  )
}

// ---- Quota day picker ------------------------------------------------------

function DayPicker({ today, selected, onChoose, asOf, shownDay, now, onRefresh, refreshing }: {
  today: QuotaInsights
  selected: string
  onChoose: (date: string) => void
  asOf: Date | null
  shownDay: QuotaDay
  now: Date
  onRefresh: () => void
  refreshing: boolean
}) {
  const limit = today.day.limit
  const days = today.days
  const yesterday = days.length >= 2 ? days[days.length - 2].date : ''
  return (
    <Panel title="Quota day" className="quota-days">
      <p className="page-muted quota-days__hint">Last 14 days · bar height = share of today's daily limit</p>
      <div className="quota-days__row" role="group" aria-label="Quota day">
        {days.map((d) => {
          const up = usedUp(d, limit)
          const { weekday: wd, day: dn } = dayButtonParts(d.date)
          return (
            <button
              key={d.date}
              type="button"
              className={`quota-day${d.date === selected ? ' quota-day--selected' : ''}`}
              aria-pressed={d.date === selected}
              aria-label={dayButtonName(d, today.day.date, yesterday, limit)}
              onClick={() => onChoose(d.date)}
            >
              <span className="quota-day__bar" aria-hidden="true">
                <span className={up ? 'quota-day__fill quota-day__fill--up' : 'quota-day__fill'} style={{ height: `${dayBarShare(d.units, limit) * 100}%` }} />
              </span>
              <span className="quota-day__label" aria-hidden="true">{wd}<br />{dn}</span>
              {up && <span className="quota-day__up" aria-hidden="true">used up</span>}
            </button>
          )
        })}
      </div>
      <div className="quota-days__under">
        <p className="quota-days__name"><strong>{shownDay.is_today ? `Today, ${dayName(shownDay.date)}` : dayName(shownDay.date)}</strong>: {dayInterval(shownDay, now)}</p>
        <p className="page-muted">{resetScheduleLine(shownDay)}{asOf ? ` As of ${clock(asOf.toISOString())}.` : ''}</p>
        <Button small onClick={onRefresh} disabled={refreshing} aria-busy={refreshing || undefined}>Refresh</Button>
      </div>
    </Panel>
  )
}

// ---- Today's quota ---------------------------------------------------------

function ActivityBar({ activities, total, left, className }: { activities: Array<{ activity: string; units: number }>; total: number; left: number; className?: string }) {
  if (total <= 0) return null
  return (
    <div className={`quota-bar ${className ?? ''}`} aria-hidden="true">
      {activities.filter((a) => a.units > 0).map((a) => (
        <span key={a.activity} className={`quota-seg quota-seg--${a.activity}`} style={{ width: `${(a.units / total) * 100}%` }} />
      ))}
      {left > 0 && <span className="quota-seg quota-seg--left" style={{ width: `${(left / total) * 100}%` }} />}
    </div>
  )
}

function Tile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="quota-tile">
      <dt className="quota-tile__label">{label}</dt>
      <dd className="quota-tile__value">{value}</dd>
      {sub && <dd className="quota-tile__sub">{sub}</dd>}
    </div>
  )
}

function TodayQuota({ day, forecast, now }: { day: QuotaDay; forecast: QuotaForecast | null; now: Date }) {
  const limit = day.limit
  const acts = day.activities.filter((a) => a.units > 0)
  const legend = acts.map((a) => `${activityName(a.activity)} ${num(a.units)}`)
  if (day.is_today) {
    const left = forecast?.remaining ?? Math.max(0, limit - day.units)
    const pct = (n: number) => (limit > 0 ? `${Math.round((n / limit) * 100)} %` : '')
    const reset = forecast?.reset_at
    return (
      <Panel title="Today's quota" className="quota-today">
        <dl className="quota-tiles">
          <Tile label="Daily limit" value={limit > 0 ? num(limit) : 'No limit'} />
          <Tile label="Used" value={num(day.units)} sub={limit > 0 ? `${pct(day.units)} of the limit` : undefined} />
          <Tile label="Left" value={limit > 0 ? num(left) : '—'} sub={limit > 0 ? pct(left) : 'no limit set'} />
          <Tile label="Resets" value={reset ? clock(reset) : 'Unknown'} sub={reset ? `${dayWord(reset, now)} · ${untilText(reset, now)}` : undefined} />
        </dl>
        <ActivityBar activities={acts} total={limit > 0 ? Math.max(limit, day.units) : day.units} left={limit > 0 ? left : 0} />
        <p className="quota-legend">{(limit > 0 ? [...legend, `Left ${num(left)}`] : legend).join(' · ')}</p>
      </Panel>
    )
  }
  return (
    <Panel title={`Quota on ${dayName(day.date)}`} className="quota-today">
      <dl className="quota-tiles quota-tiles--past">
        <Tile label="Used" value={num(day.units)} />
        <Tile label="Today's limit" value={limit > 0 ? num(limit) : 'No limit'} />
      </dl>
      <p className="page-muted">The limit on that day isn't recorded.</p>
      <ActivityBar activities={acts} total={Math.max(day.units, limit)} left={0} />
      {legend.length > 0 && <p className="quota-legend">{legend.join(' · ')}</p>}
    </Panel>
  )
}

// ---- Will the next haul fit? -------------------------------------------------

function FitPanel({ forecast, limit, now }: { forecast: QuotaForecast; limit: number; now: Date }) {
  const t = fitText(forecast, limit, now)
  return (
    <Panel title="Will the next haul fit?" className="quota-fit">
      {t.first && (
        <p className={`quota-fit__first quota-fit__first--${t.tone}`}>
          <strong>{t.symbol ? `${t.symbol} ` : ''}{t.first}</strong>
        </p>
      )}
      {t.lines.map((l) => <p key={l}>{l}</p>)}
      {t.settingsLink && <p><Link to="/settings#quota-limit">Set a limit in Settings ›</Link></p>}
      <p className="page-muted">
        Loading playlists and keeper checks use the same quota. Only the next haul is checked. <Link to="/runs">Hauls ›</Link>
      </p>
    </Panel>
  )
}

function PastDay({ day, limit }: { day: QuotaDay; limit: number }) {
  const [first, ...rest] = pastDayText(day, limit)
  return (
    <div className="ui-panel quota-fit">
      <p className="quota-fit__first"><strong>{first}</strong></p>
      {rest.map((l) => <p key={l}>{l}</p>)}
    </div>
  )
}

// ---- Hour by hour ------------------------------------------------------------

function HourChart({ day, forecast, now, phone, narrow }: { day: QuotaDay; forecast: QuotaForecast | null; now: Date; phone: boolean; narrow: boolean }) {
  const title = day.is_today ? 'Today, hour by hour' : `${dayName(day.date)}, hour by hour`
  if (day.units === 0 || day.hours.every((h) => hourUnits(h) === 0)) {
    return (
      <Panel title={title} className="quota-hours">
        <p className="page-plain">{day.is_today ? 'Nothing has used quota today yet.' : `Nothing used quota on ${dayName(day.date)}.`}</p>
      </Panel>
    )
  }
  const start = new Date(day.starts_at).getTime()
  const end = new Date(day.ends_at).getTime()
  const span = end - start
  const top = niceCeil(Math.max(...day.hours.map(hourUnits)))
  const at = (ms: number) => `${((ms - start) / span) * 100}%`
  const nowMs = now.getTime()
  const showNow = day.is_today && nowMs >= start && nowMs < end
  const est = forecast?.estimate
  const next = forecast?.next_haul_at ? new Date(forecast.next_haul_at).getTime() : null
  const showNext = day.is_today && est && next !== null && next >= start && next < end
  const every = phone ? 6 : 3
  return (
    <Panel title={title} className="quota-hours">
      <p className="sr-only">{hourSummary(day)}</p>
      <div className="quota-chart" aria-hidden="true">
        <div className="quota-chart__y">
          <span style={{ bottom: '100%' }}>{num(top)}</span>
          <span style={{ bottom: '50%' }}>{num(top / 2)}</span>
        </div>
        <div className="quota-chart__plot">
          {day.hours.map((h) => {
            const s = new Date(h.starts_at).getTime()
            const future = day.is_today && s > nowMs
            return (
              <div key={h.starts_at} className={`quota-chart__bar${future ? ' quota-chart__bar--future' : ''}`}>
                {ACTIVITY_ORDER.map((name) => {
                  const a = h.activities.find((x) => x.activity === name)
                  return a && a.units > 0 ? <span key={name} className={`quota-seg quota-seg--${name}`} style={{ height: `${(a.units / top) * 100}%` }} /> : null
                })}
              </div>
            )
          })}
          {showNow && <div className="quota-chart__now" style={{ left: at(nowMs) }}><span>now</span></div>}
          {showNext && next !== null && (
            <div className="quota-chart__next" style={{ left: at(next) }}>
              <span>{narrow ? `next ~${num(typical(est.median))}` : `next haul ${clock(forecast!.next_haul_at!)} · ~${num(typical(est.median))}`}</span>
            </div>
          )}
        </div>
        <div className="quota-chart__x">
          {day.hours.map((h, k) => (k % every === 0 ? <span key={h.starts_at} style={{ left: `${(k / day.hours.length) * 100}%` }}>{clock(h.starts_at)}</span> : null))}
        </div>
      </div>
    </Panel>
  )
}

// ---- Who spent it ------------------------------------------------------------

function What({ s }: { s: QuotaSpender }) {
  return s.kind === 'haul' ? <Link to={`/runs/${s.run_id}`}>{spenderName(s)}</Link> : <>{spenderName(s)}</>
}

function WhoSpent({ day, forecast, phone }: { day: QuotaDay; forecast: QuotaForecast | null; phone: boolean }) {
  const when = day.is_today ? 'today' : `on ${dayName(day.date)}`
  const est = forecast?.estimate
  const nextRow = day.is_today && est && forecast?.next_haul_at && forecast.schedule_state === 'on' && !forecast.next_haul_after_reset
  if (day.spenders.length === 0 && !nextRow) return null
  const totalFailed = didntSucceedText({ failed: failedTotals(day), not_recorded: notRecordedTotals(day) })
  if (phone) {
    return (
      <Panel title="Who spent it" headingLevel={3} className="quota-who">
        <div role="table" aria-label={`What spent quota ${when}, in time order`} className="quota-cards">
          <div role="rowgroup">
            {day.spenders.map((s, i) => (
              <div role="row" className="quota-card" key={`${s.kind}-${s.run_id ?? i}-${s.first_at ?? 'x'}`}>
                <div role="cell" className="quota-card__head"><span className="quota-time">{spanText(s.first_at, s.last_at)}</span> <What s={s} /></div>
                <div role="cell">{countText(s.units, 'unit')} · {countText(s.calls, 'call')}</div>
                <div role="cell">{mixText(s.activities)}</div>
                <div role="cell">Didn't succeed: {didntSucceedText(s)}</div>
                <ActivityBar className="quota-bar--card" activities={s.activities} total={s.units} left={0} />
              </div>
            ))}
            {nextRow && (
              <div role="row" className="quota-card quota-estimate">
                <div role="cell"><span className="quota-time">{clock(forecast!.next_haul_at!)}</span> Next haul (scheduled) · about {num(typical(est!.median))} · estimate</div>
              </div>
            )}
            {day.spenders.length > 0 && (
              <div role="row" className="quota-card quota-card--total">
                <div role="cell">{day.is_today ? 'Total so far' : 'Total'}: {countText(day.units, 'unit')} · {countText(day.calls, 'call')} · Didn't succeed: {totalFailed}</div>
              </div>
            )}
          </div>
        </div>
      </Panel>
    )
  }
  return (
    <Panel title="Who spent it" headingLevel={3} className="quota-who">
      <table className="table quota-table" role="table">
        <caption className="sr-only">What spent quota {when}, in time order</caption>
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col">When</th>
            <th role="columnheader" scope="col">What</th>
            <th role="columnheader" scope="col">Mix</th>
            <th role="columnheader" scope="col" className="num">Units</th>
            <th role="columnheader" scope="col" className="num">Calls</th>
            <th role="columnheader" scope="col">Didn't succeed</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {day.spenders.map((s, i) => (
            <tr role="row" key={`${s.kind}-${s.run_id ?? i}-${s.first_at ?? 'x'}`}>
              <td role="cell" data-label="When" className="quota-time">{spanText(s.first_at, s.last_at)}</td>
              <td role="cell" data-label="What">
                <What s={s} />
              </td>
              <td role="cell" data-label="Mix">{mixText(s.activities)}</td>
              <td role="cell" data-label="Units" className="num">
                {num(s.units)}
                <ActivityBar className="quota-bar--mix" activities={s.activities} total={s.units} left={0} />
              </td>
              <td role="cell" data-label="Calls" className="num">{num(s.calls)}</td>
              <td role="cell" data-label="Didn't succeed">{didntSucceedText(s)}</td>
            </tr>
          ))}
          {nextRow && (
            <tr role="row" className="quota-estimate">
              <td role="cell" data-label="When" className="quota-time">{clock(forecast!.next_haul_at!)}</td>
              <td role="cell" data-label="What" colSpan={5}>Next haul (scheduled) · about {num(typical(est!.median))} · estimate</td>
            </tr>
          )}
        </tbody>
        {day.spenders.length > 0 && (
          <tfoot role="rowgroup">
            <tr role="row">
              <td role="cell" colSpan={3} data-label="">{day.is_today ? 'Total so far' : 'Total'}</td>
              <td role="cell" className="num" data-label="Units">{num(day.units)}</td>
              <td role="cell" className="num" data-label="Calls">{num(day.calls)}</td>
              <td role="cell" data-label="Didn't succeed">{totalFailed}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </Panel>
  )
}

// ---- Where it went -------------------------------------------------------------

function WhereItWent({ day, phone }: { day: QuotaDay; phone: boolean }) {
  const when = day.is_today ? 'today' : `on ${dayName(day.date)}`
  if (day.units === 0) {
    return (
      <Panel title="Where it went" className="quota-where">
        <p className="page-plain">{whereLead(day)}</p>
      </Panel>
    )
  }
  const groups = ACTIVITY_ORDER.map((a) => ({
    activity: a,
    total: day.activities.find((x) => x.activity === a),
    ops: day.operations.filter((o) => o.activity === a),
  })).filter((g) => g.total && g.total.units > 0)
  if (phone) {
    return (
      <Panel title="Where it went" className="quota-where">
        <p className="quota-lead">{whereLead(day)}</p>
        <div role="table" aria-label={`Quota used ${when} by activity and call`} className="quota-cards">
          {groups.map((g) => (
            <div role="rowgroup" className="quota-card" key={g.activity}>
              <div role="row" className="quota-card__head">
                <span role="rowheader"><i className={`quota-key quota-seg--${g.activity}`} aria-hidden="true" />{activityName(g.activity)}</span>
                <span role="cell" className="quota-card__figure">{num(g.total!.units)} · {shareText(g.total!.units, day.units)}</span>
              </div>
              <div role="row"><span role="cell" className="page-muted">{activityDescriptions[g.activity]}</span></div>
              {g.ops.map((o) => (
                <div role="row" className="quota-card__line" key={o.operation_type}>
                  <span role="cell">{callName(o.operation_type)}{!isKnownCall(o.operation_type) && <code className="quota-code"> {o.operation_type}</code>}</span>
                  <span role="cell" className="quota-card__figure">{num(o.calls)} × {num(unitsPerCall(o))} = <strong>{num(o.units)}</strong></span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </Panel>
    )
  }
  return (
    <Panel title="Where it went" className="quota-where">
      <p className="quota-lead">{whereLead(day)}</p>
      <table className="table quota-table" role="table">
        <caption className="sr-only">Quota used {when} by activity and call</caption>
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col">Activity and call</th>
            <th role="columnheader" scope="col" className="num">Units per call</th>
            <th role="columnheader" scope="col" className="num">Calls</th>
            <th role="columnheader" scope="col" className="num">Units</th>
            <th role="columnheader" scope="col" className="num">Share</th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody role="rowgroup" key={g.activity} className="quota-group">
            <tr role="row" className="quota-group__head">
              <th role="rowheader" scope="rowgroup" colSpan={2}>
                <i className={`quota-key quota-seg--${g.activity}`} aria-hidden="true" />
                {activityName(g.activity)} <span className="page-muted">· {activityDescriptions[g.activity]}</span>
              </th>
              <td role="cell" className="num" data-label="Calls">{num(g.total!.calls)}</td>
              <td role="cell" className="num" data-label="Units">{num(g.total!.units)}</td>
              <td role="cell" className="num" data-label="Share">{shareText(g.total!.units, day.units)}</td>
            </tr>
            {g.ops.map((o) => (
              <tr role="row" key={o.operation_type}>
                <td role="cell" className="quota-indent" data-label="Call">
                  {callName(o.operation_type)}
                  {!isKnownCall(o.operation_type) && <code className="quota-code"> {o.operation_type}</code>}
                </td>
                <td role="cell" className="num" data-label="Units per call">{num(unitsPerCall(o))}</td>
                <td role="cell" className="num" data-label="Calls">{num(o.calls)}</td>
                <td role="cell" className="num" data-label="Units">{num(o.units)}</td>
                <td role="cell" className="num" data-label="Share">{shareText(o.units, day.units)}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </Panel>
  )
}

// ---- Calls that didn't succeed -------------------------------------------------

function CallsCovered({ o }: { o: QuotaDay['outcomes'][number] | undefined }) {
  const calls = o ? callsCovered(o) : []
  if (calls.length === 0) return <>none</>
  return (
    <ul className="quota-calls">
      {calls.map((c) => (
        <li key={c.name}>{c.name}: {countText(c.calls, 'call')}, {countText(c.units, 'unit')}</li>
      ))}
    </ul>
  )
}

function Failed({ day, phone }: { day: QuotaDay; phone: boolean }) {
  const when = day.is_today ? 'today' : `on ${dayName(day.date)}`
  const notRecorded = notRecordedUnits(day)
  const rows = failureOrder.map((name) => ({ name, o: day.outcomes.find((x) => x.outcome === name), n: failureNames[name] }))
  return (
    <Panel title="Calls that didn't succeed" className="quota-failed">
      <p className="quota-lead">{failedLead(day)}</p>
      {phone ? (
        <div role="table" aria-label={`Calls that didn't succeed ${when}`} className="quota-cards">
          <div role="rowgroup">
            {rows.map(({ name, o, n }) => (
              <div role="row" className={`quota-card${o ? '' : ' quota-zero'}`} key={name}>
                <div role="cell" className="quota-card__head">{n.symbol} {n.text}</div>
                <div role="cell">{countText(o?.calls ?? 0, 'call')} · {countText(o?.units ?? 0, 'unit')}</div>
                <div role="cell"><CallsCovered o={o} /></div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <table className="table quota-table" role="table">
          <caption className="sr-only">Calls that didn't succeed {when}</caption>
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">Result</th>
              <th role="columnheader" scope="col">Calls it covers</th>
              <th role="columnheader" scope="col" className="num">Calls</th>
              <th role="columnheader" scope="col" className="num">Units</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map(({ name, o, n }) => (
              <tr role="row" key={name} className={o ? undefined : 'quota-zero'}>
                <td role="cell" data-label="Result">{n.symbol} {n.text}</td>
                <td role="cell" data-label="Calls it covers"><CallsCovered o={o} /></td>
                <td role="cell" className="num" data-label="Calls">{num(o?.calls ?? 0)}</td>
                <td role="cell" className="num" data-label="Units">{num(o?.units ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {notRecorded > 0 && (
        <p>{num(notRecorded)} units were counted without a recorded result. They're in the totals, not in this list.</p>
      )}
      <p className="page-muted">
        YuHaul counts a failed call at its normal cost, except a call refused because the quota was used up, which it counts as 1 unit.
      </p>
    </Panel>
  )
}
