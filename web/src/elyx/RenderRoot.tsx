// Elyx render root (configured in package.json "elyx.root"; never imported by
// the app). Loads the app's global styles and gives router-dependent
// components (Link, useNavigate) a MemoryRouter, except for a component that
// brings its own router (DesignApp), since React Router forbids nesting one.
import { isValidElement, type ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import '../index.css'
import './renderer-compat.css'

function ownsRouter(node: ReactNode): boolean {
  return isValidElement(node) && typeof node.type === 'function' && (node.type as { ownsRouter?: boolean }).ownsRouter === true
}

export function RenderRoot({ children }: { children: ReactNode; contexts?: Record<string, string> }) {
  // A page (DesignApp) gets .elyx-page, drawn as index.css's body rule does
  // (renderer-compat.css); other components stay unwrapped and transparent.
  return ownsRouter(children) ? <div className="elyx-page">{children}</div> : <MemoryRouter>{children}</MemoryRouter>
}
