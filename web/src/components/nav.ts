// Navigation items (Depot Board design §5). Paths are unchanged; Errors is
// reachable from the Board and Yu, not from the navigation.

export interface NavItem {
  path: string
  label: string
  // Every path prefix that marks this item as the current one.
  matches: readonly string[]
}

export const boardItem: NavItem = { path: '/', label: 'Board', matches: [] }
export const routesItem: NavItem = { path: '/routes', label: 'Routes', matches: ['/routes'] }
export const haulsItem: NavItem = { path: '/runs', label: 'Hauls', matches: ['/runs'] }
export const videosItem: NavItem = { path: '/videos', label: 'Videos', matches: ['/videos'] }
// Insights opens on its Channels section (§5).
export const insightsItem: NavItem = { path: '/analytics/channels', label: 'Insights', matches: ['/analytics'] }
export const settingsItem: NavItem = { path: '/settings', label: 'Settings', matches: ['/settings', '/backtest', '/history'] }

export const desktopItems = [boardItem, routesItem, haulsItem, videosItem, insightsItem]
export const phoneItems = [boardItem, routesItem, haulsItem, videosItem]
export const moreItems = [insightsItem, settingsItem]

export function isCurrent(item: NavItem, pathname: string): boolean {
  if (item.path === '/') return pathname === '/'
  return item.matches.some((m) => pathname === m || pathname.startsWith(`${m}/`))
}
