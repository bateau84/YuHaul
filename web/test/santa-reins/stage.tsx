import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { YuStage } from '../../src/components/ui/YuStage'
import '../../src/index.css'

const params = new URLSearchParams(location.search)
const mood = params.get('parked') ? 'out-of-fuel' : 'hauling'
createRoot(document.getElementById('root')!).render(
  <MemoryRouter><main style={{ padding: '8px 16px' }}><YuStage mood={mood} prop="magnifier" greet={false} /></main></MemoryRouter>,
)
