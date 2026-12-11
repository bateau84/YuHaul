// Yu cover art themes (Depot Board design §9.1 "Theme rules"): a guess from
// the video's words, never stated as a fact. Adding a word or a theme is a
// library change, not a design change.

export const themes = [
  'jazz', 'lofi', 'house', 'ambient', 'dnb', 'live', 'rock', 'hiphop',
  'classical', 'folk', 'electronic', 'pop', 'games', 'neutral',
] as const
export type Theme = (typeof themes)[number]

export const themeKeywords: Record<Theme, readonly string[]> = {
  jazz: ['jazz', 'swing', 'bebop', 'soul', 'blues', 'sax', 'saxophone', 'trumpet', 'bossa nova', 'smooth'],
  lofi: ['lofi', 'lo fi', 'chill', 'chillhop', 'study', 'relax', 'relaxing', 'rain', 'rainy', 'cozy', 'sleep', 'calm', 'chill nation'],
  house: ['house', 'disco', 'party', 'dance', 'club', 'funk', 'groove', 'dj', 'nu disco'],
  ambient: ['ambient', 'space', 'stars', 'cosmic', 'drone', 'meditation', 'dream', 'ethereal', 'atmospheric', 'nebula'],
  dnb: ['drum and bass', 'drum n bass', 'dnb', 'd and b', 'jungle', 'liquid', 'neurofunk', 'breakbeat', '174 bpm', 'liquicity'],
  live: ['live', 'concert', 'tour', 'festival', 'unplugged', 'on stage'],
  rock: ['rock', 'metal', 'punk', 'grunge', 'guitar', 'riff', 'emo', 'hardcore'],
  hiphop: ['rap', 'hip hop', 'hiphop', 'trap', 'boom bap', 'freestyle', 'drill'],
  classical: ['classical', 'piano', 'orchestra', 'symphony', 'sonata', 'concerto', 'nocturne', 'violin', 'cello', 'chopin', 'mozart', 'bach', 'beethoven'],
  folk: ['folk', 'acoustic', 'country', 'bluegrass', 'campfire', 'banjo', 'singer songwriter'],
  electronic: ['electronic', 'synth', 'synthwave', 'techno', 'trance', 'edm', 'electro', 'retrowave', 'dubstep', 'vital edm'],
  pop: ['pop', 'hit', 'k pop', 'kpop', 'single'],
  games: ['game', 'gaming', 'chiptune', '8 bit', '8bit', 'ost', 'soundtrack', 'pixel'],
  neutral: [],
}

/**
 * Unicode NFKD, combining marks removed, lower case (toLowerCase is
 * locale-independent), "&" read as "and", every other character that is not
 * a letter or digit read as a space. Padded with spaces so keywords match
 * whole words: ` ${keyword} `.
 */
export function normalise(text: string): string {
  const words = text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
  return ` ${words.join(' ')} `
}

// Every keyword of every theme, longest (in words) first, so a field's words
// are claimed by the longest match: "chill nation" before "chill" (§9.1
// "Matching"). Built once.
const byLength: ReadonlyArray<{ theme: Theme; words: string[] }> = themes
  .flatMap((theme) => themeKeywords[theme].map((k) => ({ theme, words: k.split(' ') })))
  .sort((a, b) => b.words.length - a.words.length)

// The distinct keywords found per theme in one normalised field. Each word
// counts towards at most one keyword.
function hits(field: string): Map<Theme, number> {
  const words = field.trim().split(' ').filter(Boolean)
  const used = new Array<boolean>(words.length).fill(false)
  const out = new Map<Theme, number>()
  for (const { theme, words: kw } of byLength) {
    let found = false
    for (let i = 0; i + kw.length <= words.length; i++) {
      if (kw.every((w, j) => words[i + j] === w && !used[i + j])) {
        for (let j = 0; j < kw.length; j++) used[i + j] = true
        found = true
      }
    }
    if (found) out.set(theme, (out.get(theme) ?? 0) + 1)
  }
  return out
}

/** 3 points per distinct keyword in the title, 2 in each route name, 1 in the channel. Each text is normalised once. */
export function scoreThemes(title: string, channel: string, routes: readonly string[]): Partial<Record<Theme, number>> {
  const out: Partial<Record<Theme, number>> = {}
  const fields: Array<[string, number]> = [[title, 3], ...routes.map((r): [string, number] => [r, 2]), [channel, 1]]
  for (const [text, weight] of fields) {
    for (const [theme, n] of hits(normalise(text))) out[theme] = (out[theme] ?? 0) + weight * n
  }
  return out
}
