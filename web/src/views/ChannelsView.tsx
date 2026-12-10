import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { Check, AlertTriangle, TrendingDown, Copy, ExternalLink, Star, Pin, Sparkles, Repeat } from 'lucide-react'
import * as api from '../api/client'
import { FetchErrorRegion } from '../components/FetchErrorRegion'
import { useToast } from '../hooks/useToast'
import { shortRouteId } from '../lib/route'
import type { ChannelStats, ChannelDetail, Advisory, VideoProvenance } from '../types'
import { YuStage } from '../components/ui'
import { InsightsTabs } from '../components/InsightsTabs'
import { formatUsefulness, nextChannelSort, parseChannelSort, sortChannels, type ChannelSort, type ChannelSortKey } from '../lib/channelSort'

const sortColumns: ReadonlyArray<readonly [ChannelSortKey, string]> = [
  ['channel', 'Channel'],
  ['discovered', 'Discovered'],
  ['routed', 'Routed'],
  ['retained', 'Retained'],
  ['usefulness', 'Usefulness'],
]

const advisoryLabels: Record<Advisory['advisory_type'], string> = {
  low_usefulness: 'Low usefulness',
  declining_yield: 'Declining yield',
  high_duplicate_rate: 'High duplicate rate',
}

const advisoryIcons: Record<Advisory['advisory_type'], typeof AlertTriangle> = {
  low_usefulness: TrendingDown,
  declining_yield: TrendingDown,
  high_duplicate_rate: Copy,
}

function formatEvidence(a: Advisory): string {
  const e = a.evidence_snapshot
  if (!e) return 'No detailed evidence available.'
  if (a.advisory_type === 'low_usefulness' && e.discovered !== undefined && e.retained !== undefined) {
    const rate = e.discovered > 0 ? (e.retained / e.discovered) * 100 : 0
    return `${rate.toFixed(1)}% usefulness (${e.retained} retained of ${e.discovered} discovered) over ${e.window_days ?? 90} days.`
  }
  if (a.advisory_type === 'high_duplicate_rate' && e.discovered !== undefined && e.duplicate_matches !== undefined) {
    const rate = e.discovered > 0 ? (e.duplicate_matches / e.discovered) * 100 : 0
    return `${rate.toFixed(1)}% duplicate rate (${e.duplicate_matches} of ${e.discovered} discovered) over ${e.window_days ?? 90} days.`
  }
  if (a.advisory_type === 'declining_yield' && e.baseline_yield_rate !== undefined && e.current_yield_rate !== undefined) {
    return `Yield dropped from ${(e.baseline_yield_rate * 100).toFixed(1)}% to ${(e.current_yield_rate * 100).toFixed(1)}%.`
  }
  return 'See metrics below for supporting evidence.'
}

function AdvisoryBadge({ advisory }: { advisory: Advisory }) {
  const Icon = advisoryIcons[advisory.advisory_type]
  return (
    <span className={`badge badge--${advisory.advisory_type === 'low_usefulness' ? 'failed' : 'deferred'}`}>
      <Icon size={14} aria-hidden="true" />
      {advisoryLabels[advisory.advisory_type]}
    </span>
  )
}

