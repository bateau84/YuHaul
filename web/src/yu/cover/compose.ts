// Choosing a Yu cover-art card (Depot Board design §9.1 "Parts library" and
// "Seeded selection"). The library names parts; parts.tsx draws them.
import { fnv1a32, mulberry32 } from './seed'
import { scoreThemes, themes, type Theme } from './themes'

// Never a mood face (worried, ill, asleep, offline, stuck): the art must not
// look like system state.
export const expressions = ['happy', 'grin', 'wink', 'cool', 'surprised', 'singing', 'bliss', 'starry', 'determined', 'cheeky'] as const
// Yu After Hours (§9.1, 2026-12-14): one more expression per theme, in table order.
export const afterHoursExpressions = [
  'smug-visor', 'bashful', 'wonder', 'heart-eyes', 'open-laugh', 'smirk', 'belting', 'crooked', 'side-eye', 'serene', 'raised-brow', 'kiss', 'diamond', 'curious',
] as const
export type Expression = (typeof expressions)[number] | (typeof afterHoursExpressions)[number]

export const items = [
  'sax', 'trumpet', 'mic', 'vinyl', 'mug', 'notebook', 'cat', 'plant', 'disco-ball', 'glowsticks', 'mixer',
  'telescope', 'crystal', 'star', 'lantern', 'speaker', 'subwoofer', 'headphones', 'star-mic', 'electric-guitar',
  'drumsticks', 'boombox', 'spray-can', 'violin', 'baton', 'sheet-music', 'note', 'acoustic-guitar', 'banjo',
  'campfire', 'synth', 'laser', 'balloon', 'gamepad', 'pixel-heart', 'joystick', 'parcel', 'candy', 'coin', 'paper-plane',
] as const
export type Item = (typeof items)[number]

export const headwear = [
  'fedora', 'beret', 'shades', 'headphones', 'beanie', 'cap', 'crown', 'visor', 'star-crown', 'bandana',
  'top-hat', 'bow', 'straw-hat', 'cowboy-hat', 'pixel-cap',
] as const
// The After Hours costume of each theme: a hat and one detail below the face.
export const afterHoursCostumes = [
  'neon-cap', 'knit-hood', 'bubble-helmet', 'feathered-fedora', 'swept-quiff', 'racing-goggles', 'plumed-cap',
  'pink-mohawk', 'sideways-cap', 'powdered-curls', 'ribbon-straw', 'peppermint-bow', 'blocky-headset', 'mail-cap',
] as const
export type Headwear = (typeof headwear)[number] | (typeof afterHoursCostumes)[number]

export const backgrounds = [
  'smoky-bar', 'night-street', 'brick-stage', 'rainy-window', 'desk-lamp', 'rooftop-dusk', 'disco-floor', 'light-beams',
  'club-ceiling', 'star-field', 'big-moon', 'aurora', 'speaker-wall', 'laser-grid', 'warehouse', 'stage-lights', 'crowd',
  'festival-tent', 'lightning', 'amp-stack', 'spotlights', 'graffiti', 'city-blocks', 'turntable-stage', 'curtains',
  'concert-hall', 'chandelier', 'hills-night', 'forest', 'cabin', 'synth-sun', 'neon-grid', 'neon-city', 'confetti-burst',
  'hearts', 'pink-spotlight', 'pixel-blocks', 'platformer', 'arcade', 'depot', 'parcel-shelf', 'plain-sky',
] as const
export const afterHoursBackgrounds = [
  'sunset-highway', 'rainy-cabin', 'ringed-planet', 'moonlit-rooftop', 'mirrored-ballroom', 'metro-tunnel', 'big-top',
  'sunset-canyon', 'roof-deck', 'opera-box', 'lake-jetty', 'candy-rings', 'night-platforms', 'sorting-yard',
] as const
export type BackgroundId = (typeof backgrounds)[number] | (typeof afterHoursBackgrounds)[number]

