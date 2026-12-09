// The Yu stage at the top of every main page (Depot Board design §7).
// The page h1 is a sibling of the stage, never inside it. The stage's only
// focusable elements are bubble reply buttons and Pause animation.
import { isWinterSolstice, outfitForDate, type Outfit } from '../../yu/calendar'
import { useDepot, useDepotAccountNeedsReconnect } from '../../yu/depot'
import { moodInputFromOverview, moodLabels, selectMood, type Mood } from '../../yu/mood'
import {
  effectiveMotion,
  setAnimationPaused,
  useAnimationPaused,
  useNow,
  usePrefersReducedMotion,
  useYuPrefs,
} from '../../yu/prefs'
import { skyForTime, type SkyState } from '../../yu/sky'
import { greeting, offlineBubble, withGreeting, type BubbleData } from '../../yu/speech'
import { Yu, type YuProp } from '../../yu/Yu'
import { YuScene } from '../../yu/YuScene'
import { Bubble } from './Bubble'

export interface YuStageProps {
  // The page's own mood. Without it the stage uses the depot state from the
  // layout; without either, Yu shows the Ready face and no mood words.
  mood?: Mood
  // A drawing-only face that claims no system state (the 404 page's confused
  // face). The mood label still comes from `mood` or the depot.
  face?: Mood
  bubbles?: BubbleData[]
  prop?: YuProp | null
  // Chatty greeting in front of the first bubble (default true).
  greet?: boolean
  // Wardrobe preview only: try an outfit or sky without saving anything.
  previewOutfit?: Outfit | null
  previewSky?: SkyState
  // Accessible name of the region (default "Yu's summary").
  label?: string
  // The page's main data request failed (§6.2 priority 1). Yu is Offline and
  // says only that: page bubbles and depot facts are left out, because the
  // page cannot back them. `onRetry` is the page's existing retry action.
  offline?: boolean
  onRetry?: () => void
}

export function YuStage({ mood, face, bubbles = [], prop = null, greet = true, previewOutfit, previewSky, label = "Yu's summary", offline = false, onRetry }: YuStageProps) {
  const prefs = useYuPrefs()
  const reduced = usePrefersReducedMotion()
  const paused = useAnimationPaused()
  const motion = effectiveMotion(prefs.motion, reduced, paused)
  const now = useNow()
  const depot = useDepot()

  const accountNeeds = useDepotAccountNeedsReconnect()
  // Without a page mood, the depot decides, including the account (§6.2).
  const depotMood: Mood | null = depot
    ? selectMood({ ...moodInputFromOverview(depot), accountNeedsReconnect: accountNeeds })
    : accountNeeds ? 'needs-you' : null
  const resolvedMood: Mood | null = offline ? 'offline' : mood ?? depotMood
  // When the account is why Yu needs you, say so first with its one action.
  const accountBubble: BubbleData[] =
    !offline && mood === undefined && accountNeeds
      ? [{ text: "YouTube isn't accepting my access. Can you reconnect me?", actions: [{ label: 'Reconnect', to: '/settings#youtube-account' }] }]
      : []
  const allBubbles = offline ? [offlineBubble(onRetry)] : [...accountBubble, ...bubbles]
  const outfit = previewOutfit !== undefined ? previewOutfit : prefs.seasonalOutfits ? outfitForDate(now) : null
  const sky: SkyState = previewSky ?? (prefs.timeOfDaySky ? skyForTime(now) : { sky: 'day', lightNight: false })
  const solstice = outfit !== null && isWinterSolstice(now)
  const night = sky.sky === 'night'
  const dark = night || sky.sky === 'dusk'

  const shown =
    greet && prefs.chattiness === 'chatty'
      ? withGreeting(allBubbles, 'chatty', greeting({ date: now, sky: sky.sky, outfit, solstice }))
      : allBubbles
  // Nothing to pause when the setting is Still or the system asks for reduced motion.
  const canPause = prefs.motion !== 'still' && !reduced

  return (
    <section className="yu-stage" aria-label={label} data-motion={motion}>
      <YuScene sky={sky} outfit={outfit} motion={motion} solstice={solstice} month={now.getMonth()} />
      <div className="yu-stage__yu">
        <Yu
          mood={offline ? 'offline' : face ?? resolvedMood ?? 'ready'}
          outfit={outfit}
          prop={prop}
          motion={motion}
          night={night}
          roofLights={outfit === 'christmas' && dark && motion !== 'still'}
          size={120}
        />
      </div>
      <div className="yu-stage__talk">
        <div className="yu-stage__top">
          <p className="yu-stage__label">{resolvedMood ? `Yu · ${moodLabels[resolvedMood]}` : 'Yu'}</p>
          {canPause && (
            <button type="button" className="yu-stage__pause" aria-pressed={paused} onClick={() => setAnimationPaused(!paused)}>
              {paused ? 'Play animation' : 'Pause animation'}
            </button>
          )}
        </div>
        {shown.length > 0 && (
          <div className="yu-stage__bubbles">
            {shown.slice(0, 2).map((b) => (
              <Bubble key={b.text} {...b} />
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