function AdvisoryCard({ advisory, onChange }: { advisory: Advisory; onChange: () => void }) {
  const { addToast } = useToast()
  const [acting, setActing] = useState(false)

  async function act(action: 'dismiss' | 'ignore' | 'act') {
    setActing(true)
    try {
      if (action === 'dismiss') await api.dismissAdvisory(advisory.id)
      else if (action === 'ignore') await api.ignoreAdvisory(advisory.id)
      else await api.actOnAdvisory(advisory.id, 'Reviewed channel on YouTube')
      addToast('Advisory updated', 'success')
      onChange()
    } catch {
      addToast('Failed to update advisory', 'error')
    } finally {
      setActing(false)
    }
  }

  return (
    <div className="card u-mb-12">
      <div className="u-flex u-center u-gap-8 u-mb-8">
        <AdvisoryBadge advisory={advisory} />
        <span className="u-c-ink-faint u-small">
          Generated {new Date(advisory.generated_at).toLocaleDateString()}
        </span>
      </div>
      <p className="u-m-0 u-mb-8">{formatEvidence(advisory)}</p>
      <div className="u-flex u-gap-8 u-wrap">
        <button className="button button--primary" onClick={() => act('act')} disabled={acting}>
          <ExternalLink size={16} aria-hidden="true" />
          Take action
        </button>
        <button className="button" onClick={() => act('dismiss')} disabled={acting}>
          <Check size={16} aria-hidden="true" />
          Dismiss
        </button>
        <button className="button" onClick={() => act('ignore')} disabled={acting}>
          Ignore 30 days
        </button>
      </div>
      {advisory.ignored_until && (
        <p className="u-c-ink-faint u-small u-mt-8">
          Ignored until {new Date(advisory.ignored_until).toLocaleDateString()}
        </p>
      )}
    </div>
  )
}

function ProvenanceBadge({ type, label }: { type: 'discovery' | 'relevance' | 'user_driven' | 'yuhaul_routed'; label: string }) {
  const variants: Record<typeof type, string> = {
    discovery: 'badge--accepted',
    relevance: 'badge--deferred',
    user_driven: 'badge--accepted',
    yuhaul_routed: 'badge--not-evaluated',
  }
  const icons = {
    discovery: Sparkles,
    relevance: Repeat,
    user_driven: Star,
    yuhaul_routed: Pin,
  }
  const Icon = icons[type]
  return (
    <span className={`badge ${variants[type]}`}>
      <Icon size={14} aria-hidden="true" />
      {label}
    </span>
  )
}

function outcomeLabel(outcome?: string | null): string | null {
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
    default:
      return null
  }
}

function VideoProvenanceRow({ video, provenance }: { video: { video_id: string; title?: string; final_outcome?: string | null }; provenance?: VideoProvenance }) {
  const label = outcomeLabel(video.final_outcome)
  return (
    <li className="u-flex u-center u-between u-gap-12 u-rule">
      <span>{video.title ?? video.video_id}</span>
      <div className="u-flex u-gap-8 u-wrap">
        {label && <span className={`badge badge--${video.final_outcome === 'accepted' ? 'accepted' : video.final_outcome === 'failed' ? 'failed' : 'deferred'}`}>{label}</span>}
        {provenance?.duplicate_credit === 'discovery' && <ProvenanceBadge type="discovery" label="First discovered" />}
        {provenance?.duplicate_credit === 'relevance' && <ProvenanceBadge type="relevance" label="Also published elsewhere" />}
        {provenance?.retention_source === 'user_driven' && <ProvenanceBadge type="user_driven" label="User-added" />}
        {provenance?.retention_source === 'yuhaul_routed' && <ProvenanceBadge type="yuhaul_routed" label="YuHaul-routed" />}
      </div>
    </li>
  )
}

function percentage(part: number, whole: number): string {
  return whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '0.0%'
}