// (dx, dy, scale, rotation) in card units; the hop has a separate shadow.
export interface Pose {
  name: string
  dx: number
  dy: number
  scale: number
  rotate: number
  hop?: boolean
}
export const poses: readonly Pose[] = [
  { name: 'centred', dx: 0, dy: 0, scale: 1, rotate: 0 },
  { name: 'leaning left', dx: -18, dy: 2, scale: 1, rotate: -6 },
  { name: 'leaning right', dx: 18, dy: 2, scale: 1, rotate: 6 },
  { name: 'mid-hop', dx: 0, dy: -12, scale: 1, rotate: 0, hop: true },
  { name: 'close-up', dx: 0, dy: 10, scale: 1.22, rotate: 0 },
  { name: 'low angle', dx: 0, dy: 6, scale: 1.1, rotate: -3 },
  { name: 'off-centre left', dx: -60, dy: 0, scale: 0.95, rotate: -2 },
  { name: 'off-centre right', dx: 60, dy: 0, scale: 0.95, rotate: 2 },
]

/** Three colours within the theme's mood: background, and two accents. */
export type Palette = readonly [string, string, string]

export interface Background {
  id: BackgroundId
  // Night-themed: Halloween adds its bats here (§9.1 "Seasons").
  night: boolean
}

// The objects each part shows (§9.1 "No doubled objects"): a headwear that
// shows something the item or the face already shows moves to the theme's
// next headwear.
const objects: Partial<Record<Item | Headwear | Expression, readonly string[]>> = {
  headphones: ['headphones'],
  shades: ['shades'],
  cool: ['shades'],
  mic: ['microphone'],
  'star-mic': ['microphone', 'star'],
  // After Hours: the mirrored visor is eyewear in the face, not a second pair on the cap;
  // the goggles are eyewear, the headset is headphones and the peppermint bow and candy
  // are the same peppermint (§9.1 "object check").
  'smug-visor': ['shades'],
  'racing-goggles': ['shades'],
  'blocky-headset': ['headphones'],
  'peppermint-bow': ['peppermint'],
  candy: ['peppermint'],
  star: ['star'],
  'star-crown': ['star'],
  'pixel-heart': ['pixel'],
  'pixel-cap': ['pixel'],
}
export const objectsOf = (part: Item | Headwear | Expression): readonly string[] => objects[part] ?? []

export interface ThemeLibrary {
  expressions: readonly Expression[]
  items: readonly Item[]
  headwear: readonly Headwear[]
  backgrounds: readonly Background[]
  palettes: readonly Palette[]
}

const bg = (id: BackgroundId, night = true): Background => ({ id, night })

