// Insights sections (Depot Board design §5): Channels (the default), Trends
// and Quota. They are links over the existing paths, so each section keeps
// its own URL; the current one carries aria-current="page".
import { Link, useLocation } from 'react-router-dom'

type Section = 'channels' | 'trends' | 'quota'

const sections: ReadonlyArray<{ id: Section; label: string; to: string }> = [
  { id: 'channels', label: 'Channels', to: '/analytics/channels' },
  { id: 'trends', label: 'Trends', to: '/analytics' },
  { id: 'quota', label: 'Quota', to: '/analytics?tab=quota' },
]

export function insightsSection(pathname: string, search: string): Section {
  if (pathname.startsWith('/analytics/channels')) return 'channels'
  return new URLSearchParams(search).get('tab') === 'quota' ? 'quota' : 'trends'
}

export function InsightsTabs() {
  const { pathname, search } = useLocation()
  const current = insightsSection(pathname, search)
  return (
    <nav aria-label="Insights sections" className="ui-tabs">
      {sections.map((s) => (
        <Link key={s.id} to={s.to} className="ui-tabs__tab" aria-current={s.id === current ? 'page' : undefined}>
          {s.label}
        </Link>
      ))}
    </nav>
  )
}
