import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ScheduleSettings } from './ScheduleSettings'
import { ApiError } from '../api/core'
import type { ScheduleStatus, ZoneCheck } from '../lib/schedule'
import type { Settings } from '../types'
import { setYuPrefs } from '../yu/prefs'

// Settings → Schedule and its time zone (admin design; BR-016 AC6–AC7.8).

const updateSettings = vi.fn()
const checkScheduleZone = vi.fn()
vi.mock('../api/client', () => ({
  updateSettings: (...a: unknown[]) => updateSettings(...a),
  checkScheduleZone: (...a: unknown[]) => checkScheduleZone(...a),
}))

// 06:30 Oslo, Monday 11 January 2027.
const NOW = new Date('2027-01-11T05:30:00Z')
const serverUTC: ScheduleStatus = { state: 'on', enabled: true, next_run_at: '2027-01-12T06:00:00Z', zone: { source: 'server', name: 'UTC', utc_offset_seconds: 0 } }
const savedOslo: ScheduleStatus = { state: 'on', enabled: true, next_run_at: '2027-01-11T12:00:00+01:00', zone: { source: 'saved', name: 'Europe/Oslo', utc_offset_seconds: 3600 } }
const check = (zone: string, over: Partial<ZoneCheck> = {}): ZoneCheck => ({ zone, recognised: true, utc_offset_seconds: 3600, equivalent_to_schedule_zone: false, ...over })

const realResolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions
function setBrowserZone(zone: string | undefined) {
  const real = realResolvedOptions
  vi.restoreAllMocks()
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...real.call(this), timeZone: zone as string }
  })
}

function renderCard(status: ScheduleStatus | undefined, schedule = '0 6 * * *', hash = '') {
  const onSaved = vi.fn()
  const view = render(
    <MemoryRouter initialEntries={[`/settings${hash}`]}>
      <ScheduleSettings schedule={schedule} status={status} onSaved={onSaved} />
    </MemoryRouter>,
  )
  return { onSaved, view }
}

// The locale's clock for a UTC hour, as the page writes it.
const at = (h: number) => new Date(Date.UTC(2027, 0, 1, h)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })

const field = () => screen.getByLabelText('Cron expression')
const saveButton = () => screen.getByRole('button', { name: /Save schedule|Saving…/ })

beforeEach(() => {
  setYuPrefs({ timeFormat: 'default' })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  setBrowserZone('Europe/Oslo')
  checkScheduleZone.mockImplementation(async (z: string) => check(z))
})

afterEach(() => {
  setYuPrefs({ timeFormat: 'default' })
  vi.useRealTimers()
  vi.restoreAllMocks()
  updateSettings.mockReset()
  checkScheduleZone.mockReset()
})

