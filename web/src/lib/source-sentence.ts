// Popover wording for the YouTube source label (BR-048; admin design,
// "YouTube Attribution — Source Label and Watch on YouTube").

/**
 * The popover's first sentence for the kinds of YouTube data a section shows,
 * in the design's order, e.g. "Titles, channel names and durations come from
 * YouTube.". Null when the section shows none, so it gets no label.
 */
export function sourceSentence(kinds: { titles?: boolean; channelNames?: boolean; durations?: boolean; playlistNames?: boolean }): string | null {
  const words = [
    kinds.titles && 'titles',
    kinds.channelNames && 'channel names',
    kinds.durations && 'durations',
    kinds.playlistNames && 'playlist names',
  ].filter((w): w is string => !!w)
  if (words.length === 0) return null
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
  return `${list[0].toUpperCase()}${list.slice(1)} come from YouTube.`
}
