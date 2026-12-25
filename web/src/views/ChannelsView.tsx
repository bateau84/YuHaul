import { SourceLabel, WatchOnYouTube } from '../components/SourceAttribution'
import { sourceSentence } from '../lib/source-sentence'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { Sparkles, Repeat } from 'lucide-react'
import * as api from '../api/client'
import { FetchErrorRegion } from '../components/FetchErrorRegion'
import { useToast } from '../hooks/useToast'
import { shortRouteId } from '../lib/route'
import type { ChannelDetail, ChannelFigures, ChannelsReport, FigureRate, FigureTrend, KeepStatus, TrendWindows, VideoProvenance } from '../types'
import { YuStage } from '../components/ui'
import type { BubbleData } from '../yu/speech'
import { InsightsTabs } from '../components/InsightsTabs'
import { channelLabel, nextChannelSort, parseChannelSort, sortChannels, type ChannelSort, type ChannelSortKey, type TrendMode } from '../lib/channelSort'
import {
  CLOSING_STATEMENT,
  CUT_SHORT_SENTENCE,
  KEEPER_SETTINGS,
  OWN_FIGURES_STATEMENT,
  PERIOD_PRESETS,
  countText,
  dayMonthYear,
  formatCount,
  formatPercent,
  isUnknownText,
  keepLine,
  parsePeriod,
  periodName,
  periodPhrase,
  periodSentence,
  rateCounts,
  rateText,
  trendCounts,
  trendSentence,
  trendText,
  type PeriodChoice,
  type PeriodPreset,
} from '../lib/channelFigures'

// Insights · Channels and the channel detail (design: "Channel Figures —
// Insights · Channels and Channel Detail"; BR-044, BR-045). YuHaul's own
// counts per channel, no flags: the owner judges.

const sortColumns: ReadonlyArray<readonly [ChannelSortKey, string]> = [
  ['channel', 'Channel'],
  ['picked_up', 'Picked up'],
  ['delivered', 'Delivered'],
  ['kept', 'Kept'],
  ['kept_of_picked_up', 'Kept of picked up'],
  ['kept_of_delivered', 'Kept of delivered'],
  ['duplicates', 'Duplicates'],
  ['duplicate_share', 'Duplicate share'],
  ['trend', 'Trend'],
]

const trendHeader = (mode: TrendMode) => (mode === 'keep' ? 'Keep trend' : 'Delivery trend')

function parseTrendMode(params: URLSearchParams): TrendMode {
  return params.get('trend') === 'keep' ? 'keep' : 'delivery'
}

// --- Shared pieces -------------------------------------------------------------

/** Text in which the unknown words ("not measured", "no data") are shown in
 *  the muted ink wherever they appear (design: Unknown values). */
function Muted({ text }: { text: string }) {
  const parts = text.split(/(not measured|no data)/)
  if (parts.length === 1) return <>{text}</>
  return (
    <>
      {parts.map((p, i) =>
        isUnknownText(p) ? (
          <span key={i} className="figure-unknown">{p}</span>
        ) : (
          p
        ),
      )}
    </>
  )
}

/** One value with an optional muted second (and third) line. */
function Stacked({ main, sub, extra }: { main: string; sub?: string | null; extra?: string | null }) {
  return (
    <>
      <span className="figure-main"><Muted text={main} /></span>
      {sub && <span className="figure-sub">{sub}</span>}
      {extra && <span className="figure-sub">{extra}</span>}
    </>
  )
}

function RateCell({ rate, noun }: { rate: FigureRate; noun: string }) {
  return <Stacked main={rateText(rate)} sub={rateCounts(rate, noun)} />
}

function TrendValue({ trend, windows }: { trend: FigureTrend; windows: TrendWindows }) {
  const left = trend.left_out_initial_backlog
  const leftOut = left && left.recent + left.earlier > 0 ? `${formatCount(left.recent + left.earlier)} found by a first check left out` : null
  return (
    <>
      <span aria-hidden="true">
        <Stacked main={trendText(trend)} sub={trendCounts(trend, windows)} extra={leftOut} />
      </span>
      <span className="sr-only">{trendSentence(trend, windows)}{leftOut ? ` ${leftOut}.` : ''}</span>
    </>
  )
}

