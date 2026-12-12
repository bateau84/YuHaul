// The Yu stage at the top of every main page (Depot Board design §7).
// The page h1 is a sibling of the stage, never inside it. The stage's only
// focusable elements are bubble reply buttons and Pause animation.
import { isWinterSolstice, stageOutfitForDate, type Outfit } from '../../yu/calendar'
import { useDepot, useDepotAccountNeed } from '../../yu/depot'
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
import { accountBubble, boardBubbles, clockTime, greeting, offlineBubble, scheduleBubble, withGreeting, type BubbleData } from '../../yu/speech'
import { scheduleNeedsYou } from '../../lib/schedule'
import { Yu, type YuProp } from '../../yu/Yu'
import { YuScene } from '../../yu/YuScene'
import { Reindeer } from '../../yu/Reindeer'
import { useFlourish } from '../../yu/flourish'
import { setPiecesFor, stageZoneVars } from '../../yu/stageLayout'
import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { Bubble } from './Bubble'
import type { Overview } from '../../api/overview'
import type { AccountNeed } from '../../yu/board'

export interface YuStageProps {
  // The page's own mood. Without it the stage uses the depot state from the
  // layout; without either, Yu shows the Ready face and no mood words.
  mood?: Mood
  // A drawing-only face that claims no system state (the 404 page's confused
  // face). The mood label still comes from `mood` or the depot.
  face?: Mood
  bubbles?: BubbleData[]
  // With a page mood: the bubble that explains that mood (Settings' account
  // problem). It leads like a depot mood's sentence: first on desktop, hidden
  // on phones where the page bubble wins, and its action becomes the phone
  // mood-label link (§7).
  moodLead?: BubbleData[]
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
  // The page's own bubbles already state the error count (the Errors page), so
  // a "needs you" for errors adds no lead bubble.
  speaksForErrors?: boolean
  // A haul's own page or one of its journeys (§7, decision by General): Yu
  // describes that haul, so another haul on the road elsewhere neither makes
  // Yu "hauling" nor adds its bubble here. Needs you, stuck and offline (and
  // out of fuel, which is system state) still apply.
  ownHaulPage?: boolean
  // The haul this page is about is saved as failed (§6.2 "Where Ill applies"):
  // a failed haul's detail and Journeys, and the Hauls list while its latest
  // haul failed. Other pages never set it.
  haulFailed?: boolean
  // While Yu is Ill: a bubble that leads like a depot mood's sentence (the
  // Journey's "This video is from haul {id}, which failed."). Phones drop it.
  illLead?: BubbleData[]
}

