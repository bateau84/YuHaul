// Shared Depot Board components (design §14). Styling lives in index.css
// under the ui-* classes and uses only the §10.2 tokens.
import { forwardRef, useId, useState, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useEffectiveMotion, type MotionLevel } from '../../yu/prefs'

export { Bubble } from './Bubble'
export { YuStage, type YuStageProps } from './YuStage'

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ')

// ---- Panel ---------------------------------------------------------------

export interface PanelProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title?: ReactNode
  // Heading level for the title; defaults to h2 (the page h1 is outside).
  headingLevel?: 2 | 3 | 4
  as?: 'section' | 'div'
  // A source label (BR-048) that sits in the heading row, after the heading.
  // Pass it (even as false) to keep the heading in that row while the label
  // comes and goes, so the heading element is never replaced.
  label?: ReactNode
}

export function Panel({ title, headingLevel = 2, as = 'section', className, label, children, ...rest }: PanelProps) {
  const Heading = `h${headingLevel}` as const
  const Tag = as
  const heading = title !== undefined && <Heading className="ui-panel__title">{title}</Heading>
  return (
    <Tag className={cx('ui-panel', className)} {...rest}>
      {label !== undefined ? <div className="source-row">{heading}{label}</div> : heading}
      {children}
    </Tag>
  )
}

// ---- Chip ----------------------------------------------------------------

export type ChipTone = 'ok' | 'warn' | 'bad' | 'neutral'

// A pill with a word on it; colour is never the only signal (design §11.2).
export function Chip({ tone = 'neutral', className, children, ...rest }: HTMLAttributes<HTMLSpanElement> & { tone?: ChipTone }) {
  return (
    <span className={cx('ui-chip', `ui-chip--${tone}`, className)} {...rest}>
      {children}
    </span>
  )
}

// ---- Button --------------------------------------------------------------

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  small?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', small, className, type = 'button', ...rest },
  ref,
) {
  return <button ref={ref} type={type} className={cx('ui-button', `ui-button--${variant}`, small && 'ui-button--small', className)} {...rest} />
})

export function ButtonLink({ variant = 'secondary', small, className, ...rest }: LinkProps & { variant?: ButtonVariant; small?: boolean }) {
  return <Link className={cx('ui-button', `ui-button--${variant}`, small && 'ui-button--small', className)} {...rest} />
}

// ---- Switch --------------------------------------------------------------

export interface SwitchProps {
  label: ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
  // Visible explanation under the label, also its accessible description.
  description?: ReactNode
  disabled?: boolean
  id?: string
}

// A labelled on/off switch: role="switch" with aria-checked. The off track
// uses ink-faint and the on track switch-on, both ≥ 3:1 on paper (§10.2).
export function Switch({ label, checked, onChange, description, disabled, id }: SwitchProps) {
  const auto = useId()
  const base = id ?? auto
  return (
    <div className="ui-switch">
      <button
        id={base}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={description ? `${base}-desc` : undefined}
        disabled={disabled}
        className="ui-switch__control"
        onClick={() => onChange(!checked)}
      >
        <span className="ui-switch__track" aria-hidden="true">
          <span className="ui-switch__thumb" />
        </span>
        <span className="ui-switch__label">{label}</span>
      </button>
      {description && (
        <p id={`${base}-desc`} className="ui-switch__desc">
          {description}
        </p>
      )}
    </div>
  )
}

// ---- SegmentedControl ------------------------------------------------------

export interface SegmentOption<T extends string> {
  value: T
  label: ReactNode
  // One line under the label, read as the option's description.
  description?: string
}

export interface SegmentedControlProps<T extends string> {
  legend: ReactNode
  options: ReadonlyArray<SegmentOption<T>>
  value: T
  onChange: (value: T) => void
  name?: string
  // A note shown under the options and used as the group's description.
  note?: ReactNode
}

// A radio group drawn as segments: native radios give arrow-key movement and
// radio-group semantics for free.
export function SegmentedControl<T extends string>({ legend, options, value, onChange, name, note }: SegmentedControlProps<T>) {
  const auto = useId()
  const group = name ?? auto
  const noteId = `${auto}-note`
  const described = options.some((o) => o.description)
  return (
    <fieldset className="ui-segmented" aria-describedby={note ? noteId : undefined}>
      <legend className="ui-segmented__legend">{legend}</legend>
      <div className={`ui-segmented__options${described ? ' ui-segmented__options--described' : ''}`}>
        {options.map((o) => (
          <label key={o.value} className="ui-segmented__option">
            <input
              type="radio"
              name={group}
              value={o.value}
              checked={o.value === value}
              onChange={() => onChange(o.value)}
              // The label alone names the option; the description line describes it.
              aria-labelledby={o.description ? `${auto}-${o.value}-label` : undefined}
              aria-describedby={o.description ? `${auto}-${o.value}-desc` : undefined}
            />
            <span id={`${auto}-${o.value}-label`}>{o.label}</span>
            {o.description && <span id={`${auto}-${o.value}-desc`} className="ui-segmented__desc">{o.description}</span>}
          </label>
        ))}
      </div>
      {note && <p id={noteId} className="ui-segmented__note">{note}</p>}
    </fieldset>
  )
}