const baseLibrary: Record<Theme, ThemeLibrary> = {
  jazz: {
    expressions: ['cool', 'singing', 'bliss', 'wink', 'happy', 'grin'],
    items: ['sax', 'trumpet', 'mic', 'vinyl'],
    headwear: ['fedora', 'beret', 'shades'],
    backgrounds: [bg('smoky-bar'), bg('night-street'), bg('brick-stage')],
    palettes: [['#2a1608', '#6b2e14', '#d97706'], ['#1c1427', '#4c1d95', '#eab308'], ['#271212', '#7f1d1d', '#f59e0b'], ['#0f1f1a', '#14532d', '#ca8a04']],
  },
  lofi: {
    expressions: ['bliss', 'happy', 'wink', 'cheeky', 'surprised', 'grin'],
    items: ['mug', 'notebook', 'cat', 'plant'],
    headwear: ['headphones', 'beanie', 'beret'],
    backgrounds: [bg('rainy-window'), bg('desk-lamp'), bg('rooftop-dusk')],
    palettes: [['#3b3366', '#7aa2d8', '#4b3b2a'], ['#2c3e50', '#a5b4fc', '#5b4636'], ['#4a3f5c', '#f0abfc', '#3f2f22'], ['#24344d', '#93c5fd', '#6b4f3a']],
  },
  house: {
    expressions: ['grin', 'cool', 'starry', 'singing', 'wink', 'happy'],
    items: ['disco-ball', 'glowsticks', 'vinyl', 'mixer'],
    headwear: ['shades', 'cap', 'crown'],
    backgrounds: [bg('disco-floor'), bg('light-beams'), bg('club-ceiling')],
    palettes: [['#2e1065', '#e879f9', '#22d3ee'], ['#1e1b4b', '#f472b6', '#fde047'], ['#3b0764', '#fb7185', '#34d399'], ['#0c0a29', '#a78bfa', '#f59e0b']],
  },
  ambient: {
    expressions: ['bliss', 'starry', 'happy', 'surprised', 'wink', 'grin'],
    items: ['telescope', 'crystal', 'star', 'lantern'],
    headwear: ['visor', 'star-crown', 'beanie'],
    backgrounds: [bg('star-field'), bg('big-moon'), bg('aurora')],
    palettes: [['#0b1530', '#5eead4', '#fff3c4'], ['#120b2e', '#a78bfa', '#fde68a'], ['#07202b', '#38bdf8', '#e0f2fe'], ['#1a0f2e', '#f0abfc', '#fef9c3']],
  },
  dnb: {
    expressions: ['determined', 'cool', 'grin', 'starry', 'singing', 'cheeky'],
    items: ['speaker', 'subwoofer', 'headphones', 'mixer'],
    headwear: ['headphones', 'cap', 'bandana'],
    backgrounds: [bg('speaker-wall'), bg('laser-grid'), bg('warehouse')],
    palettes: [['#05070d', '#22c55e', '#22d3ee'], ['#0a0613', '#a855f7', '#22d3ee'], ['#07100a', '#84cc16', '#facc15'], ['#0b0b12', '#f43f5e', '#38bdf8']],
  },
  live: {
    expressions: ['singing', 'grin', 'starry', 'cool', 'surprised', 'happy'],
    items: ['mic', 'star-mic', 'electric-guitar', 'drumsticks'],
    headwear: ['shades', 'bandana', 'crown'],
    backgrounds: [bg('stage-lights'), bg('crowd'), bg('festival-tent')],
    palettes: [['#120a1f', '#fde047', '#f472b6'], ['#0d1117', '#60a5fa', '#fbbf24'], ['#1a0b0b', '#f97316', '#a78bfa'], ['#0b1020', '#34d399', '#f472b6']],
  },
  rock: {
    expressions: ['determined', 'cool', 'singing', 'grin', 'cheeky', 'surprised'],
    items: ['electric-guitar', 'drumsticks', 'speaker', 'mic'],
    headwear: ['bandana', 'shades', 'cap'],
    backgrounds: [bg('lightning'), bg('amp-stack'), bg('spotlights')],
    palettes: [['#1c0505', '#fde047', '#dc2626'], ['#0f0f10', '#e5e7eb', '#f97316'], ['#2a0a0a', '#facc15', '#9ca3af'], ['#111827', '#f87171', '#fbbf24']],
  },
  hiphop: {
    expressions: ['cool', 'cheeky', 'grin', 'determined', 'wink', 'singing'],
    items: ['boombox', 'mic', 'spray-can', 'vinyl'],
    headwear: ['cap', 'shades', 'crown'],
    backgrounds: [bg('graffiti', false), bg('city-blocks'), bg('turntable-stage')],
    palettes: [['#3b2f1e', '#facc15', '#22d3ee'], ['#2b2b2b', '#f472b6', '#a3e635'], ['#3a1d10', '#38bdf8', '#facc15'], ['#1f2937', '#fb923c', '#a78bfa']],
  },
  classical: {
    expressions: ['bliss', 'happy', 'singing', 'surprised', 'wink', 'grin'],
    items: ['violin', 'baton', 'sheet-music', 'note'],
    headwear: ['top-hat', 'bow', 'beret'],
    backgrounds: [bg('curtains'), bg('concert-hall'), bg('chandelier')],
    palettes: [['#3f0d12', '#9f1239', '#d4a017'], ['#1f2340', '#3730a3', '#d4a017'], ['#2d0f1f', '#9d174d', '#eab308'], ['#12261d', '#166534', '#ca8a04']],
  },
  folk: {
    expressions: ['happy', 'singing', 'bliss', 'wink', 'grin', 'cheeky'],
    items: ['acoustic-guitar', 'banjo', 'campfire', 'mug'],
    headwear: ['straw-hat', 'beanie', 'cowboy-hat'],
    backgrounds: [bg('hills-night'), bg('forest', false), bg('cabin')],
    palettes: [['#13213a', '#14532d', '#3f2a14'], ['#1c1a33', '#166534', '#4b2e1a'], ['#25182e', '#15803d', '#3f2a14'], ['#0f2230', '#065f46', '#4b2e1a']],
  },
  electronic: {
    expressions: ['cool', 'starry', 'determined', 'grin', 'bliss', 'surprised'],
    items: ['synth', 'laser', 'mixer', 'headphones'],
    headwear: ['visor', 'shades', 'headphones'],
    backgrounds: [bg('synth-sun'), bg('neon-grid'), bg('neon-city')],
    palettes: [['#2a0b45', '#fb7185', '#f0abfc'], ['#1a0b3a', '#f59e0b', '#22d3ee'], ['#30103f', '#f472b6', '#a78bfa'], ['#0b1a3a', '#fb923c', '#34d399']],
  },
  pop: {
    expressions: ['grin', 'starry', 'wink', 'singing', 'happy', 'cheeky'],
    items: ['star-mic', 'balloon', 'mic', 'star'],
    headwear: ['bow', 'crown', 'shades'],
    backgrounds: [bg('confetti-burst', false), bg('hearts', false), bg('pink-spotlight')],
    palettes: [['#fbcfe8', '#f472b6', '#facc15'], ['#fde68a', '#fb7185', '#60a5fa'], ['#c7d2fe', '#f472b6', '#34d399'], ['#fecaca', '#a78bfa', '#facc15']],
  },
  games: {
    expressions: ['determined', 'starry', 'grin', 'surprised', 'cheeky', 'happy'],
    items: ['gamepad', 'pixel-heart', 'joystick', 'star'],
    headwear: ['pixel-cap', 'crown', 'headphones'],
    backgrounds: [bg('pixel-blocks'), bg('platformer', false), bg('arcade')],
    palettes: [['#111827', '#22c55e', '#4ade80'], ['#1e1b4b', '#f472b6', '#a78bfa'], ['#0c4a6e', '#facc15', '#38bdf8'], ['#1f2937', '#f97316', '#fb923c']],
  },
  neutral: {
    expressions: ['happy', 'grin', 'wink', 'bliss', 'cheeky', 'surprised'],
    items: ['parcel', 'note', 'star', 'plant'],
    headwear: ['cap', 'beanie', 'straw-hat'],
    backgrounds: [bg('depot', false), bg('parcel-shelf', false), bg('plain-sky', false)],
    palettes: [['#fde7c7', '#e8c99a', '#c8955a'], ['#dbeafe', '#c7b08a', '#c8955a'], ['#e7f5df', '#c9a978', '#b45309'], ['#f3e8ff', '#d6bd94', '#a0703a']],
  },
}

