import { useEffect, useState } from 'react'
import { markProudShown, proudNotYetShown } from './mood'

interface RunLike {
  id: number
  status: string
  run_type: string
  videos_accepted: number
}

// The Board's proud decision (design §6.2): the latest finished production
// haul delivered ≥ 1 video and this browser has not shown it as proud yet.
// The haul is remembered as shown at once; the mood lasts until the Board
// unmounts, so it does not repeat on the next visit.
export function useProud(run: RunLike | null | undefined): boolean {
  const eligibleId =
    run &&
    run.status !== 'running' &&
    (run.run_type === 'scheduled' || run.run_type === 'manual') &&
    run.videos_accepted > 0
      ? run.id
      : null
  const [decidedFor, setDecidedFor] = useState<number | null>(null)
  const [proudId, setProudId] = useState<number | null>(null)
  if (eligibleId !== null && eligibleId !== decidedFor) {
    setDecidedFor(eligibleId)
    setProudId(proudNotYetShown(eligibleId) ? eligibleId : null)
  }
  useEffect(() => {
    if (proudId !== null) markProudShown(proudId)
  }, [proudId])
  return proudId !== null && proudId === eligibleId
}
