// The sky behind Yu from the device's local time (Depot Board design §6.5).
// A fixed monthly light table for southern Norway (about 60° N).

export const skies = ['morning', 'day', 'dusk', 'night'] as const
export type Sky = (typeof skies)[number]

export interface SkyState {
  sky: Sky
  // June and July nights are pale twilight, not dark.
  lightNight: boolean
}

const hm = (s: string) => {
  const [h, m] = s.split(':').map(Number)
  return h * 60 + m
}

// [morning from, day from, dusk from, night from] per month, January first.
const table: ReadonlyArray<readonly [number, number, number, number]> = [
  ['08:15', '10:00', '14:30', '16:30'],
  ['07:00', '09:00', '16:00', '18:00'],
  ['05:45', '07:30', '17:15', '19:15'],
  ['05:30', '07:30', '19:15', '21:15'],
  ['04:00', '06:00', '20:30', '22:30'],
  ['03:00', '05:00', '21:45', '23:45'],
  ['03:30', '05:30', '21:30', '23:30'],
  ['04:45', '06:45', '20:00', '22:00'],
  ['06:00', '08:00', '18:30', '20:30'],
  ['07:00', '09:00', '17:00', '19:00'],
  ['07:00', '09:30', '15:00', '17:00'],
  ['08:15', '10:15', '14:15', '16:00'],
].map((row) => row.map(hm) as unknown as readonly [number, number, number, number])

export function skyForTime(date: Date): SkyState {
  const month = date.getMonth()
  const [morning, day, dusk, night] = table[month]
  const t = date.getHours() * 60 + date.getMinutes()
  let sky: Sky
  if (t >= night || t < morning) sky = 'night'
  else if (t >= dusk) sky = 'dusk'
  else if (t >= day) sky = 'day'
  else sky = 'morning'
  return { sky, lightNight: sky === 'night' && (month === 5 || month === 6) }
}

export const skyLabels: Record<Sky, string> = {
  morning: 'Morning',
  day: 'Day',
  dusk: 'Dusk',
  night: 'Night',
}