// What Lively's gesture does to Yu (§9.1 table). Cozy keeps Yu planted.
export type Gesture = 'bounce' | 'slow-sway' | 'float' | 'sway' | 'side-step' | 'nod' | 'headbang' | 'lean' | 'conduct' | 'hop' | 'tilt'

export interface AfterHours {
  expression: (typeof afterHoursExpressions)[number]
  costume: (typeof afterHoursCostumes)[number]
  background: (typeof afterHoursBackgrounds)[number]
  // Night-themed: Halloween adds its bats here (§9.1 "Seasons").
  night: boolean
  gesture: Gesture
  // Added to the theme's items where the theme lacks it (§9.1: Electronic's speaker, parcel, candy, coin, paper plane).
  item?: Item
}

/** Yu After Hours, one entry per theme (§9.1 table). */
export const afterHours: Record<Theme, AfterHours> = {
  electronic: { expression: 'smug-visor', costume: 'neon-cap', background: 'sunset-highway', night: true, gesture: 'bounce', item: 'speaker' },
  lofi: { expression: 'bashful', costume: 'knit-hood', background: 'rainy-cabin', night: true, gesture: 'slow-sway' },
  ambient: { expression: 'wonder', costume: 'bubble-helmet', background: 'ringed-planet', night: true, gesture: 'float', item: 'parcel' },
  jazz: { expression: 'heart-eyes', costume: 'feathered-fedora', background: 'moonlit-rooftop', night: true, gesture: 'sway' },
  house: { expression: 'open-laugh', costume: 'swept-quiff', background: 'mirrored-ballroom', night: true, gesture: 'side-step' },
  dnb: { expression: 'smirk', costume: 'racing-goggles', background: 'metro-tunnel', night: true, gesture: 'nod' },
  live: { expression: 'belting', costume: 'plumed-cap', background: 'big-top', night: true, gesture: 'bounce' },
  rock: { expression: 'crooked', costume: 'pink-mohawk', background: 'sunset-canyon', night: false, gesture: 'headbang' },
  hiphop: { expression: 'side-eye', costume: 'sideways-cap', background: 'roof-deck', night: false, gesture: 'lean' },
  classical: { expression: 'serene', costume: 'powdered-curls', background: 'opera-box', night: true, gesture: 'conduct' },
  folk: { expression: 'raised-brow', costume: 'ribbon-straw', background: 'lake-jetty', night: true, gesture: 'sway' },
  pop: { expression: 'kiss', costume: 'peppermint-bow', background: 'candy-rings', night: false, gesture: 'hop', item: 'candy' },
  games: { expression: 'diamond', costume: 'blocky-headset', background: 'night-platforms', night: true, gesture: 'hop', item: 'coin' },
  neutral: { expression: 'curious', costume: 'mail-cap', background: 'sorting-yard', night: false, gesture: 'tilt', item: 'paper-plane' },
}

