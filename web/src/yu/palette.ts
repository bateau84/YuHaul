// Colours that must read against the sky actually shown on Yu's stage (Depot
// Board design §6.4 "Holiday outfits", "Mood extras and bats on every sky").
// contrast.test.ts checks these against the sky gradients in yu.css.
import type { SkyState } from './sky'

export const INK = '#2b1a05'
// "z z" and "?" on the dusk and dark-night skies.
export const LIGHT_EXTRA = '#fff3e0'
// The Halloween bats fly only in the dark night.
export const BAT_COLOUR = '#cbbfe6'
export const WITCH = { fill: '#2d1b47', rimDark: '#b69cff', rimDay: '#8b5cf6' } as const

// Out of fuel's "z z" and Stuck's "?": ink on morning, day and light-night
// skies; light on dusk and the dark night.
export function moodExtraColour(sky: SkyState): string {
  return sky.sky === 'dusk' || (sky.sky === 'night' && !sky.lightNight) ? LIGHT_EXTRA : INK
}

// The witch hat's rim: light at dusk and night (the light night included).
export function witchRim(sky: SkyState): string {
  return sky.sky === 'dusk' || sky.sky === 'night' ? WITCH.rimDark : WITCH.rimDay
}
