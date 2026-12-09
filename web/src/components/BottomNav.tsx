import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { BarChart3, LayoutDashboard, MoreHorizontal, PlayCircle, Route, Search, Settings } from 'lucide-react'
import { fuelPercent, useDepot } from '../yu/depot'
import { isCurrent, moreItems, phoneItems, type NavItem } from './nav'

const icons: Record<string, typeof Route> = {
  '/': LayoutDashboard,
  '/routes': Route,
  '/runs': PlayCircle,
  '/videos': Search,
  '/analytics': BarChart3,
  '/settings': Settings,
}

// Phone (< 1024 px) header with the fuel figure.
export function PhoneHeader() {
  const fuel = fuelPercent(useDepot())
  return (
    <header className="phone-header">
      <Link to="/" className="phone-header__logo">
        <span className="top-bar__logo-mark" aria-hidden="true" />
        YuHaul
      </Link>
      {fuel !== null && (
        <p className="phone-header__fuel">
          <span aria-hidden="true">⛽ {fuel} %</span>
          <span className="sr-only">YouTube quota: {fuel} % left</span>
        </p>
      )}
    </header>
  )
}

function Icon({ item, size }: { item: NavItem; size: number }) {
  const C = icons[item.path]
  return C ? <C size={size} aria-hidden="true" /> : null
}

// Phone bottom bar: Board, Routes, Hauls, Videos and More (Insights, Settings).
// More is a disclosure button; the sheet holds ordinary links.
export function BottomNav() {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const sheetId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const moreCurrent = moreItems.some((i) => isCurrent(i, pathname))

  // Close the sheet whenever the location changes.
  const [lastPath, setLastPath] = useState(pathname)
  if (lastPath !== pathname) {
    setLastPath(pathname)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      <nav className="bottom-nav" aria-label="Main navigation">
        <ul className="bottom-nav-list">
          {phoneItems.map((item) => (
            <li key={item.path}>
              <Link to={item.path} className="bottom-nav-link" aria-current={isCurrent(item, pathname) ? 'page' : undefined}>
                <Icon item={item} size={20} />
                {item.label}
              </Link>
            </li>
          ))}
          <li>
            <button
              ref={buttonRef}
              type="button"
              className="bottom-nav-link"
              aria-expanded={open}
              aria-controls={sheetId}
              data-current={moreCurrent ? 'true' : undefined}
              onClick={() => setOpen((v) => !v)}
            >
              <MoreHorizontal size={20} aria-hidden="true" />
              More
            </button>
          </li>
        </ul>
      </nav>
      <div id={sheetId} className="more-sheet" hidden={!open}>
        <ul className="more-sheet__list">
          {moreItems.map((item) => (
            <li key={item.path}>
              <Link
                to={item.path}
                className="more-sheet__link"
                aria-current={isCurrent(item, pathname) ? 'page' : undefined}
                onClick={() => setOpen(false)}
              >
                <Icon item={item} size={18} />
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  )
}
