import type React from 'react'
import { Link } from 'react-router-dom'
import type { BubbleData } from '../../yu/speech'

// One of Yu's speech bubbles. Plain text, never a live region (design §6.3):
// the views announce their own status changes. At most two reply buttons.
export function Bubble({ text, actions, className }: BubbleData & { className?: string }) {
  return (
    <div className={className ? `ui-bubble ${className}` : 'ui-bubble'}>
      <p className="ui-bubble__text">{text}</p>
      {actions && actions.length > 0 && (
        <div className="ui-bubble__actions">
          {actions.slice(0, 2).map((a) =>
            a.href ? (
              <a key={a.label} href={a.href} className="ui-button ui-button--secondary ui-button--small" onClick={(e) => followInPage(e, a.href!)}>
                {a.label}
              </a>
            ) : a.to ? (
              <Link key={a.label} to={a.to} className="ui-button ui-button--secondary ui-button--small">
                {a.label}
              </Link>
            ) : (
              <button key={a.label} type="button" className="ui-button ui-button--secondary ui-button--small" onClick={a.onClick}>
                {a.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  )
}

// An in-page link moves focus to its target (WCAG 2.4.3), not only the view.
function followInPage(e: React.MouseEvent<HTMLAnchorElement>, href: string) {
  const target = document.getElementById(href.slice(1))
  if (!target) return
  e.preventDefault()
  target.focus()
  target.scrollIntoView?.({ block: 'start' })
}