/** Decorative bars repeating the numbers: picked up full width, delivered and kept as shares of it. */
function FlowBar({ c }: { c: ChannelFigures }) {
  if (c.picked_up === 0) return null
  const width = (part: number) => (part > 0 ? `max(2px, ${(part / c.picked_up) * 100}%)` : '0')
  return (
    <span className="flow-bar" aria-hidden="true">
      <span className="flow-bar__bar flow-bar__bar--picked" />
      <span className="flow-bar__bar flow-bar__bar--delivered" style={{ width: width(c.delivered) }} />
      {c.kept.status === 'measured' && <span className="flow-bar__bar flow-bar__bar--kept" style={{ width: width(c.kept.value) }} />}
    </span>
  )
}

interface PeriodControlProps {
  choice: PeriodChoice
  idPrefix: string
  onPreset: (p: PeriodPreset) => void
  onCustom: (from: string, to: string) => void
}

function PeriodControl({ choice, idPrefix, onPreset, onCustom }: PeriodControlProps) {
  return (
    <>
      <div className="figures-period" role="group" aria-labelledby={`${idPrefix}-period-label`}>
        <span id={`${idPrefix}-period-label`} className="figures-period__label">Picked up in</span>
        {PERIOD_PRESETS.map(([p, label]) => (
          <button
            key={p}
            type="button"
            className={`button ${choice.preset === p ? 'button--primary' : ''}`}
            aria-pressed={choice.preset === p}
            onClick={() => onPreset(p)}
          >
            {label}
          </button>
        ))}
      </div>
      {choice.preset === 'custom' && (
        <div className="figures-custom">
          <div>
            <label className="form-label" htmlFor={`${idPrefix}-from`}>From</label>
            <input id={`${idPrefix}-from`} type="date" className="form-input" value={choice.customFrom} onChange={(e) => onCustom(e.target.value, choice.customTo)} />
          </div>
          <div>
            <label className="form-label" htmlFor={`${idPrefix}-to`}>To</label>
            <input id={`${idPrefix}-to`} type="date" className="form-input" value={choice.customTo} onChange={(e) => onCustom(choice.customFrom, e.target.value)} />
          </div>
          <p className="form-label u-mb-0">Format: YYYY-MM-DD</p>
          {choice.error && <p role="alert" className="u-c-neutral-text">{choice.error}</p>}
        </div>
      )}
    </>
  )
}

function KeepLineView({ keep }: { keep: KeepStatus }) {
  const line = keepLine(keep)
  return (
    <p className="figures-keep">
      {line.text} <Link to={KEEPER_SETTINGS}>{line.link}</Link>
    </p>
  )
}

interface FiguresHeaderProps {
  choice: PeriodChoice
  idPrefix: string
  keep: KeepStatus | null
  onPreset: (p: PeriodPreset) => void
  onCustom: (from: string, to: string) => void
  children?: ReactNode
}

/** "About these figures": period, keep and trend lines. The own-figures
 *  statement is not here: it sits directly under the h1 (OwnFiguresStatement). */
function FiguresHeader({ choice, idPrefix, keep, onPreset, onCustom, children }: FiguresHeaderProps) {
  return (
    <section className="card u-mb-16 figures-header" aria-label="About these figures">
      <PeriodControl choice={choice} idPrefix={idPrefix} onPreset={onPreset} onCustom={onCustom} />
      <p className="figures-line">{periodSentence(choice.range)}</p>
      <p className="figures-line">{CUT_SHORT_SENTENCE}</p>
      {keep && <KeepLineView keep={keep} />}
      {children}
    </section>
  )
}

/** BR-045 AC11 (General's placement): directly under the page h1, before the
 *  Yu stage, so it precedes every figure, Yu's bubble included. */
function OwnFiguresStatement() {
  return <p className="figures-statement figures-statement--lead">{OWN_FIGURES_STATEMENT}</p>
}

