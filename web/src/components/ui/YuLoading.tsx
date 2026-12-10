import { useEffectiveMotion } from '../../yu/prefs'
import { Yu } from '../../yu/Yu'

// The loading state (Depot Board design §7): Yu small with the hauling
// animation, no bubble, and the page's existing "Loading …" text.
export function YuLoading({ children }: { children: string }) {
  const motion = useEffectiveMotion()
  return (
    <div className="empty-state yu-loading">
      <span className="yu-loading__yu" aria-hidden="true">
        <Yu mood="hauling" size={48} motion={motion} />
      </span>
      <span>{children}</span>
    </div>
  )
}
