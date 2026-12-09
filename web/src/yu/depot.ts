// Depot state shared by the layout (fuel gauge) and every Yu stage that has no
// page-specific mood. Null until GET /api/overview has answered once.
import { createContext, useContext } from 'react'
import type { Overview } from '../api/overview'

export const DepotContext = createContext<Overview | null>(null)

export function useDepot(): Overview | null {
  return useContext(DepotContext)
}

// Remaining quota as a whole percentage, or null when it cannot be computed.
export function fuelPercent(o: Overview | null): number | null {
  if (!o || !(o.quota.daily_limit > 0)) return null
  return Math.max(0, Math.min(100, Math.round((o.quota.remaining / o.quota.daily_limit) * 100)))
}
