// Colours that must read against the sky actually shown on Yu's stage (Depot
// Board design §6.4 "Holiday outfits", "Mood extras and bats on every sky",
// revised 2026-12-11). contrast.test.ts checks them against the sky gradients
// in yu.css at every row the glyphs and the rim cover.

export const INK = '#2b1a05'
// "z z" and "?": one treatment on every sky, a light fill over an ink outline
// painted under it (SVG paint-order: stroke), 4 drawing units wide.
export const EXTRA = { fill: '#fff3e0', outline: INK, outlineWidth: 4 } as const
// The Halloween bats fly only in the dark night.
export const BAT_COLOUR = '#cbbfe6'
// The witch hat: a light rim over a dark ink edge, drawn first, on every sky.
export const WITCH = { fill: '#2d1b47', rim: '#d9c8ff', edge: INK } as const
