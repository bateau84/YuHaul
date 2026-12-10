import { Link } from 'react-router-dom'
import { YuStage } from '../components/ui'

export function NotFound() {
  return (
    <>
      <div className="page-header">
        <h1 className="page-title">Page not found</h1>
      </div>
      <YuStage prop="map" face="stuck" bubbles={[{ text: "I can't find that address.", actions: [{ label: 'Back to the board', to: '/' }] }]} />
      <div className="card empty-state">
        <p>This view does not exist.</p>
        <Link to="/" className="button button--primary u-mt-16">
          Go to the Board
        </Link>
      </div>
    </>
  )
}