function TrendSwitch({ mode, onChange }: { mode: TrendMode; onChange: (m: TrendMode) => void }) {
  return (
    <div className="figures-trend-switch" role="group" aria-labelledby="trend-switch-label">
      <span id="trend-switch-label" className="figures-period__label">Trend shows</span>
      {(['delivery', 'keep'] as const).map((m) => (
        <button key={m} type="button" className={`button ${mode === m ? 'button--primary' : ''}`} aria-pressed={mode === m} onClick={() => onChange(m)}>
          {m === 'delivery' ? 'Delivery rate' : 'Keep rate'}
        </button>
      ))}
    </div>
  )
}

function trendLineText(mode: TrendMode, w: TrendWindows): string {
  if (mode === 'keep') {
    return `Trend: kept in the last ${w.recent.days} days next to the ${w.earlier.days} days before, out of videos picked up in each period. A video counts as kept on the day YuHaul first saw it in a keeper playlist, so this can be above 100%. Videos found by a keeper playlist's first check are left out.`
  }
  return `Trend: delivery rate in the last ${w.recent.days} days next to the ${w.earlier.days} days before.`
}

/** URL state shared by the list and the detail: period, trend switch and sort. */
function useFiguresParams() {
  const [searchParams, setSearchParams] = useSearchParams()
  const choice = parsePeriod(searchParams, new Date())
  const trend = parseTrendMode(searchParams)
  const update = (apply: (p: URLSearchParams) => void) =>
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev)
        apply(params)
        return params
      },
      { replace: true },
    )
  const setPreset = (p: PeriodPreset) =>
    update((params) => {
      params.set('period', p)
      if (p !== 'custom') {
        params.delete('from')
        params.delete('to')
      }
    })
  const setCustom = (from: string, to: string) =>
    update((params) => {
      params.set('period', 'custom')
      params.set('from', from)
      params.set('to', to)
    })
  const setTrend = (m: TrendMode) => update((params) => params.set('trend', m))
  return { searchParams, choice, trend, update, setPreset, setCustom, setTrend }
}

const rangeKey = (choice: PeriodChoice) => (choice.range ? `${choice.range.from}..${choice.range.to}` : choice.incomplete ? 'incomplete' : 'all')

// --- Channel detail --------------------------------------------------------------

function ProvenanceBadge({ type, label }: { type: 'discovery' | 'relevance'; label: string }) {
  const Icon = type === 'discovery' ? Sparkles : Repeat
  return (
    <span className={`badge ${type === 'discovery' ? 'badge--accepted' : 'badge--deferred'}`}>
      <Icon size={14} aria-hidden="true" />
      {label}
    </span>
  )
}

function outcomeLabel(outcome: string | null | undefined): string | null {
  switch (outcome) {
    case 'accepted':
      return 'Delivered'
    case 'rejected':
      return 'Turned away'
    case 'excluded':
      return 'No entry'
    case 'deferred':
      return 'Holding bay'
    case 'failed':
      return 'Returned'
    case 'not_yet_evaluated':
      return 'Not evaluated'
    case null:
      return 'Not decided yet'
    default:
      return null
  }
}

function VideoProvenanceRow({ video, provenance }: { video: { video_id: string; title?: string; final_outcome?: string | null }; provenance?: VideoProvenance }) {
  const label = outcomeLabel(video.final_outcome)
  return (
    <li className="u-flex u-center u-between u-gap-12 u-rule">
      <span>
        <span>{video.title ?? video.video_id}</span>
        {' · '}<WatchOnYouTube videoId={video.video_id} title={video.title ?? null} />
      </span>
      <div className="u-flex u-gap-8 u-wrap">
        {label && <span className={`badge badge--${video.final_outcome === 'accepted' ? 'accepted' : video.final_outcome === 'failed' ? 'failed' : video.final_outcome === null ? 'not-evaluated' : 'deferred'}`}>{label}</span>}
        {provenance?.duplicate_credit === 'discovery' && <ProvenanceBadge type="discovery" label="First discovered" />}
        {provenance?.duplicate_credit === 'relevance' && <ProvenanceBadge type="relevance" label="Also published elsewhere" />}
      </div>
    </li>
  )
}