// The original choices, then the After Hours ones, appended in draw order.
export const coverLibrary: Record<Theme, ThemeLibrary> = Object.fromEntries(
  themes.map((t) => {
    const base = baseLibrary[t]
    const ah = afterHours[t]
    const library: ThemeLibrary = {
      ...base,
      expressions: [...base.expressions, ah.expression],
      items: ah.item && !base.items.includes(ah.item) ? [...base.items, ah.item] : base.items,
      headwear: [...base.headwear, ah.costume],
      backgrounds: [...base.backgrounds, bg(ah.background, ah.night)],
    }
    return [t, library]
  }),
) as Record<Theme, ThemeLibrary>

export interface CoverInput {
  videoId: string
  title: string
  channel: string
  // Names of the routes whose addition succeeded.
  routes: readonly string[]
}

export interface Cover {
  theme: Theme
  pose: number
  expression: Expression
  item: Item
  headwear: Headwear
  // Index into the theme's backgrounds and palettes.
  background: number
  palette: number
}

const index = (rnd: () => number, n: number) => Math.min(n - 1, Math.floor(rnd() * n))

/**
 * One card, from its own inputs only (no neighbour depends on another, so the
 * Journey header shows exactly the postcard's art). Draws, in this fixed
 * order: the tie-break among top themes, pose, expression, theme item,
 * headwear (then the no-doubled-objects rule), background, palette.
 */
export function composeCover(input: CoverInput): Cover {
  const rnd = mulberry32(fnv1a32(input.videoId))
  const scores = scoreThemes(input.title, input.channel, input.routes)
  const top = Math.max(0, ...Object.values(scores))
  const candidates = themes.filter((t) => top > 0 && scores[t] === top)
  const tie = index(rnd, Math.max(1, candidates.length))
  const theme: Theme = candidates.length > 0 ? candidates[tie] : 'neutral'
  const lib = coverLibrary[theme]
  const pose = index(rnd, poses.length)
  const expression = lib.expressions[index(rnd, lib.expressions.length)]
  const item = lib.items[index(rnd, lib.items.length)]
  let hatIndex = index(rnd, lib.headwear.length)
  const shown = new Set([...objectsOf(item), ...objectsOf(expression)])
  for (let n = 0; n < lib.headwear.length && objectsOf(lib.headwear[hatIndex]).some((o) => shown.has(o)); n++) {
    hatIndex = (hatIndex + 1) % lib.headwear.length
  }
  const background = index(rnd, lib.backgrounds.length)
  const palette = index(rnd, lib.palettes.length)
  return { theme, pose, expression, item, headwear: lib.headwear[hatIndex], background, palette }
}
