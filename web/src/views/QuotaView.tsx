// Insights → Quota (Depot Board design §5): today's YouTube quota budget and
// what used it, read from GET /api/analytics/quota. Read-only.
import { useCallback, useEffect, useState } from 'react'
import * as api from '../api/client'
import { FetchErrorRegion } from '../components/FetchErrorRegion'
import { InsightsTabs } from '../components/InsightsTabs'
import { CountStrip, Panel, YuStage } from '../components/ui'
import { YuLoading } from '../components/ui/YuLoading'

type Quota = Awaited<ReturnType<typeof api.getQuota>>

function resetText(iso?: string): string | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString()
}

export function QuotaView() {
  const [quota, setQuota] = useState<Quota | null>(null)
  const [state, setState] = useState<'loading' | 'loaded' | 'error'>('loading')
  const [retrying, setRetrying] = useState(false)

  const load = useCallback(() => {
    return api.getQuota().then(
      (q) => { setQuota(q); setState('loaded') },
      () => setState('error'),
    )
  }, [])

  useEffect(() => { void load() }, [load])

  if (state === 'loading') return <YuLoading>Loading quota...</YuLoading>

  const reset = resetText(quota?.budget.reset_at)
  return (
    <>
      <div className="page-header">
        <h1 className="page-title" tabIndex={-1}>Insights · Quota</h1>
      </div>
      <YuStage prop="binoculars" offline={state === 'error' || !quota} />
      <InsightsTabs />
      {state === 'error' || !quota ? (
        <FetchErrorRegion
          message="Failed to load quota. Check your connection and try again."
          onRetry={() => { setRetrying(true); void load().finally(() => setRetrying(false)) }}
          retrying={retrying}
        />
      ) : (
        <>
          <Panel title="Today's YouTube quota">
            <CountStrip
              label="Today's YouTube quota"
              items={[
                { label: 'Daily limit', value: quota.budget.daily_limit },
                { label: 'Used today', value: quota.budget.consumed_today },
                { label: 'Left', value: quota.budget.remaining },
              ]}
            />
            {reset && <p className="page-muted">Resets at {reset}.</p>}
          </Panel>
          <Panel title="What used it">
            {quota.breakdown.length === 0 ? (
              <p className="page-plain">Nothing has used quota today.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Operation</th>
                    <th scope="col">Units</th>
                    <th scope="col">Calls</th>
                  </tr>
                </thead>
                <tbody>
                  {quota.breakdown.map((b) => (
                    <tr key={b.operation_type}>
                      <td data-label="Operation">{b.operation_type}</td>
                      <td data-label="Units">{b.units_consumed}</td>
                      <td data-label="Calls">{b.call_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </>
      )}
    </>
  )
}
