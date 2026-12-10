import { Link, useLocation } from 'react-router-dom'
import { fuelPercent, useDepot } from '../yu/depot'
import { desktopItems, isCurrent, settingsItem } from './nav'

// Desktop (≥ 1024 px) top bar: logo, five items, fuel gauge and ⚙ (design §5).
export function TopBar() {
  const { pathname } = useLocation()
  const fuel = fuelPercent(useDepot())
  const settingsCurrent = isCurrent(settingsItem, pathname)
  return (
    <header className="top-bar">
      <Link to="/" className="top-bar__logo">
        <span className="top-bar__logo-mark" aria-hidden="true" />
        YuHaul
      </Link>
      <nav aria-label="Main navigation" style={{ flex: 1 }}>
        <ul className="top-bar__list">
          {desktopItems.map((item) => (
            <li key={item.path}>
              <Link to={item.path} className="top-bar__link" aria-current={isCurrent(item, pathname) ? 'page' : undefined}>
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {fuel !== null && <FuelGauge percent={fuel} />}
      <Link
        to={settingsItem.path}
        className="top-bar__settings"
        aria-label="Settings"
        aria-current={settingsCurrent ? 'page' : undefined}
      >
        <span aria-hidden="true">⚙</span>
      </Link>
    </header>
  )
}

export function FuelGauge({ percent }: { percent: number }) {
  return (
    <p className="fuel-gauge">
      <span className="fuel-gauge__bar" aria-hidden="true">
        <span className="fuel-gauge__fill" style={{ width: `${percent}%` }} />
      </span>
      Fuel · YouTube quota {percent} % left
    </p>
  )
}
