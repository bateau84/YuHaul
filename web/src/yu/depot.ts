// Depot state shared by the layout (fuel gauge) and every Yu stage that has no
// page-specific mood: the overview and whether the YouTube account needs
// reconnecting (§6.2 "needs you", §12). Null overview until GET /api/overview
// has answered once; the account flag is false until the account status says
// otherwise.
import { createContext, useContext } from 'react'
import type { Overview } from '../api/overview'

export interface DepotState {
  overview: Overview | null
  accountNeedsReconnect: boolean
}

export const DepotContext = createContext<DepotState>({ overview: null, accountNeedsReconnect: false })

export function useDepot(): Overview | null {
  return useContext(DepotContext).overview
}

export function useDepotAccountNeedsReconnect(): boolean {
  return useContext(DepotContext).accountNeedsReconnect
}

// Remaining quota as a whole percentage, or null when it cannot be computed.
export function fuelPercent(o: Overview | null): number | null {
  if (!o || !(o.quota.daily_limit > 0)) return null
  return Math.max(0, Math.min(100, Math.round((o.quota.remaining / o.quota.daily_limit) * 100)))
}
