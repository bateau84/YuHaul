import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Trash2, Plus, GripVertical, ArrowUp, ArrowDown, Loader2, AlertCircle, Copy, X } from 'lucide-react'
import { DeleteConfirmDialog } from './DeleteConfirmDialog'
import { ConfirmDialog } from './ConfirmDialog'
import { Button, Chip, Panel, SegmentedControl, Switch } from './ui'
import { ModalDialog } from './ModalDialog'
import { listPlaylists } from '../api/client'
import { blankRoute, normalizeRoute, routeLabel } from '../lib/route'
import type { Route, RouteCondition, RouteAction, RouteActionType, Composition, ConditionField, ConditionOperator, ExclusionType, Playlist } from '../types'

// BR-004 AC8: v1 supports exactly one action type. The selector exists so the
// user sees and can confirm the action type; unsupported types cannot be chosen
// and a route whose action carries one cannot be saved.
const actionTypeOptions: { value: RouteActionType; label: string }[] = [
  { value: 'add_to_playlist', label: 'Add to playlist' },
]

function isSupportedActionType(value: string): value is RouteActionType {
  return actionTypeOptions.some((o) => o.value === value)
}

const fields: { value: ConditionField; label: string }[] = [
  { value: 'title', label: 'Title' },
  { value: 'channel_id', label: 'Channel ID' },
  { value: 'channel_name', label: 'Channel name' },
  { value: 'description', label: 'Description' },
  { value: 'duration_seconds', label: 'Duration (seconds)' },
]

const textOperators: { value: ConditionOperator; label: string }[] = [
  { value: 'contains', label: 'contains' },
  { value: 'equals', label: 'equals' },
  { value: 'starts_with', label: 'starts with' },
  { value: 'ends_with', label: 'ends with' },
  { value: 'matches_regex', label: 'matches regex' },
]

const numericOperators: { value: ConditionOperator; label: string }[] = [
  { value: 'equals', label: 'equals' },
  { value: 'greater_than', label: 'greater than' },
  { value: 'less_than', label: 'less than' },
  { value: 'between', label: 'between' },
]

function operatorsForField(field: ConditionField) {
  return field === 'duration_seconds' ? numericOperators : textOperators
}

function formatMetadataTimestamp(iso: string): string {
  return iso ? new Date(iso).toLocaleString() : '—'
}

interface RouteEditorProps {
  route?: Route
  onSave: (route: Route) => void
  onCancel: () => void
  onDelete?: () => void
  /**
   * Starts a test drive (dry run) with this sheet's current, unsaved form.
   * Rejects with an error to show; the form is kept either way.
   */
  onTestDrive?: (form: Route) => Promise<void>
  /** Unsaved edits to restore (for example after a test drive). */
  draft?: Route
  /** The save button's label: "Save sheet" on the delivery sheet; Backtest's draft editor keeps "Save route". */
  saveLabel?: string
}

