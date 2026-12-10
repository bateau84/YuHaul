// The Settings wardrobe's choice (Depot Board design §9.5). Settings owns it
// and shows it on its one Yu stage (decision by General, §7); never saved.
import type { Outfit } from './calendar'
import type { SkyState } from './sky'

export type SkyChoice = 'today' | 'morning' | 'day' | 'dusk' | 'night' | 'light-night'
export type OutfitChoice = 'today' | 'none' | Outfit

export interface WardrobePreview {
  outfit: OutfitChoice
  sky: SkyChoice
}

export const todaysLook: WardrobePreview = { outfit: 'today', sky: 'today' }

export function isPreviewing(p: WardrobePreview): boolean {
  return p.outfit !== 'today' || p.sky !== 'today'
}

// YuStage preview props for a choice: undefined means "today's".
export function previewStageProps(p: WardrobePreview): { previewOutfit?: Outfit | null; previewSky?: SkyState } {
  return {
    previewOutfit: p.outfit === 'today' ? undefined : p.outfit === 'none' ? null : p.outfit,
    previewSky: skyFromChoice(p.sky),
  }
}

function skyFromChoice(c: SkyChoice): SkyState | undefined {
  if (c === 'today') return undefined
  if (c === 'light-night') return { sky: 'night', lightNight: true }
  return { sky: c, lightNight: false }
}

