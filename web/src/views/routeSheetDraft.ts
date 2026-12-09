import type { Route } from '../types'

// Unsaved delivery-sheet edits kept across a test drive (design §9.2): the
// person leaves for the test-drive haul and finds their edits when they come
// back. Session storage keeps them for this tab only and drops them with it.
// Saving, discarding (Cancel → Discard) or retiring the route clears them.
const PREFIX = 'yuhaul.routeSheetDraft.'

export function saveSheetDraft(key: string, form: Route): void {
  try {
    sessionStorage.setItem(PREFIX + key, JSON.stringify(form))
  } catch {
    // Storage full or unavailable: the test drive still runs; only the
    // restore on return is lost.
  }
}

export function readSheetDraft(key: string): Route | undefined {
  try {
    const raw = sessionStorage.getItem(PREFIX + key)
    return raw ? (JSON.parse(raw) as Route) : undefined
  } catch {
    return undefined
  }
}

export function clearSheetDraft(key: string): void {
  try {
    sessionStorage.removeItem(PREFIX + key)
  } catch {
    // Nothing to clear.
  }
}