function percentage(part: number, whole: number): string {
  return whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '0.0%'
}

function FunnelBars({ c }: { c: ChannelFigures }) {
  const share = (n: number) => (c.picked_up > 0 ? formatPercent(n / c.picked_up) : null)
  const width = (n: number) => (c.picked_up > 0 && n > 0 ? `max(2px, ${(n / c.picked_up) * 100}%)` : '0')
  const deliveredShare = share(c.delivered)
  const rows: Array<[string, string, string | null]> = [
    ['picked', `Picked up ${formatCount(c.picked_up)}`, c.picked_up > 0 ? '100%' : null],
    ['delivered', `Delivered ${formatCount(c.delivered)}${deliveredShare ? ` · ${deliveredShare} of picked up` : ''}`, width(c.delivered)],
    [
      'kept',
      c.kept.status === 'measured' ? `Kept ${formatCount(c.kept.value)}${share(c.kept.value) ? ` · ${share(c.kept.value)} of picked up` : ''}` : 'Kept not measured',
      c.kept.status === 'measured' ? width(c.kept.value) : null,
    ],
  ]
  return (
    <ul className="funnel">
      {rows.map(([kind, text, w]) => (
        <li key={kind} className="funnel__row">
          <span><Muted text={text} /></span>
          <span className="funnel__track" aria-hidden="true">
            {w && <span className={`funnel__bar funnel__bar--${kind}`} style={{ width: w }} />}
          </span>
        </li>
      ))}
    </ul>
  )
}

function trendSummary(t: FigureTrend, w: TrendWindows): string {
  if (t.recent.status === 'no_data' || t.earlier.status === 'no_data') {
    const where = t.recent.status === 'no_data' && t.earlier.status === 'no_data' ? 'in either period' : t.recent.status === 'no_data' ? `in the last ${w.recent.days} days` : `in the ${w.earlier.days} days before`
    return `No data: nothing was picked up ${where}.`
  }
  if (t.recent.status !== 'measured' || t.earlier.status !== 'measured') return 'Not measured: YuHaul has no keep data for these periods yet.'
  if (t.direction === 'up') return `Up from ${formatPercent(t.earlier.value)} to ${formatPercent(t.recent.value)}.`
  if (t.direction === 'down') return `Down from ${formatPercent(t.earlier.value)} to ${formatPercent(t.recent.value)}.`
  return `Unchanged at ${formatPercent(t.recent.value)}.`
}

const shortDate = dayMonthYear