describe('ScheduleSettings', () => {
  it('reformats the existing save confirmation without another save', async () => {
    setYuPrefs({ timeFormat: '12-hour' })
    const next = { ...serverUTC, next_run_at: '2027-01-11T17:00:00Z' }
    const { onSaved } = renderCard(serverUTC)
    const savedStatus = screen.getByRole('status')
    expect(savedStatus).toBeEmptyDOMElement()
    updateSettings.mockResolvedValue({ schedule: '0 17 * * *', schedule_status: next } as Settings)
    fireEvent.change(field(), { target: { value: '0 17 * * *' } })
    fireEvent.click(saveButton())
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('The next haul is today at 05:00 PM.'))
    expect(updateSettings).toHaveBeenCalledTimes(1)
    expect(onSaved).toHaveBeenCalledTimes(1)

    act(() => setYuPrefs({ timeFormat: '24-hour' }))
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'off')
    expect(savedStatus).toHaveTextContent('The next haul is today at 17:00.')
    expect(updateSettings).toHaveBeenCalledTimes(1)
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('keeps a cross-tab format-only confirmation update non-live', async () => {
    setYuPrefs({ timeFormat: '12-hour' })
    const next = { ...serverUTC, next_run_at: '2027-01-11T17:00:00Z' }
    const { onSaved } = renderCard(serverUTC)
    const savedStatus = screen.getByRole('status')
    updateSettings.mockResolvedValue({ schedule: '0 17 * * *', schedule_status: next } as Settings)
    fireEvent.change(field(), { target: { value: '0 17 * * *' } })
    fireEvent.click(saveButton())
    await waitFor(() => expect(savedStatus).toHaveTextContent('The next haul is today at 05:00 PM.'))
    expect(savedStatus).not.toHaveAttribute('aria-live', 'off')
    expect(updateSettings).toHaveBeenCalledTimes(1)
    expect(onSaved).toHaveBeenCalledTimes(1)

    const stored = JSON.parse(localStorage.getItem('yuhaul.yu-looks') ?? '{}')
    const newValue = JSON.stringify({ ...stored, timeFormat: '24-hour' })
    localStorage.setItem('yuhaul.yu-looks', newValue)
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', {
        key: 'yuhaul.yu-looks',
        newValue,
        storageArea: localStorage,
      }))
    })

    expect(savedStatus).toHaveTextContent('The next haul is today at 17:00.')
    expect(savedStatus).toHaveAttribute('aria-live', 'off')
    expect(updateSettings).toHaveBeenCalledTimes(1)
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('suppresses a confirmation reformat before the queued cross-tab event without saving the draft', async () => {
    setYuPrefs({ timeFormat: '12-hour' })
    const next = { ...serverUTC, next_run_at: '2027-01-11T17:00:00Z' }
    const { onSaved } = renderCard(serverUTC)
    const savedStatus = screen.getByRole('status')
    updateSettings.mockResolvedValue({ schedule: '0 17 * * *', schedule_status: next } as Settings)
    fireEvent.change(field(), { target: { value: '0 17 * * *' } })
    fireEvent.click(saveButton())
    await waitFor(() => expect(savedStatus).toHaveTextContent('The next haul is today at 05:00 PM.'))
    expect(savedStatus).not.toHaveAttribute('aria-live', 'off')

    const stored = JSON.parse(localStorage.getItem('yuhaul.yu-looks') ?? '{}')
    const newValue = JSON.stringify({ ...stored, timeFormat: '24-hour' })
    localStorage.setItem('yuhaul.yu-looks', newValue)

    fireEvent.change(field(), { target: { value: '0 7 * * *' } })
    expect(savedStatus).toHaveTextContent('The next haul is today at 17:00.')
    expect(savedStatus).toHaveAttribute('aria-live', 'off')
    expect(field()).toHaveValue('0 7 * * *')
    expect(updateSettings).toHaveBeenCalledTimes(1)
    expect(onSaved).toHaveBeenCalledTimes(1)

    act(() => {
      window.dispatchEvent(new StorageEvent('storage', {
        key: 'yuhaul.yu-looks',
        newValue,
        storageArea: localStorage,
      }))
    })
    expect(savedStatus).toHaveAttribute('aria-live', 'off')
    expect(field()).toHaveValue('0 7 * * *')
    expect(updateSettings).toHaveBeenCalledTimes(1)
    expect(onSaved).toHaveBeenCalledTimes(1)

    act(() => setYuPrefs({ timeFormat: '12-hour' }))
    expect(savedStatus).toHaveTextContent('The next haul is today at 05:00 PM.')
    expect(savedStatus).toHaveAttribute('aria-live', 'off')
    expect(field()).toHaveValue('0 7 * * *')
    expect(updateSettings).toHaveBeenCalledTimes(1)
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('walks the owner from server time to the browser zone with one explicit save', async () => {
    const { onSaved } = renderCard(serverUTC)
    expect(screen.getByText("Times are in the server's time zone (UTC). YuHaul uses it until you choose a time zone for the schedule and save.")).toBeInTheDocument()
    expect(screen.getByText(/^Next haul:/)).toHaveTextContent(`Next haul: tomorrow at ${at(6)} (UTC). In this browser's time zone, Europe/Oslo, that is tomorrow at ${at(7)}.`)
    expect(saveButton()).toBeDisabled()
    expect(screen.queryByText('Not saved yet.')).toBeNull()

    const box = await screen.findByRole('checkbox', { name: "Use this browser's time zone (Europe/Oslo)" })
    expect(checkScheduleZone).toHaveBeenCalledWith('Europe/Oslo')
    fireEvent.click(box)
    expect(screen.getByText(/After you save, the schedule's times of day will be Europe\/Oslo time \(UTC\+01:00 now\)\./)).toBeInTheDocument()
    expect(screen.getByText('Not saved yet.')).toBeInTheDocument()
    expect(screen.getByText(/This is for the saved schedule\. It changes when you save\./)).toBeInTheDocument()

    updateSettings.mockResolvedValue({ schedule: '0 6 * * *', schedule_status: savedOslo } as Settings)
    fireEvent.click(saveButton())
    fireEvent.click(saveButton()) // ignored while saving
    expect(updateSettings).toHaveBeenCalledTimes(1)
    expect(updateSettings).toHaveBeenCalledWith({ schedule: '0 6 * * *', schedule_zone: 'Europe/Oslo' })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(`Saved. Times are now in Europe/Oslo. The next haul is today at ${at(12)}.`))
    expect(onSaved).toHaveBeenCalled()
    await waitFor(() => expect(field()).toHaveFocus())
  })

  it('never sends the zone unless the box is ticked', async () => {
    renderCard(savedOslo)
    updateSettings.mockResolvedValue({ schedule: '0 7 * * *', schedule_status: savedOslo } as Settings)
    fireEvent.change(field(), { target: { value: '0 7 * * *' } })
    fireEvent.submit(field().closest('form')!)
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith({ schedule: '0 7 * * *' }))
  })

  it('sends only the expression when the box is offered but left unticked', async () => {
    setBrowserZone('America/New_York')
    checkScheduleZone.mockResolvedValue(check('America/New_York', { equivalent_to_schedule_zone: false, utc_offset_seconds: -18000 }))
    renderCard(savedOslo)
    const box = await screen.findByRole('checkbox', { name: "Use this browser's time zone (America/New_York)" })
    expect(box).not.toBeChecked()
    updateSettings.mockResolvedValue({ schedule: '0 7 * * *', schedule_status: savedOslo } as Settings)
    fireEvent.change(field(), { target: { value: '0 7 * * *' } })
    fireEvent.click(saveButton())
    await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1))
    expect(updateSettings.mock.calls[0][0]).toStrictEqual({ schedule: '0 7 * * *' })
  })

  it('offers nothing for the same zone, and explains an equivalent one', async () => {
    renderCard(savedOslo)
    await waitFor(() => expect(checkScheduleZone).toHaveBeenCalled())
    expect(screen.queryByRole('checkbox')).toBeNull()

    setBrowserZone('Europe/Berlin')
    checkScheduleZone.mockResolvedValue(check('Europe/Berlin', { equivalent_to_schedule_zone: true }))
    renderCard(savedOslo)
    expect(await screen.findByText("This browser's time zone, Europe/Berlin, keeps the same time as Europe/Oslo, so there's nothing to change.")).toBeInTheDocument()
  })

  it('refuses an unrecognised zone without changing anything and moves focus to the message', async () => {
    renderCard(serverUTC)
    fireEvent.click(await screen.findByRole('checkbox'))
    updateSettings.mockRejectedValue(new ApiError(400, 'invalid_setting', { reason: 'unknown_time_zone' }))
    fireEvent.click(saveButton())
    const msg = await screen.findByRole('alert')
    expect(msg).toHaveTextContent("Not saved. YuHaul doesn't recognise this browser's time zone (Europe/Oslo), so nothing was changed. Times are still in UTC.")
    await waitFor(() => expect(msg).toHaveFocus())
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.getByText("This browser's time zone (Europe/Oslo) isn't one YuHaul recognises, so it can't be used for the schedule.")).toBeInTheDocument()
  })

  it('marks an invalid expression and keeps the text', async () => {
    renderCard(savedOslo)
    fireEvent.change(field(), { target: { value: '0 6 * *' } })
    updateSettings.mockRejectedValue(new ApiError(400, 'invalid schedule expression'))
    fireEvent.click(saveButton())
    expect(await screen.findByRole('alert')).toHaveTextContent("Not saved. YuHaul doesn't understand this schedule.")
    expect(field()).toHaveAttribute('aria-invalid', 'true')
    expect(field()).toHaveValue('0 6 * *')
    await waitFor(() => expect(field()).toHaveFocus())
    fireEvent.change(field(), { target: { value: '0 6 * * *' } })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says the outcome is unknown when the save cannot be confirmed', async () => {
    renderCard(savedOslo)
    fireEvent.change(field(), { target: { value: '0 7 * * *' } })
    updateSettings.mockRejectedValue(new Error('network'))
    fireEvent.click(saveButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not confirm the save. The schedule and its time zone may or may not have changed.')
    expect(saveButton()).toBeEnabled()
  })

  it('leads with a warning when the saved zone cannot be loaded, and focuses it on arrival', async () => {
    const stopped: ScheduleStatus = { state: 'zone_unavailable', enabled: true, next_run_at: null, zone: { source: 'saved', name: 'Europe/Oslo', utc_offset_seconds: null } }
    setBrowserZone('America/New_York')
    checkScheduleZone.mockResolvedValue(check('America/New_York', { equivalent_to_schedule_zone: null, utc_offset_seconds: -18000 }))
    renderCard(stopped, '0 6 * * *', '#schedule')
    const block = document.getElementById('schedule-warning')!
    expect(block).toHaveTextContent('▲ Scheduled hauls are stopped.')
    await waitFor(() => expect(block).toHaveFocus())
    expect(screen.getByText("Times are in Europe/Oslo, which this YuHaul server can't load.")).toBeInTheDocument()
    expect(screen.getByText("No haul is scheduled while the time zone can't be loaded.")).toBeInTheDocument()
    await screen.findByRole('checkbox', { name: "Use this browser's time zone (America/New_York)" })
    expect(block).toHaveTextContent("To start them again, tick Use this browser's time zone (America/New_York) below and save. Hauls missed while they were stopped aren't made up.")

    // A save that leaves the zone unloadable is an alert, not a polite status.
    updateSettings.mockResolvedValue({ schedule: '0 7 * * *', schedule_status: stopped } as Settings)
    fireEvent.change(field(), { target: { value: '0 7 * * *' } })
    await act(async () => { fireEvent.click(saveButton()) })
    expect(await screen.findByRole('alert')).toHaveTextContent("Saved, but scheduled hauls are still stopped: this server can't load Europe/Oslo.")
  })

  it('focuses the heading on arrival when nothing is stopped', async () => {
    renderCard(savedOslo, '0 6 * * *', '#schedule')
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Schedule' })).toHaveFocus())
  })

  it('says when the browser reports no zone', () => {
    setBrowserZone(undefined)
    renderCard(savedOslo)
    expect(screen.getByText("This browser doesn't report its time zone, so it can't set the schedule's time zone. Open Settings in another browser to change it.")).toBeInTheDocument()
    expect(checkScheduleZone).not.toHaveBeenCalled()
  })
})