// ---- Board ----------------------------------------------------------------

export interface BoardProps {
  caption: ReactNode
  columns: ReadonlyArray<ReactNode>
  header?: ReactNode
  // One line under the header, inside the panel (the Board's Next haul).
  subheader?: ReactNode
  children: ReactNode
  className?: string
}

// The departures board: a semantic table on the dark board surface.
export function Board({ caption, columns, header, subheader, children, className }: BoardProps) {
  return (
    <div className={cx('ui-board', className)}>
      {header && <div className="ui-board__header">{header}</div>}
      {subheader && <div className="ui-board__subheader">{subheader}</div>}
      {/* Explicit roles keep the table semantics when the phone layout
          (§11.10) changes the display of rows and cells. */}
      <table className="ui-board__table" role="table">
        <caption className="ui-board__caption">{caption}</caption>
        <thead role="rowgroup">
          <tr role="row">
            {columns.map((c, i) => (
              <th key={i} scope="col" role="columnheader">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">{children}</tbody>
      </table>
    </div>
  )
}

export type BoardStatusTone = 'ok' | 'warn' | 'bad' | 'muted'

export interface BoardRowProps {
  cells: ReadonlyArray<ReactNode>
  // The first cell is the row header.
  dimmed?: boolean
  separator?: boolean
}

export function BoardRow({ cells, dimmed, separator }: BoardRowProps) {
  const [head, ...rest] = cells
  return (
    <tr role="row" className={cx('ui-board__row', dimmed && 'ui-board__row--dimmed', separator && 'ui-board__row--separator')}>
      <th scope="row" role="rowheader">{head}</th>
      {rest.map((c, i) => (
        <td key={i} role="cell">{c}</td>
      ))}
    </tr>
  )
}

// Status text on the board always carries a symbol and words.
export function BoardStatus({ tone, children }: { tone: BoardStatusTone; children: ReactNode }) {
  return <span className={`ui-board__status ui-board__status--${tone}`}>{children}</span>
}

// A board number that flips once each time its value changes (§8). No flip
// on first render, and none under Still (which reduced motion and Pause force).
export function FlipNumber({ value, motion }: { value: string; motion: MotionLevel }) {
  const [seen, setSeen] = useState({ value, flips: 0 })
  if (seen.value !== value) setSeen({ value, flips: seen.flips + 1 })
  const flip = motion !== 'still' && seen.flips > 0
  // A new key restarts the one-shot animation for every changed value.
  return (
    <span key={seen.flips} className={cx('ui-flip', flip && 'ui-flip--flip')}>
      {value}
    </span>
  )
}

// ---- CountStrip -------------------------------------------------------------

export interface CountItem {
  label: string
  // null: unknown. Unknown reads "Unknown", never 0.
  value: number | null
  // Accepted wording for an unknown value where it differs (for example "—").
  unknownText?: string
}

export function CountStrip({ items, label }: { items: ReadonlyArray<CountItem>; label?: string }) {
  return (
    <dl className="ui-count-strip" aria-label={label}>
      {items.map((it) => (
        <div key={it.label} className="ui-count-strip__item">
          <dt>{it.label}</dt>
          <dd>{it.value === null ? (it.unknownText ?? 'Unknown') : it.value}</dd>
        </div>
      ))}
    </dl>
  )
}

// ---- Journey ----------------------------------------------------------------

export type JourneyStopKind =
  | 'picked-up'
  | 'matched'
  | 'no-match'
  | 'no-entry'
  | 'skipped'
  | 'waiting'
  | 'continued'
  | 'end'

export function Journey({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <ol className="ui-journey" aria-label={label}>
      {children}
    </ol>
  )
}

export interface JourneyStopProps {
  kind: JourneyStopKind
  heading: ReactNode
  children?: ReactNode
}

// One stop on the road: a list item with an h2. The line and dot are decorative.
export function JourneyStop({ kind, heading, children }: JourneyStopProps) {
  return (
    <li className={`ui-journey__stop ui-journey__stop--${kind}`}>
      <span className="ui-journey__dot" aria-hidden="true" />
      <h2 className="ui-journey__heading">{heading}</h2>
      {children && <div className="ui-journey__evidence">{children}</div>}
    </li>
  )
}

// ---- BusySpinner ---------------------------------------------------------
// The one busy indicator (design §8, SC-103). It rotates only when the
// effective motion is not Still (reduced motion and Pause force Still); the
// CSS also guards the rotation with prefers-reduced-motion. Decorative: the
// caller's visible text says what is busy.
export function BusySpinner({ size = 16 }: { size?: number }) {
  const motion = useEffectiveMotion()
  return <Loader2 size={size} className={motion === 'still' ? undefined : 'spinner'} aria-hidden="true" />
}