function ChannelDetailView({ channelId, onBack }: { channelId: string; onBack: () => void }) {
  const [channel, setChannel] = useState<ChannelDetail | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'failed'>('loading')
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    let cancelled = false
    api.getChannel(channelId).then(
      (c) => {
        if (cancelled) return
        setChannel(c ?? null)
        setState(c ? 'ready' : 'missing')
      },
      () => { if (!cancelled) setState('failed') },
    )
    return () => {
      cancelled = true
    }
  }, [channelId, refresh])

  // The h1 and Yu stage render from the first frame, so the layout's focus on
  // navigation lands on the h1 and stays there when the channel arrives.
  const top = (
    <>
      <div className="page-header">
        <h1 className="page-title" tabIndex={-1}>Insights · Channel <span>{channel?.channel_name ?? channelId}</span></h1>
      </div>
      <YuStage prop="binoculars" offline={state === 'failed'} onRetry={() => { setState('loading'); setRefresh((n) => n + 1) }} />
    </>
  )
  if (state === 'loading') return <>{top}<p role="status">Loading channel…</p></>
  if (state === 'failed') return <>{top}<p role="alert">Could not load this channel. Check your connection and try again.</p></>
  if (!channel) return <>{top}<p>YuHaul has no statistics for this channel.</p></>

  const channelAdvisories = channel.advisories ?? []

  const dup = channel.duplicate_provenance ?? { discovery_credit: 0, relevance_credit: 0 }
  const ret = channel.retention_signals ?? { user_driven: 0, yuhaul_routed: 0 }
  const totalDuplicates = dup.discovery_credit + dup.relevance_credit
  const totalRetention = ret.user_driven + ret.yuhaul_routed

  return (
    <>
      {top}
      <button className="button u-mb-16" onClick={onBack}>
        Back to channels
      </button>

      <div className="card u-mb-16">
        <h2 className="section-title">Summary</h2>
        <p className="u-c-ink-faint">
          Retained: {channel.total_retained} ({ret.user_driven} user-driven, {ret.yuhaul_routed} YuHaul-routed — not counted as retention)
        </p>
        <div className="card-grid u-mt-16 u-mb-0">
          <div className="card">
            <div className="metric-value">{channel.total_discovered}</div>
            <div className="metric-label">Discovered</div>
          </div>
          <div className="card">
            <div className="metric-value">{channel.total_routed}</div>
            <div className="metric-label">Routed</div>
          </div>
          <div className="card">
            <div className="metric-value">{formatUsefulness(channel.usefulness_rate)}</div>
            <div className="metric-label">Usefulness</div>
          </div>
          <div className="card">
            <div className="metric-value">{(channel.yield * 100).toFixed(1)}%</div>
            <div className="metric-label">Yield</div>
          </div>
        </div>
      </div>

      <h2 className="section-title">Discovery & Relevance Credit</h2>
      <div className="card u-mb-16">
        <div className="card-grid u-mb-0">
          <div className="card">
            <div className="metric-value">{dup.discovery_credit}</div>
            <div className="metric-label">Discovery credit ({percentage(dup.discovery_credit, totalDuplicates)})</div>
            <p className="u-c-ink-faint u-small u-mt-4">
              This channel was the first source to publish the content.
            </p>
          </div>
          <div className="card">
            <div className="metric-value">{dup.relevance_credit}</div>
            <div className="metric-label">Relevance credit ({percentage(dup.relevance_credit, totalDuplicates)})</div>
            <p className="u-c-ink-faint u-small u-mt-4">
              This channel confirmed relevance of content already discovered elsewhere.
            </p>
          </div>
        </div>
      </div>

      <h2 className="section-title">Retention Signal Provenance</h2>
      <div className="card u-mb-16">
        <div className="card-grid u-mb-0">
          <div className="card">
            <div className="metric-value">{ret.user_driven}</div>
            <div className="metric-label">User-driven retention ({percentage(ret.user_driven, totalRetention)})</div>
            <p className="u-c-ink-faint u-small u-mt-4">
              Added to a designated retention playlist by you or an external process.
            </p>
          </div>
          <div className="card">
            <div className="metric-value">{ret.yuhaul_routed}</div>
            <div className="metric-label">YuHaul-routed membership ({percentage(ret.yuhaul_routed, totalRetention)})</div>
            <p className="u-c-ink-faint u-small u-mt-4">
              Added by YuHaul routing. Not counted as a retention signal.
            </p>
          </div>
        </div>
      </div>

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

      {(channel.recent_videos ?? []).length > 0 && (
        <>
          <h2 className="section-title">Recent videos</h2>
          <div className="card u-mb-16">
            <ul className="page-list">
              {(channel.recent_videos ?? []).map((v) => (
                <VideoProvenanceRow
                  key={v.video_id}
                  video={v}
                  provenance={channel.recent_video_provenance?.find((p) => p.video_id === v.video_id)}
                />
              ))}
            </ul>
          </div>
        </>
      )}

      <h2 className="section-title">Advisories</h2>
      {channelAdvisories.length === 0 ? (
        <div className="card empty-state">No advisories for this channel.</div>
      ) : (
        channelAdvisories.map((a) => <AdvisoryCard key={a.id} advisory={a} onChange={() => setRefresh((n) => n + 1)} />)
      )}
    </>
  )
}

