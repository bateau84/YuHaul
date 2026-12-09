import { Link } from 'react-router-dom'
import { YuStage } from '../components/ui'

export function NotFound() {
  return (
    <>
      <YuStage prop="map" face="stuck" bubbles={[{ text: "I can't find that address.", actions: [{ label: 'Back to the board', to: '/' }] }]} />
      <div className="card empty-state">
        <h1 className="page-title">Page not found</h1>
        <p>This view does not exist.</p>
        <Link to="/" className="button button--primary" style={{ marginTop: 16 }}>
          Go to Overview
        </Link>
      </div>
    </>
  )
}