function TrendTable({ c, mode, w }: { c: ChannelFigures; mode: TrendMode; w: TrendWindows }) {
  const t = mode === 'keep' ? c.keep_trend : c.delivery_trend
  const countOf = (r: FigureRate, part: 'n' | 'd') =>
    r.status === 'measured' ? formatCount(part === 'n' ? r.numerator : r.denominator) : r.status === 'no_data' ? (part === 'n' ? formatCount(r.numerator) : '0') : '—'
  const rows: Array<[string, { from: string; to: string }, FigureRate]> = [
    [`${w.earlier.days} days before`, w.earlier, t.earlier],
    [`Last ${w.recent.days} days`, w.recent, t.recent],
  ]
  return (
    <table className="table u-mb-8">
      <caption className="sr-only">{trendHeader(mode)} by period</caption>
      <thead>
        <tr>
          <th scope="col">Period</th>
          <th scope="col">Dates</th>
          <th scope="col">Picked up</th>
          <th scope="col">{mode === 'keep' ? 'Kept in the period' : 'Delivered'}</th>
          <th scope="col">Rate</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, win, r]) => (
          <tr key={label}>
            <th scope="row" data-label="Period">{label}</th>
            <td data-label="Dates">{shortDate.format(new Date(win.from))} – {shortDate.format(new Date(win.to))}</td>
            <td data-label="Picked up">{countOf(r, 'd')}</td>
            <td data-label={mode === 'keep' ? 'Kept in the period' : 'Delivered'}>{countOf(r, 'n')}</td>
            <td data-label="Rate"><Muted text={rateText(r)} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function ChannelDetailView({ channelId, onBack }: { channelId: string; onBack: () => void }) {
  const { choice, trend, setPreset, setCustom, setTrend } = useFiguresParams()
  const [channel, setChannel] = useState<ChannelDetail | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'failed'>('loading')
  const [refresh, setRefresh] = useState(0)
  const key = rangeKey(choice)

  useEffect(() => {
    if (key === 'incomplete') return
    let cancelled = false
    api.getChannel(channelId, choice.range).then(
      (c) => {
        if (cancelled) return
        setChannel(c ?? null)
        setState(c ? 'ready' : 'missing')
      },
      () => {
        if (!cancelled) setState('failed')
      },
    )
    return () => {
      cancelled = true
    }
    // choice.range is derived from key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId, key, refresh])

  const f = channel?.figures
  const name = f ? channelLabel(f) : channelId
  const period = periodName(choice)
  // The design's wording for this page names channel names first.
  const recentTitles = (channel?.recent_videos ?? []).some((v) => v.title)
  const detailSources = f?.channel_name && recentTitles
    ? 'Channel names and titles come from YouTube.'
    : sourceSentence({ channelNames: !!f?.channel_name, titles: recentTitles })
  const bubbles: BubbleData[] = f
    ? [
        {
          text:
            f.kept.status === 'measured'
              ? `${name}, ${period}: ${formatCount(f.picked_up)} picked up, ${formatCount(f.delivered)} delivered, ${formatCount(f.kept.value)} kept.`
              : `${name}, ${period}: ${formatCount(f.picked_up)} picked up, ${formatCount(f.delivered)} delivered. I don't know yet which you kept.`,
        },
      ]
    : []

  // The h1 and Yu stage render from the first frame, so the layout's focus on
  // navigation lands on the h1 and stays there when the channel arrives.
  const top = (
    <>
      <div className="page-header">
        <h1 className="page-title" tabIndex={-1}>Insights · Channel <span>{name}</span></h1>
        {detailSources && <SourceLabel text="names from YouTube" details={`${detailSources} The figures are YuHaul's own.`} resetKey={key} />}
      </div>
      <OwnFiguresStatement />
      <YuStage prop="binoculars" bubbles={bubbles} offline={state === 'failed'} onRetry={() => { setState('loading'); setRefresh((n) => n + 1) }} />
      <button className="button u-mb-16" onClick={onBack}>
        Back to channels
      </button>
    </>
  )
  if (state === 'loading') return <>{top}<p role="status">Loading channel…</p></>
  if (state === 'failed') return <>{top}<p role="alert">Could not load this channel. Check your connection and try again.</p></>
  if (!channel || !f) return <>{top}<p>YuHaul has no statistics for this channel.</p></>

  const dup = channel.duplicate_provenance ?? { discovery_credit: 0, relevance_credit: 0 }
  const totalDuplicates = dup.discovery_credit + dup.relevance_credit
  const w = channel.trend_windows
  const shown = trend === 'keep' ? f.keep_trend : f.delivery_trend
  const rateLine = (r: FigureRate) => (r.status === 'measured' ? `${formatPercent(r.value)} (${formatCount(r.numerator)} of ${formatCount(r.denominator)})` : rateText(r))
  const left = shown.left_out_initial_backlog

  return (
    <>
      {top}
      <FiguresHeader choice={choice} idPrefix="detail" keep={channel.keep} onPreset={setPreset} onCustom={setCustom} />

      <section className="card u-mb-16" aria-labelledby="funnel-title">
        <h2 className="section-title" id="funnel-title">Picked up, delivered, kept</h2>
        <FunnelBars c={f} />
      </section>

      <section className="card u-mb-16" aria-labelledby="rates-title">
        <h2 className="section-title" id="rates-title">Keep rates and duplicates</h2>
        <dl className="figures-dl">
          <dt>Kept of picked up</dt>
          <dd><Muted text={rateLine(f.kept_of_picked_up)} /></dd>
          <dt>Kept of delivered</dt>
          <dd><Muted text={rateLine(f.kept_of_delivered)} /></dd>
          <dt>Duplicates</dt>
          <dd><Muted text={`${formatCount(f.duplicates)} (${f.duplicate_share.status === 'measured' ? `${formatPercent(f.duplicate_share.value)} of picked up` : rateText(f.duplicate_share)})`} /></dd>
        </dl>
      </section>

      <section className="card u-mb-16" aria-labelledby="trend-title">
        <h2 className="section-title" id="trend-title">Trend</h2>
        <TrendSwitch mode={trend} onChange={setTrend} />
        <TrendTable c={f} mode={trend} w={w} />
        <p className="figures-line">{trendSummary(shown, w)}</p>
        {left && left.recent + left.earlier > 0 && (
          <p className="figures-line">{formatCount(left.recent + left.earlier)} videos found by a keeper playlist's first check are left out.</p>
        )}
        <Link to="/settings#channel-trend">Change trend periods in Settings</Link>
      </section>

      {(channel.matched_routes ?? []).length > 0 && (
        <>
          <h2 className="section-title">Matched routes</h2>
          <div className="card u-mb-16">
            <ul className="page-list">
              {channel.matched_routes.map((r) => (
                // Keyed by route UUID: same-named routes stay distinct rows.
                <li key={r.route_id} className="u-py-6">
                  {r.name} <span className="route-short-id">({shortRouteId(r.route_id)})</span>
                  <span className="u-c-ink-faint u-small">
                    {' '}
                    — {r.match_count} match{r.match_count === 1 ? '' : 'es'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      <h2 className="section-title">Discovery &amp; Relevance Credit</h2>
      <div className="card u-mb-16">
        <div className="card-grid u-mb-0">
          <div className="card">
            <div className="metric-value">{dup.discovery_credit}</div>
            <div className="metric-label">Discovery credit ({percentage(dup.discovery_credit, totalDuplicates)})</div>
            <p className="u-c-ink-faint u-small u-mt-4">This channel was the first source to publish the content.</p>
          </div>
          <div className="card">
            <div className="metric-value">{dup.relevance_credit}</div>
            <div className="metric-label">Relevance credit ({percentage(dup.relevance_credit, totalDuplicates)})</div>
            <p className="u-c-ink-faint u-small u-mt-4">This channel confirmed relevance of content already discovered elsewhere.</p>
          </div>
        </div>
      </div>

      {(channel.recent_videos ?? []).length > 0 && (
        <>
          <h2 className="section-title">Recent videos</h2>
          <div className="card u-mb-16">
            <ul className="page-list">
              {(channel.recent_videos ?? []).map((v) => (
                <VideoProvenanceRow key={v.video_id} video={v} provenance={channel.recent_video_provenance?.find((p) => p.video_id === v.video_id)} />
              ))}
            </ul>
          </div>
        </>
      )}

      <p className="figures-statement">{CLOSING_STATEMENT}</p>
    </>
  )
}

// --- Channels table ----------------------------------------------------------

function pageBubbles(report: ChannelsReport | null, choice: PeriodChoice): BubbleData[] {
  if (!report) return []
  if (report.channels.length === 0) return [{ text: 'Nothing picked up yet.' }]
  const rows = report.channels
  const sum = (pick: (c: ChannelFigures) => number) => formatCount(rows.reduce((n, c) => n + pick(c), 0))
  const senders = rows.filter((c) => c.picked_up > 0).length
  const lead = `${periodName(choice)}: I picked up ${sum((c) => c.picked_up)} videos from ${formatCount(senders)} channel${senders === 1 ? '' : 's'}`
  if (report.keep.status === 'measured') {
    return [{ text: `${lead}, delivered ${sum((c) => c.delivered)}, and you kept ${sum((c) => (c.kept.status === 'measured' ? c.kept.value : 0))}.` }]
  }
  const bubble: BubbleData = { text: `${lead} and delivered ${sum((c) => c.delivered)}. I don't know yet which ones you kept.` }
  if (report.keep.reason === 'no_keeper_designated') bubble.actions = [{ label: 'Choose keeper playlists', to: KEEPER_SETTINGS }]
  return [bubble]
}

function ChannelsTable({ report, sort, setSort, trend, search, firstRowRef }: {
  report: ChannelsReport
  sort: ChannelSort
  setSort: (s: ChannelSort) => void
  trend: TrendMode
  search: string
  firstRowRef: React.RefObject<HTMLTableRowElement | null>
}) {
  const w = report.trend_windows
  const rows = sortChannels(report.channels, sort, trend)
  const label = (key: ChannelSortKey, text: string) => (key === 'trend' ? trendHeader(trend) : text)
  return (
    <div className="card">
      <p className="sort-by-label" aria-hidden="true">Sort by</p>
      <table className="table table--sortable table--figures" role="table">
        <caption className="sr-only">Channels, picked up {periodPhrase(report.period.kind === 'range' ? report.period : undefined)}. Column headers are buttons that sort the table.</caption>
        <thead role="rowgroup">
          <tr role="row">
            {sortColumns.map(([key, text]) => {
              const active = sort.key === key
              return (
                <th key={key} scope="col" role="columnheader" aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  <button type="button" className="sort-button" onClick={() => setSort(nextChannelSort(sort, key))}>
                    {label(key, text)}
                    <span className="sort-button__arrow" aria-hidden="true">
                      {active ? (sort.dir === 'asc' ? '▲' : '▼') : ''}
                    </span>
                  </button>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((c, i) => (
            <tr key={c.channel_id} role="row" ref={i === 0 ? firstRowRef : undefined} tabIndex={i === 0 ? -1 : undefined}>
              <td role="cell" data-label="Channel">
                <Link to={{ pathname: `/analytics/channels/${encodeURIComponent(c.channel_id)}`, search }}>{channelLabel(c)}</Link>
                <FlowBar c={c} />
                <span className="figures-card-only figure-funnel-line">
                  <Muted text={`${formatCount(c.picked_up)} picked up → ${formatCount(c.delivered)} delivered → ${c.kept.status === 'measured' ? `${formatCount(c.kept.value)} kept` : 'kept not measured'}`} />
                </span>
              </td>
              <td role="cell" className="num figures-wide-only" data-label="Picked up">{formatCount(c.picked_up)}</td>
              <td role="cell" className="num figures-wide-only" data-label="Delivered">{formatCount(c.delivered)}</td>
              <td role="cell" className="num figures-wide-only" data-label="Kept"><Stacked main={countText(c.kept)} /></td>
              <td role="cell" className="num" data-label="Kept of picked up"><RateCell rate={c.kept_of_picked_up} noun="picked up" /></td>
              <td role="cell" className="num" data-label="Kept of delivered"><RateCell rate={c.kept_of_delivered} noun="delivered" /></td>
              <td role="cell" className="num" data-label="Duplicates">
                <span className="figures-wide-only">{formatCount(c.duplicates)}</span>
                <span className="figures-card-only"><Muted text={`${formatCount(c.duplicates)} · ${rateText(c.duplicate_share)}`} /></span>
              </td>
              <td role="cell" className="num figures-wide-only" data-label="Duplicate share"><RateCell rate={c.duplicate_share} noun="picked up" /></td>
              <td role="cell" data-label={trendHeader(trend)}>
                <TrendValue trend={trend === 'keep' ? c.keep_trend : c.delivery_trend} windows={w} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="figures-statement u-mt-16 u-mb-0">{CLOSING_STATEMENT}</p>
    </div>
  )
}

export function ChannelsView() {
  const { channelId } = useParams<{ channelId?: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const { searchParams, choice, trend, update, setPreset, setCustom, setTrend } = useFiguresParams()
  const [report, setReport] = useState<ChannelsReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [status, setStatus] = useState('')
  const retryButtonRef = useRef<HTMLButtonElement>(null)
  const firstRowRef = useRef<HTMLTableRowElement>(null)
  const recoveredRef = useRef(false)
  const loadedOnceRef = useRef(false)
  const { addToast } = useToast()
  const sort = parseChannelSort(searchParams)
  const setSort = (next: ChannelSort) =>
    update((params) => {
      params.set('sort', next.key)
      params.set('dir', next.dir)
    })
  const key = rangeKey(choice)

  useEffect(() => {
    if (channelId || key === 'incomplete') return
    let cancelled = false
    setLoading(true)
    api.listChannels(choice.range)
      .then((r) => {
        if (cancelled) return
        setReport(r)
        setFetchError(false)
        setLoading(false)
        if (loadedOnceRef.current) setStatus(`Showing ${r.channels.length} channels, picked up ${periodPhrase(choice.range)}.`)
        loadedOnceRef.current = true
      })
      .catch(() => {
        if (cancelled) return
        setFetchError(true)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // choice.range is derived from key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId, key])

  // Focus the Retry button whenever the view settles into the fetch-error
  // state: on first entry and again after a failed retry re-enables it.
  useEffect(() => {
    if (fetchError && !retrying) retryButtonRef.current?.focus()
  }, [fetchError, retrying])

  // After a successful retry, move focus to the first channel row.
  useEffect(() => {
    if (!recoveredRef.current || loading || fetchError) return
    recoveredRef.current = false
    firstRowRef.current?.focus()
  })

  async function handleRetry() {
    setRetrying(true)
    try {
      const r = await api.listChannels(choice.range)
      setReport(r)
      setFetchError(false)
      recoveredRef.current = true
    } catch {
      addToast('Retry failed. Please try again.', 'error')
    } finally {
      setRetrying(false)
    }
  }

  if (channelId) {
    return <ChannelDetailView channelId={channelId} onBack={() => navigate({ pathname: '/analytics/channels', search: location.search })} />
  }

  // A custom range that is not usable yet loads nothing; its controls still show.
  if (!report && loading && key !== 'incomplete') return <div className="empty-state">Loading channels…</div>

  const empty = report !== null && report.channels.length === 0
  const nothingInPeriod = report !== null && !empty && report.channels.every((c) => c.picked_up === 0)

  return (
    <>
      <div className="page-header">
        <h1 className="page-title">Insights · Channels</h1>
        {report && report.channels.some((c) => c.channel_name) && (
          <SourceLabel text="names from YouTube" details="Channel names come from YouTube. The figures are YuHaul's own." resetKey={key} />
        )}
      </div>
      <OwnFiguresStatement />
      <YuStage prop="binoculars" bubbles={pageBubbles(report, choice)} offline={fetchError && !report} onRetry={handleRetry} />
      <InsightsTabs />
      {/* A failed reload keeps the chosen period on screen above the error. */}
      {!empty && !(fetchError && !report) && (
        <FiguresHeader choice={choice} idPrefix="channels" keep={report?.keep ?? null} onPreset={setPreset} onCustom={setCustom}>
          {report && (
            <p className="figures-line">
              {trendLineText(trend, report.trend_windows)} <Link to="/settings#channel-trend">Change in Settings</Link>
            </p>
          )}
          <TrendSwitch mode={trend} onChange={setTrend} />
        </FiguresHeader>
      )}
      <p role="status" className="sr-only">{status}</p>
      {fetchError ? (
        <FetchErrorRegion
          ref={retryButtonRef}
          message="Failed to load channels. Check your connection and try again."
          onRetry={handleRetry}
          retrying={retrying}
        />
      ) : empty ? (
        <div className="card empty-state">No channel figures yet. They appear once a production haul has picked up videos.</div>
      ) : loading && key !== 'incomplete' ? (
        <div className="card empty-state">Loading figures…</div>
      ) : report ? (
        <>
          {nothingInPeriod && <p>No videos were picked up in this period.</p>}
          <ChannelsTable report={report} sort={sort} setSort={setSort} trend={trend} search={location.search} firstRowRef={firstRowRef} />
        </>
      ) : null}
    </>
  )
}
