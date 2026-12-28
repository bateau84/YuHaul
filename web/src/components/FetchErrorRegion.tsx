import { forwardRef } from 'react'
import { AlertTriangle } from 'lucide-react'
import { BusySpinner } from './ui'

interface FetchErrorRegionProps {
  message: string
  onRetry: () => void
  retrying: boolean
}

/**
 * Inline fetch-error region shared by list views, per
 * docs/design/design-spec/amendment-list-fetch-error-handling.md: announces the failure
 * with role="alert"/aria-live="assertive" and offers Retry as the recovery
 * action. While `retrying` the button shows "Retrying…" and stays disabled;
 * a failed retry re-enables it (the view stays in the fetch-error state).
 */
export const FetchErrorRegion = forwardRef<HTMLButtonElement, FetchErrorRegionProps>(
  function FetchErrorRegion({ message, onRetry, retrying }, ref) {
    return (
      <div
        className="card"
        role="alert"
        aria-live="assertive"
        style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 12 }}
      >
        <p style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8, color: 'var(--bad-text)' }}>
          <AlertTriangle size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
          {message}
        </p>
        <button type="button" className="button" onClick={onRetry} disabled={retrying} ref={ref}>
          {retrying && <BusySpinner />}
          {retrying ? 'Retrying…' : 'Retry'}
        </button>
      </div>
    )
  }
)