export function ChannelsView() {
  const { channelId } = useParams<{ channelId?: string }>()
  const navigate = useNavigate()
  const [channels, setChannels] = useState<ChannelStats[]>([])
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const retryButtonRef = useRef<HTMLButtonElement>(null)
  const firstRowRef = useRef<HTMLTableRowElement>(null)
  const recoveredRef = useRef(false)
  const { addToast } = useToast()
  // The sort lives in the URL (?sort=…&dir=…) beside any other query
  // parameters, so reload and bookmarks keep it (design §9.6).
  const [searchParams, setSearchParams] = useSearchParams()
  // The list's query string (its sort) rides along to a channel and back.
  const location = useLocation()
  const sort = parseChannelSort(searchParams)
  const sortedChannels = sortChannels(channels, sort)
  const setSort = (next: ChannelSort) =>
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev)
        params.set('sort', next.key)
        params.set('dir', next.dir)
        return params
      },
      { replace: true },
    )

  useEffect(() => {
    let cancelled = false
    api.listChannels()
      .then((c) => {
        if (cancelled) return
        setChannels(c)
        setFetchError(false)
        setLoading(false)
      })
      .catch(() => {
        if (cancelled) return
        setFetchError(true)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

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
      const c = await api.listChannels()
      setChannels(c)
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

  if (loading) return <div className="empty-state">Loading channels...</div>

  return (
    <>
      <div className="page-header">
        <h1 className="page-title">Insights · Channels</h1>
      </div>
      <YuStage prop="binoculars" offline={fetchError} onRetry={handleRetry} />
      <InsightsTabs />
      {fetchError ? (
        <FetchErrorRegion
          ref={retryButtonRef}
          message="Failed to load channels. Check your connection and try again."
          onRetry={handleRetry}
          retrying={retrying}
        />
      ) : channels.length === 0 ? (
        <div className="card empty-state">No channel data yet.</div>
      ) : (
        <div className="card">
          <p className="sort-by-label" aria-hidden="true">Sort by</p>
          <table className="table table--sortable">
            <caption className="sr-only">Channels. Column headers are buttons that sort the table.</caption>
            <thead>
              <tr>
                {sortColumns.map(([key, label]) => {
                  const active = sort.key === key
                  return (
                    <th key={key} scope="col" aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                      <button type="button" className="sort-button" onClick={() => setSort(nextChannelSort(sort, key))}>
                        {label}
                        <span className="sort-button__arrow" aria-hidden="true">
                          {active ? (sort.dir === 'asc' ? '▲' : '▼') : ''}
                        </span>
                      </button>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {sortedChannels.map((c, i) => (
                <tr key={c.channel_id} ref={i === 0 ? firstRowRef : undefined} tabIndex={i === 0 ? -1 : undefined}>
                  <td data-label="Channel">
                    <Link to={{ pathname: `/analytics/channels/${c.channel_id}`, search: location.search }}>{c.channel_name}</Link>
                    {(c.advisories ?? []).length > 0 && (
                      <span className="u-flex u-gap-6 u-mt-6 u-wrap">
                        {(c.advisories ?? []).map((a) => (
                          <AdvisoryBadge key={a.id} advisory={a} />
                        ))}
                      </span>
                    )}
                  </td>
                  <td data-label="Discovered">{c.total_discovered}</td>
                  <td data-label="Routed">{c.total_routed}</td>
                  <td data-label="Retained">{c.total_retained}</td>
                  <td data-label="Usefulness">{formatUsefulness(c.usefulness_rate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
