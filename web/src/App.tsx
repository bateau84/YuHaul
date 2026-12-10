import { Routes, Route, useLocation, useSearchParams } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { TopBar } from './components/TopBar'
import { BottomNav, PhoneHeader } from './components/BottomNav'
import { getOverview, type Overview as OverviewData } from './api/overview'
import { DepotContext } from './yu/depot'
import { getAccountStatus } from './api/account'
import { accountNeed, type AccountNeed } from './yu/board'
import { Overview } from './views/Overview'
import { RoutesView } from './views/RoutesView'
import { RouteEditorView } from './views/RouteEditorView'
import { RunsView } from './views/RunsView'
import { RunDetailView } from './views/RunDetailView'
import { DecisionDetailView } from './views/DecisionDetailView'
import { VideosView } from './views/VideosView'
import { VideoView } from './views/VideoView'
import { AnalyticsView } from './views/AnalyticsView'
import { QuotaView } from './views/QuotaView'
import { ChannelsView } from './views/ChannelsView'
import { ErrorsView } from './views/ErrorsView'
import { RequeueStrandedView } from './views/RequeueStrandedView'
import { BacktestView } from './views/BacktestView'
import { HistoryView } from './views/HistoryView'
import { SettingsView } from './views/SettingsView'
import { NotFound } from './views/NotFound'
import { ErrorBoundary } from './components/ErrorBoundary'

function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation()
  const mainRef = useRef<HTMLDivElement>(null)
  const [smallScreen, setSmallScreen] = useState(false)

  useEffect(() => {
    const check = () => setSmallScreen(window.innerWidth < 320)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  // Depot state for the fuel gauge and Yu's mood on pages without their own.
  // Refreshed on navigation and every minute; a failure keeps the last value.
  // The account state lets every Yu stage show "needs you" for the account
  // (§6.2), not only the Board's.
  const [depot, setDepot] = useState<OverviewData | null>(null)
  const [account, setAccount] = useState<AccountNeed | null>(null)
  useEffect(() => {
    let cancelled = false
    const load = () => {
      getOverview().then(
        (o) => { if (!cancelled) setDepot(o) },
        () => {},
      )
      getAccountStatus().then(
        (a) => { if (!cancelled) setAccount(accountNeed(a)) },
        () => {},
      )
    }
    load()
    const id = window.setInterval(load, 60_000)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
  }, [location.pathname])

  useEffect(() => {
    const h1 = mainRef.current?.querySelector('h1') as HTMLElement | null
    h1?.focus()
  }, [location.pathname])

  return (
    <DepotContext.Provider value={{ overview: depot, account }}>
    <div className="layout">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <TopBar />
      <PhoneHeader />
      <BottomNav />
      <div className="main">
        {smallScreen && (
          <div className="small-warning" role="alert">
            Screen is very small. Some features may be limited. Consider using landscape orientation.
          </div>
        )}
        <main id="main-content" className="main-scroll" ref={mainRef} tabIndex={-1}>
          <div className="page-column">{children}</div>
        </main>
      </div>
    </div>
    </DepotContext.Provider>
  )
}

// /analytics holds two Insights sections: Trends, and Quota at ?tab=quota.
function AnalyticsRoute() {
  const [params] = useSearchParams()
  return params.get('tab') === 'quota' ? <QuotaView /> : <AnalyticsView />
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Overview />} />
      <Route path="/routes" element={<RoutesView />} />
      <Route path="/routes/new" element={<RouteEditorView />} />
      <Route path="/routes/:id" element={<RouteEditorView />} />
      <Route path="/runs" element={<RunsView />} />
      <Route path="/runs/:id" element={<RunDetailView />} />
      <Route path="/runs/:id/video/:videoId" element={<DecisionDetailView />} />
      <Route path="/videos" element={<VideosView />} />
      <Route path="/videos/:videoId" element={<VideoView />} />
      <Route path="/analytics" element={<AnalyticsRoute />} />
      <Route path="/analytics/channels" element={<ChannelsView />} />
      <Route path="/analytics/channels/:channelId" element={<ChannelsView />} />
      <Route path="/errors" element={<ErrorsView />} />
      <Route path="/errors/deferred/requeue" element={<RequeueStrandedView />} />
      <Route path="/backtest" element={<BacktestView />} />
      <Route path="/history" element={<HistoryView />} />
      <Route path="/history/:versionId" element={<HistoryView />} />
      <Route path="/settings" element={<SettingsView />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}

export default function App() {
  return (
    <Layout>
      <ErrorBoundary>
        <AppRoutes />
      </ErrorBoundary>
    </Layout>
  )
}