export function RouteEditor({ route, onSave, onCancel, onDelete, onTestDrive, draft, saveLabel = 'Save sheet' }: RouteEditorProps) {
  const [form, setForm] = useState<Route>(() =>
    draft ? normalizeRoute(draft) : route ? normalizeRoute(route) : blankRoute()
  )
  const [showTestDriveDialog, setShowTestDriveDialog] = useState(false)
  const [testDriving, setTestDriving] = useState(false)
  const [testDriveError, setTestDriveError] = useState<string | null>(null)
  const [initialForm] = useState(() => JSON.parse(JSON.stringify(route ? normalizeRoute(route) : blankRoute())))
  const isDirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(initialForm), [form, initialForm])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [showDiscardDialog, setShowDiscardDialog] = useState(false)
  const [copyStatus, setCopyStatus] = useState<'copied' | 'failed' | null>(null)
  const keepEditingRef = useRef<HTMLButtonElement>(null)
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const [playlistsLoading, setPlaylistsLoading] = useState(true)
  const [playlistsError, setPlaylistsError] = useState<string | null>(null)

  const loadPlaylists = useCallback(async () => {
    setPlaylistsLoading(true)
    setPlaylistsError(null)
    try {
      const data = await listPlaylists()
      setPlaylists(data)
    } catch (err) {
      setPlaylistsError(err instanceof Error ? err.message : 'Failed to load playlists')
    } finally {
      setPlaylistsLoading(false)
    }
  }, [])

  /* eslint-disable react/set-state-in-effect */
  useEffect(() => {
    loadPlaylists()
  }, [loadPlaylists])
  /* eslint-enable react/set-state-in-effect */

  useEffect(() => {
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (!isDirty) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [isDirty])

  function handleCancel() {
    if (isDirty) {
      setShowDiscardDialog(true)
      return
    }
    onCancel()
  }

  function validate(): boolean {
    const next: Record<string, string> = {}
    const nameTrimmed = form.name.trim()
    // BR-003 AC10 (amended) / design amendment: names need not be unique —
    // identity is the UUID, so only non-empty and length are validated.
    if (!nameTrimmed) {
      next.name = 'Truck name is required'
    } else if (nameTrimmed.length > 100) {
      next.name = 'Truck name must be 100 characters or fewer'
    }

    if (form.conditions.length === 0) {
      next.conditions = 'Add at least one condition'
    } else {
      form.conditions.forEach((c, i) => {
        if (!c.field) next[`condition-${i}-field`] = 'Select a field'
        if (!c.operator) next[`condition-${i}-operator`] = 'Select an operator'
        if (!c.value.trim()) {
          next[`condition-${i}-value`] = 'Enter a value'
        } else if (c.operator === 'between') {
          const parts = c.value.split(',')
          if (parts.length !== 2 || parts.some((p) => p.trim() === '' || Number.isNaN(Number(p.trim())))) {
            next[`condition-${i}-value`] = 'Enter two numbers separated by a comma'
          }
        } else if (c.field === 'duration_seconds') {
          const num = Number(c.value.trim())
          if (Number.isNaN(num)) {
            next[`condition-${i}-value`] = 'Enter a number'
          } else if (num < 0) {
            next[`condition-${i}-value`] = 'Enter a non-negative number'
          }
        }
      })
    }

    if (form.actions.length === 0) {
      next.actions = 'Add at least one action'
    } else {
      form.actions.forEach((a, i) => {
        if (!isSupportedActionType(a.action_type)) next[`action-${i}-type`] = 'Select a supported action type'
        if (!a.target_playlist_id.trim()) next[`action-${i}-playlist`] = 'Select a playlist'
      })
    }

    const minDuration = form.exclusions.find((e) => e.exclusion_type === 'duration_min')?.exclusion_value
    const maxDuration = form.exclusions.find((e) => e.exclusion_type === 'duration_max')?.exclusion_value
    if (minDuration && maxDuration && Number(minDuration) > Number(maxDuration)) {
      next.duration = 'Minimum duration must be less than or equal to maximum'
    }

    setErrors(next)
    return Object.keys(next).length === 0
  }

  useEffect(() => {
    const keys = Object.keys(errors)
    if (keys.length === 0) return
    const first = keys[0]
    const el = document.getElementById(
      first === 'name'
        ? 'route-name'
        : first === 'conditions'
          ? 'add-condition'
          : first === 'actions'
            ? 'add-action'
            : first === 'duration'
              ? 'duration-min'
              : first
    )
    // For between-operator value errors the rendered inputs use a `-min`
    // suffix; focus the minimum input so the error is announced.
    if (el == null) {
      const betweenMatch = /^condition-(\d+)-value$/.exec(first)
      if (betweenMatch) {
        const betweenInput = document.getElementById(`condition-${betweenMatch[1]}-value-min`)
        betweenInput?.focus()
        return
      }
    }
    el?.focus()
  }, [errors])

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!validate()) return
    onSave(form)
  }

  function requestTestDrive() {
    setTestDriveError(null)
    // A test drive sends this sheet to the server, so it must be a valid route.
    if (!validate()) return
    setShowTestDriveDialog(true)
  }

  async function confirmTestDrive() {
    setShowTestDriveDialog(false)
    if (!onTestDrive) return
    setTestDriving(true)
    try {
      await onTestDrive(form)
    } catch (err) {
      setTestDriveError(err instanceof Error ? err.message : 'Could not start the test drive')
    } finally {
      setTestDriving(false)
    }
  }

  async function copyRouteId() {
    try {
      await navigator.clipboard.writeText(form.id)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('failed')
    }
  }

  function normalizeConditionValue(field: ConditionField, operator: ConditionOperator, currentValue: string): string {
    if (operator === 'between') {
      const parts = currentValue.split(',')
      if (parts.length === 2) return currentValue
      return currentValue.includes(',') ? currentValue : `${currentValue},`
    }
    // Leaving the between operator can leave a trailing comma (e.g. "180,").
    // For numeric fields, keep only the first numeric segment.
    if (field === 'duration_seconds') {
      const first = currentValue.split(',')[0].trim()
      if (first !== '' && !Number.isNaN(Number(first))) return first
      return ''
    }
    return currentValue
  }

  function defaultOperatorForField(field: ConditionField): ConditionOperator {
    return field === 'duration_seconds' ? 'greater_than' : 'contains'
  }

  function updateCondition(index: number, patch: Partial<RouteCondition>) {
    setForm((f) => {
      const conditions = [...f.conditions]
      const current = conditions[index]
      const next = { ...current, ...patch }

      if (patch.field && patch.field !== current.field) {
        const valid = operatorsForField(patch.field).map((o) => o.value)
        if (!valid.includes(next.operator)) {
          next.operator = defaultOperatorForField(patch.field)
          next.value = ''
        }
      }

      if (patch.operator && patch.operator !== current.operator) {
        next.value = normalizeConditionValue(current.field, patch.operator, current.value)
      }

      conditions[index] = next
      return { ...f, conditions }
    })
  }

  function updateBetweenValue(index: number, part: 'min' | 'max', value: string) {
    setForm((f) => {
      const conditions = [...f.conditions]
      const current = conditions[index]
      const parts = current.value.split(',')
      const min = part === 'min' ? value : parts[0] ?? ''
      const max = part === 'max' ? value : parts[1] ?? ''
      conditions[index] = { ...current, value: `${min},${max}` }
      return { ...f, conditions }
    })
  }

  function addCondition() {
    setForm((f) => ({
      ...f,
      conditions: [
        ...f.conditions,
        { condition_index: f.conditions.length, field: 'title', operator: 'contains', value: '' },
      ],
    }))
  }

  function removeCondition(index: number) {
    setForm((f) => ({
      ...f,
      conditions: f.conditions.filter((_, i) => i !== index).map((c, i) => ({ ...c, condition_index: i })),
    }))
  }

  function addAction() {
    setForm((f) => ({
      ...f,
      actions: [
        ...f.actions,
        { action_type: 'add_to_playlist', target_playlist_id: '', action_index: f.actions.length },
      ],
    }))
  }

  function updateAction(index: number, patch: Partial<RouteAction>) {
    setForm((f) => {
      const actions = [...f.actions]
      actions[index] = { ...actions[index], ...patch }
      return { ...f, actions }
    })
  }

  function removeAction(index: number) {
    setForm((f) => ({
      ...f,
      actions: f.actions.filter((_, i) => i !== index).map((a, i) => ({ ...a, action_index: i })),
    }))
  }

  function addExclusion(type: ExclusionType) {
    setForm((f) => ({
      ...f,
      exclusions: [...f.exclusions, { exclusion_type: type, exclusion_value: '' }],
    }))
  }

  function updateExclusion(index: number, value: string) {
    setForm((f) => {
      const exclusions = [...f.exclusions]
      exclusions[index] = { ...exclusions[index], exclusion_value: value }
      return { ...f, exclusions }
    })
  }

  function setDurationExclusion(type: 'duration_min' | 'duration_max', value: string) {
    setForm((f) => {
      const idx = f.exclusions.findIndex((ex) => ex.exclusion_type === type)
      if (idx >= 0) {
        const exclusions = [...f.exclusions]
        exclusions[idx] = { ...exclusions[idx], exclusion_value: value }
        return { ...f, exclusions }
      }
      if (!value) return f
      return { ...f, exclusions: [...f.exclusions, { exclusion_type: type, exclusion_value: value }] }
    })
  }

  function removeExclusion(index: number) {
    setForm((f) => ({ ...f, exclusions: f.exclusions.filter((_, i) => i !== index) }))
  }

  const exclusionTypes: { type: ExclusionType; label: string }[] = [
    { type: 'channel', label: 'Channels' },
    { type: 'video', label: 'Videos' },
    { type: 'title', label: 'Titles' },
    { type: 'word', label: 'Words' },
  ]

  function addExclusionFrom(type: ExclusionType, input: HTMLInputElement) {
    const value = input.value.trim()
    if (!value) return
    addExclusion(type)
    updateExclusion(form.exclusions.length, value)
    input.value = ''
  }

  return (
    <>
    <form onSubmit={submit} className="route-sheet">
      <Panel title="Truck" className="route-sheet__section">
        <label className="form-label" htmlFor="route-name">
          Truck name
        </label>
        <input
          id="route-name"
          className="form-input"
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          aria-invalid={!!errors.name}
          aria-describedby={errors.name ? 'route-name-error' : 'route-name-count'}
          aria-required="true"
          autoFocus
        />
        <div className="char-count" id="route-name-count" aria-live="polite">
          {form.name.length}/100 characters
        </div>
        {errors.name && (
          <div id="route-name-error" className="form-error" aria-live="polite">
            {errors.name}
          </div>
        )}

        <label className="form-label route-sheet__gap" htmlFor="route-description">
          Description
        </label>
        <input
          id="route-description"
          className="form-input"
          value={form.description}
          onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
        />

        <div className="route-sheet__switches">
          <Switch
            label="On the road"
            checked={form.is_enabled}
            onChange={(checked) => setForm((f) => ({ ...f, is_enabled: checked }))}
            description={form.is_enabled ? 'This route is tried in every haul.' : 'Parked: this route is skipped until you put it back on the road.'}
          />
          <Switch
            label="Last stop"
            checked={form.is_final}
            onChange={(checked) => setForm((f) => ({ ...f, is_final: checked }))}
            description="Later routes are skipped if this one adds it."
          />
        </div>

        <label className="form-label route-sheet__gap" htmlFor="route-order">
          Evaluation order
        </label>
        <input
          id="route-order"
          type="number"
          min={1}
          className="form-input route-sheet__order"
          value={form.evaluation_order || 1}
          onChange={(e) => setForm((f) => ({ ...f, evaluation_order: Number(e.target.value) }))}
        />

        {form.id && (
          <div className="route-sheet__meta">
            <span className="form-label">Route ID</span>
            <div className="route-sheet__row">
              <code className="route-sheet__id">{form.id}</code>
              <Button small onClick={copyRouteId} aria-label="Copy route ID">
                <Copy size={14} aria-hidden="true" /> Copy
              </Button>
            </div>
            <div aria-live="polite" className="route-sheet__copy-status">
              {copyStatus === 'copied' && <span className="route-sheet__ok">Route ID copied</span>}
              {copyStatus === 'failed' && <span className="form-error">Could not copy route ID</span>}
            </div>
            <p className="route-sheet__muted">
              Created {formatMetadataTimestamp(route?.created_at ?? '')} · Last modified{' '}
              {formatMetadataTimestamp(route?.updated_at ?? '')}
            </p>
          </div>
        )}
      </Panel>

      <Panel
        title={`Add a video when ${form.condition_composition === 'AND' ? 'ALL' : 'ANY'} of these are true`}
        className="route-sheet__section"
      >
        <SegmentedControl<Composition>
          legend="Condition composition"
          options={[
            { value: 'AND', label: 'All must be true (AND)' },
            { value: 'OR', label: 'Any may be true (OR)' },
          ]}
          value={form.condition_composition}
          onChange={(value) => setForm((f) => ({ ...f, condition_composition: value }))}
        />
        <ol className="route-sheet__conditions">
          {form.conditions.map((c, i) => (
            <li key={i} className="route-sheet__condition">
              <div className="route-sheet__condition-row">
                <div className="route-sheet__field">
                  <label className="form-label" htmlFor={`condition-${i}-field`}>
                    Field
                  </label>
                  <select
                    id={`condition-${i}-field`}
                    className="form-select"
                    value={c.field}
                    onChange={(e) => updateCondition(i, { field: e.target.value as ConditionField })}
                    aria-label={`Condition ${i + 1} field`}
                    aria-invalid={!!errors[`condition-${i}-field`]}
                    aria-describedby={errors[`condition-${i}-field`] ? `condition-${i}-field-error` : undefined}
                  >
                    {fields.map((f) => (
                      <option key={f.value} value={f.value}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="route-sheet__field">
                  <label className="form-label" htmlFor={`condition-${i}-operator`}>
                    Operator
                  </label>
                  <select
                    id={`condition-${i}-operator`}
                    className="form-select"
                    value={c.operator}
                    onChange={(e) => updateCondition(i, { operator: e.target.value as ConditionOperator })}
                    aria-label={`Condition ${i + 1} operator`}
                    aria-invalid={!!errors[`condition-${i}-operator`]}
                    aria-describedby={errors[`condition-${i}-operator`] ? `condition-${i}-operator-error` : undefined}
                  >
                    {operatorsForField(c.field).map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                {c.operator === 'between' ? (
                  <div className="route-sheet__field route-sheet__field--value">
                    <span className="form-label" aria-hidden="true">
                      Value
                    </span>
                    <div className="route-sheet__row">
                      <input
                        id={`condition-${i}-value-min`}
                        className="form-input"
                        type="number"
                        value={c.value.split(',')[0] ?? ''}
                        onChange={(e) => updateBetweenValue(i, 'min', e.target.value)}
                        placeholder="Min"
                        aria-label={`Condition ${i + 1} minimum value`}
                        aria-invalid={!!errors[`condition-${i}-value`]}
                        aria-describedby={errors[`condition-${i}-value`] ? `condition-${i}-value-error` : undefined}
                      />
                      <input
                        id={`condition-${i}-value-max`}
                        className="form-input"
                        type="number"
                        value={c.value.split(',')[1] ?? ''}
                        onChange={(e) => updateBetweenValue(i, 'max', e.target.value)}
                        placeholder="Max"
                        aria-label={`Condition ${i + 1} maximum value`}
                        aria-invalid={!!errors[`condition-${i}-value`]}
                        aria-describedby={errors[`condition-${i}-value`] ? `condition-${i}-value-error` : undefined}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="route-sheet__field route-sheet__field--value">
                    <label className="form-label" htmlFor={`condition-${i}-value`}>
                      Value
                    </label>
                    <input
                      id={`condition-${i}-value`}
                      className={c.operator === 'matches_regex' ? 'form-input route-sheet__mono' : 'form-input'}
                      type={c.field === 'duration_seconds' ? 'number' : 'text'}
                      min={c.field === 'duration_seconds' ? 0 : undefined}
                      value={c.value}
                      onChange={(e) => updateCondition(i, { value: e.target.value })}
                      placeholder="Value"
                      aria-label={`Condition ${i + 1} value`}
                      aria-invalid={!!errors[`condition-${i}-value`]}
                      aria-describedby={errors[`condition-${i}-value`] ? `condition-${i}-value-error` : undefined}
                    />
                  </div>
                )}
                <button type="button" className="icon-button route-sheet__remove" onClick={() => removeCondition(i)} aria-label={`Remove condition ${i + 1}`}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
              {(['field', 'operator', 'value'] as const).map((k) =>
                errors[`condition-${i}-${k}`] ? (
                  <div key={k} id={`condition-${i}-${k}-error`} className="form-error" aria-live="polite">
                    {errors[`condition-${i}-${k}`]}
                  </div>
                ) : null
              )}
            </li>
          ))}
        </ol>
        {errors.conditions && (
          <div id="conditions-error" className="form-error" aria-live="polite">
            {errors.conditions}
          </div>
        )}
        <Button id="add-condition" small onClick={addCondition}>
          <Plus size={16} aria-hidden="true" /> Add condition
        </Button>
      </Panel>

      <Panel title="Never add (this route's no-entry list)" className="route-sheet__section">
        <p className="route-sheet__muted">
          Excluded videos skip this route but remain eligible for other routes.
        </p>
        {exclusionTypes.map(({ type, label }) => {
          const items = form.exclusions
            .map((e, globalIdx) => ({ e, globalIdx }))
            .filter(({ e }) => e.exclusion_type === type)
          return (
            <div key={type} className="route-sheet__exclusion-group">
              <h3 className="route-sheet__subhead">{label}</h3>
              {items.length > 0 && (
                <ul className="route-sheet__chips">
                  {items.map(({ e, globalIdx }) => (
                    <li key={globalIdx}>
                      <Chip className="route-sheet__chip">
                        {e.exclusion_value}
                        <button
                          type="button"
                          className="route-sheet__chip-remove"
                          onClick={() => removeExclusion(globalIdx)}
                          aria-label={`Remove ${e.exclusion_value}`}
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </Chip>
                    </li>
                  ))}
                </ul>
              )}
              <div className="route-sheet__row">
                <input
                  id={`exclusion-${type}`}
                  className="form-input"
                  placeholder={`Add ${type} exclusion`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addExclusionFrom(type, e.currentTarget)
                    }
                  }}
                  aria-label={`Add ${type} exclusion`}
                />
                <Button
                  small
                  onClick={() => {
                    const input = document.getElementById(`exclusion-${type}`) as HTMLInputElement | null
                    if (input) addExclusionFrom(type, input)
                  }}
                >
                  Add
                </Button>
              </div>
            </div>
          )
        })}
        <div className="route-sheet__durations">
          <div>
            <label className="form-label" htmlFor="duration-min">Min duration (seconds)</label>
            <input
              id="duration-min"
              type="number"
              min={0}
              className="form-input"
              value={form.exclusions.find((e) => e.exclusion_type === 'duration_min')?.exclusion_value ?? ''}
              onChange={(e) => setDurationExclusion('duration_min', e.target.value)}
            />
          </div>
          <div>
            <label className="form-label" htmlFor="duration-max">Max duration (seconds)</label>
            <input
              id="duration-max"
              type="number"
              min={0}
              className="form-input"
              value={form.exclusions.find((e) => e.exclusion_type === 'duration_max')?.exclusion_value ?? ''}
              onChange={(e) => setDurationExclusion('duration_max', e.target.value)}
            />
          </div>
        </div>
        {errors.duration && <div className="form-error">{errors.duration}</div>}
      </Panel>

      <Panel title="Deliver to" className="route-sheet__section">
        {form.actions.map((a, i) => (
          <div key={i} className="route-sheet__action">
            <div className="route-sheet__action-row">
              <div>
                <label className="form-label" htmlFor={`action-${i}-type`}>
                  Action type
                </label>
                <select
                  id={`action-${i}-type`}
                  className="form-select"
                  value={isSupportedActionType(a.action_type) ? a.action_type : ''}
                  onChange={(e) => updateAction(i, { action_type: e.target.value as RouteActionType })}
                  aria-invalid={!!errors[`action-${i}-type`]}
                  aria-describedby={errors[`action-${i}-type`] ? `action-${i}-type-error` : undefined}
                >
                  {!isSupportedActionType(a.action_type) && <option value="">Select an action type</option>}
                  {actionTypeOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="form-label" htmlFor={`action-${i}-playlist`}>
                  Playlist
                </label>
                <select
                  id={`action-${i}-playlist`}
                  className="form-select"
                  value={a.target_playlist_id}
                  onChange={(e) => updateAction(i, { target_playlist_id: e.target.value })}
                  disabled={playlistsLoading || playlistsError !== null}
                  aria-busy={playlistsLoading}
                  aria-invalid={!!errors[`action-${i}-playlist`]}
                  aria-describedby={errors[`action-${i}-playlist`] ? `action-${i}-playlist-error` : undefined}
                >
                  <option value="">{playlistsLoading ? 'Loading playlists...' : 'Select a playlist'}</option>
                  {playlists.map((p) => (
                    <option key={p.playlist_id} value={p.playlist_id}>
                      {p.playlist_name}
                    </option>
                  ))}
                  {a.target_playlist_id && !playlists.some((p) => p.playlist_id === a.target_playlist_id) && (
                    <option value={a.target_playlist_id}>{a.target_playlist_id} (unavailable)</option>
                  )}
                </select>
              </div>
              {playlistsLoading && <Loader2 size={16} className="spinner route-sheet__end" aria-hidden="true" />}
              <button type="button" className="icon-button route-sheet__remove" onClick={() => removeAction(i)} aria-label={`Remove action ${i + 1}`}>
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </div>
            {errors[`action-${i}-type`] && (
              <div id={`action-${i}-type-error`} className="form-error" aria-live="polite">
                {errors[`action-${i}-type`]}
              </div>
            )}
            {playlistsLoading && (
              <div aria-live="polite" className="route-sheet__muted">
                Loading playlists
              </div>
            )}
            {!playlistsLoading && playlists.length === 0 && playlistsError === null && (
              <div aria-live="polite" className="route-sheet__muted">
                No playlists found.{' '}
                <a href="https://www.youtube.com" target="_blank" rel="noopener noreferrer">
                  Create a playlist on YouTube first.
                </a>
              </div>
            )}
            {playlistsError && (
              <div className="form-error route-sheet__row" role="alert">
                <AlertCircle size={14} aria-hidden="true" />
                {playlistsError}
                <Button small onClick={loadPlaylists}>
                  Retry
                </Button>
              </div>
            )}
            {errors[`action-${i}-playlist`] && (
              <div id={`action-${i}-playlist-error`} className="form-error" aria-live="polite">
                {errors[`action-${i}-playlist`]}
              </div>
            )}
          </div>
        ))}
        {errors.actions && (
          <div id="actions-error" className="form-error" aria-live="polite">
            {errors.actions}
          </div>
        )}
        <Button id="add-action" small onClick={addAction}>
          <Plus size={16} aria-hidden="true" /> Add playlist action
        </Button>
      </Panel>

      <div className="route-sheet__buttons">
        <Button type="submit" variant="primary">
          {saveLabel}
        </Button>
        {onTestDrive && (
          <Button onClick={requestTestDrive} disabled={testDriving} aria-busy={testDriving}>
            {testDriving ? 'Starting test drive…' : 'Test drive this sheet'}
          </Button>
        )}
        <Button onClick={handleCancel}>Cancel</Button>
        {onDelete && (
          <Button variant="danger" onClick={() => setShowDeleteDialog(true)}>
            Delete this route…
          </Button>
        )}
      </div>
      {testDriveError && (
        <div className="form-error route-sheet__test-drive-error" role="alert">
          The test drive did not start: {testDriveError} Your changes are still here and not saved.
        </div>
      )}
      {showDeleteDialog && onDelete && (
        <DeleteConfirmDialog
          routeLabel={routeLabel(route?.name ?? form.name, route?.id ?? form.id)}
          onCancel={() => setShowDeleteDialog(false)}
          onConfirm={() => {
            setShowDeleteDialog(false)
            onDelete()
          }}
        />
      )}
      {showDiscardDialog && (
        <ModalDialog
          role="alertdialog"
          labelledBy="discard-changes-title"
          describedBy="discard-changes-body"
          initialFocusRef={keepEditingRef}
          onCancel={() => setShowDiscardDialog(false)}
        >
          <h2 id="discard-changes-title" className="modal-title">
            Discard unsaved changes?
          </h2>
          <p id="discard-changes-body">
            Your changes to this route have not been saved. Discarding them cannot be undone.
          </p>
          <div className="modal-actions">
            <button
              type="button"
              className="button"
              ref={keepEditingRef}
              onClick={() => setShowDiscardDialog(false)}
            >
              Keep editing
            </button>
            <button type="button" className="button button--danger" onClick={onCancel}>
              Discard
            </button>
          </div>
        </ModalDialog>
      )}
    </form>
      {/* Outside the form: ConfirmDialog's buttons have no type, so inside
          the form they would submit (save) the sheet. */}
      <ConfirmDialog
        open={showTestDriveDialog}
        title="Take this sheet for a test drive?"
        confirmLabel="Start test drive"
        onConfirm={confirmTestDrive}
        onCancel={() => setShowTestDriveDialog(false)}
      >
        This tries your routes, with this sheet's unsaved changes, on the waiting videos. Nothing is added to playlists and the sheet is not saved.
      </ConfirmDialog>
    </>
  )
}

interface RouteReorderHandleProps {
  name: string
  index: number
  total: number
  onMove: (from: number, to: number) => void
  /** Callback ref for the grip handle; bind it to the sortable drag source. */
  handleRef?: React.Ref<HTMLButtonElement>
}

export function RouteReorderHandle({ name, index, total, onMove, handleRef }: RouteReorderHandleProps) {
  return (
    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
      <button
        type="button"
        className="icon-button drag-handle"
        ref={handleRef}
        aria-label={`Reorder ${name}`}
        title={`Reorder ${name}`}
      >
        <GripVertical size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="icon-button"
        disabled={index === 0}
        onClick={() => onMove(index, index - 1)}
        aria-label={`Move ${name} up`}
      >
        <ArrowUp size={16} />
      </button>
      <button
        type="button"
        className="icon-button"
        disabled={index === total - 1}
        onClick={() => onMove(index, index + 1)}
        aria-label={`Move ${name} down`}
      >
        <ArrowDown size={16} />
      </button>
    </div>
  )
}