export function YuStage({ mood, face, bubbles = [], moodLead, prop = null, greet = true, previewOutfit, previewSky, label = "Yu's summary", offline = false, onRetry, speaksForErrors = false, ownHaulPage = false, haulFailed = false, illLead }: YuStageProps) {
  const prefs = useYuPrefs()
  const reduced = usePrefersReducedMotion()
  const paused = useAnimationPaused()
  const motion = effectiveMotion(prefs.motion, reduced, paused)
  const now = useNow()
  const depot = useDepot()

  const account = useDepotAccountNeed()
  // Without a page mood, the depot decides, including the account (§6.2).
  const depotMood: Mood | null = depot
    ? selectMood({
        ...moodInputFromOverview(depot),
        accountNeedsYou: account !== null,
        ...(ownHaulPage ? { productionRunExecuting: false } : {}),
        haulFailed,
      })
    : account ? 'needs-you' : haulFailed ? 'ill' : null
  const resolvedMood: Mood | null = offline ? 'offline' : mood ?? depotMood
  // A depot mood that is not calm leads with its Board sentence (§6.3), so the
  // first bubble always says why Yu looks the way it does.
  const lead: BubbleData[] = offline ? [] : mood !== undefined ? moodLead ?? [] : depotMood === 'ill' ? illLead ?? [] : depotLead(depotMood, depot, account, speaksForErrors)
  const allBubbles = offline ? [offlineBubble(onRetry)] : [...lead, ...bubbles]
  // On phones the stage shows one bubble and the page's own bubble wins
  // (§7). Needs you, stuck and offline then make the mood label a link (or
  // the retry button) to where the mood is resolved: the lead's own action.
  const labelAction =
    resolvedMood === 'needs-you' || resolvedMood === 'stuck' || resolvedMood === 'offline'
      ? allBubbles.length > 0 && (offline || lead.length > 0) ? allBubbles[0].actions?.[0] : undefined
      : undefined
  const stageOutfit = stageOutfitForDate(now, prefs.seasonalOutfits, previewOutfit)
  const outfit = stageOutfit === 'santa' ? 'christmas' : stageOutfit
  const sky: SkyState = previewSky ?? (prefs.timeOfDaySky ? skyForTime(now) : { sky: 'day', lightNight: false })
  const solstice = outfit !== null && isWinterSolstice(now)
  const night = sky.sky === 'night'
  const dark = night || sky.sky === 'dusk'

  // No greeting in front of a failure: "Still up?" before it reads wrong (§6.3).
  const shown =
    greet && prefs.chattiness === 'chatty' && resolvedMood !== 'ill'
      ? withGreeting(allBubbles, 'chatty', greeting({ date: now, sky: sky.sky, outfit, solstice }))
      : allBubbles
  // Nothing to pause when the setting is Still or the system asks for reduced motion.
  const canPause = prefs.motion !== 'still' && !reduced
  const drawnMood: Mood = offline ? 'offline' : face ?? resolvedMood ?? 'ready'
  // No flourish while focus is inside the stage (§8 limits).
  const [focusInside, setFocusInside] = useState(false)
  const flourish = useFlourish(drawnMood, motion, focusInside, prop === 'workshop')
  const hasSetPiece = setPiecesFor(outfit, sky, solstice).length > 0

  return (
    <section
      className={`yu-stage${hasSetPiece ? ' yu-stage--slot' : ''}${stageOutfit === 'santa' ? ' yu-stage--santa' : ''}`}
      style={stageZoneVars}
      aria-label={label}
      data-motion={motion}
      onFocus={() => setFocusInside(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocusInside(false)
      }}
    >
      <YuScene sky={sky} outfit={outfit} motion={motion} solstice={solstice} month={now.getMonth()} />
      <div className="yu-stage__pair">
        <div className="yu-stage__yu">
          <Yu
            mood={drawnMood}
            flourish={flourish}
            outfit={stageOutfit}
            prop={prop}
            motion={motion}
            sky={sky}
            roofLights={outfit === 'christmas' && dark && motion !== 'still'}
            size={120}
          />
        </div>
        {stageOutfit === 'santa' && (
          <div className="yu-stage__reindeer" data-santa-reindeer aria-hidden="true">
            <Reindeer pose={drawnMood === 'hauling' ? 'hauling' : 'parked'} look={prefs.look} />
          </div>
        )}
      </div>
      <div className="yu-stage__talk">
        <div className="yu-stage__top">
          <p className={`yu-stage__label${labelAction ? ' yu-stage__label--desktop' : ''}`}>{resolvedMood ? `Yu · ${moodLabels[resolvedMood]}` : 'Yu'}</p>
          {labelAction && resolvedMood && (labelAction.to ? (
            <Link className="yu-stage__label yu-stage__label--phone" to={labelAction.to}>
              Yu · {moodLabels[resolvedMood]}{' '}<span className="sr-only">({labelAction.label})</span>
            </Link>
          ) : (
            <button type="button" className="yu-stage__label yu-stage__label--phone" onClick={labelAction.onClick}>
              Yu · {moodLabels[resolvedMood]}{' '}<span className="sr-only">({labelAction.label})</span>
            </button>
          ))}
          {canPause && <PauseToggle paused={paused} />}
        </div>
        {shown.length > 0 && (
          <div className={`yu-stage__bubbles${lead.length > 0 && bubbles.length > 0 ? ' yu-stage__bubbles--paged' : ''}`}>
            {shown.slice(0, 2).map((b, i) => (
              <Bubble key={b.text} {...b} className={i < lead.length ? 'yu-stage__lead' : undefined} />
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

function depotLead(mood: Mood | null, depot: Overview | null, account: AccountNeed | null, speaksForErrors: boolean): BubbleData[] {
  if (mood === 'needs-you') {
    if (account) return [accountBubble(account)]
    if (depot && scheduleNeedsYou(depot.schedule_status)) return [scheduleBubble(depot.schedule_status!)]
    return speaksForErrors ? [] : boardBubbles('needs-you', { errorCount: depot?.error_count })
  }
  if (!depot || (mood !== 'stuck' && mood !== 'hauling' && mood !== 'out-of-fuel')) return []
  return boardBubbles(mood, {
    runId: depot.last_run?.id,
    deferredCount: depot.deferred_count,
    quotaResetTime: clockTime(depot.quota.reset_at),
  })
}

// Pause animation (§8, decision by General): a small icon toggle with one
// stable name; aria-pressed says whether it is paused. The tooltip repeats the
// name visibly on hover and keyboard focus. While it can show, Escape anywhere
// hides it until the pointer and focus have left (WCAG 1.4.13): a hovered
// tooltip must be dismissable without moving focus to the button.
function PauseToggle({ paused }: { paused: boolean }) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [tipDismissed, setTipDismissed] = useState(false)
  const tipCanShow = hovered || focused
  useEffect(() => {
    if (!tipCanShow) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTipDismissed(true)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [tipCanShow])
  const leave = (still: boolean) => {
    if (!still) setTipDismissed(false)
  }
  const Icon = paused ? Play : Pause
  return (
    <button
      type="button"
      className="yu-stage__pause"
      aria-label="Pause animation"
      aria-pressed={paused}
      data-tip={tipDismissed ? 'dismissed' : undefined}
      onClick={() => setAnimationPaused(!paused)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => { setHovered(false); leave(focused) }}
      onFocus={() => setFocused(true)}
      onBlur={() => { setFocused(false); leave(hovered) }}
    >
      <Icon aria-hidden="true" data-icon={paused ? 'play' : 'pause'} size={14} strokeWidth={2.5} />
      <span className="yu-stage__tip" aria-hidden="true">Pause animation</span>
    </button>
  )
}
