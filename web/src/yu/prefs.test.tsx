import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { YuLooksSettings } from './YuLooksSettings'
import { todaysLook } from './wardrobe'
import { formatClock, formatDateTime, isTimeFormatMemoryOnly, setYuPrefs, useYuPrefs } from './prefs'

describe('time format preference', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    setYuPrefs({ timeFormat: 'default' })
  })

  it('uses the browser locale by default and explicit hour cycles on request', () => {
    const at = new Date('2027-01-02T15:45:00Z')
    expect(formatClock(at, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }, 'default', 'en-US')).toBe(
      at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }),
    )
    expect(formatClock(at, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }, '12-hour', 'en-US')).toBe('3:45 PM')
    expect(formatClock(at, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }, '24-hour', 'en-US')).toBe('15:45')
    expect(formatClock(new Date('2027-01-02T00:00:00Z'), { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }, '24-hour', 'en-US')).toBe('00:00')
    expect(formatClock(new Date('2027-01-02T00:00:00Z'), { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }, '24-hour', 'en-US-u-hc-h24')).toBe('00:00')
    expect(formatClock(new Date('2027-01-02T12:00:00Z'), { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }, '12-hour', 'en-US')).toBe('12:00 PM')
  })

  it('persists valid formats and treats invalid saved values as Default', () => {
    setYuPrefs({ timeFormat: '24-hour' })
    expect(JSON.parse(localStorage.getItem('yuhaul.yu-looks') ?? '{}').timeFormat).toBe('24-hour')
    const view = render(<YuLooksSettings preview={todaysLook} onPreviewChange={() => {}} />)
    const invalid = JSON.stringify({ timeFormat: 'invalid' })
    localStorage.setItem('yuhaul.yu-looks', invalid)
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'yuhaul.yu-looks', newValue: invalid, storageArea: localStorage }))
    })
    expect(screen.getByRole('radio', { name: 'Default' })).toBeChecked()
    const at = new Date('2027-01-02T15:45:00Z')
    expect(formatClock(at, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }, undefined, 'en-US'))
      .toBe(at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }))
    view.unmount()
  })

  it('preserves seconds and date in the chosen format, and the old default output', () => {
    const at = new Date('2027-01-02T15:45:37Z')
    expect(formatDateTime(at, 'en-US')).toBe(at.toLocaleString('en-US'))
    setYuPrefs({ timeFormat: '24-hour' })
    expect(formatDateTime(at, 'en-US')).toBe(at.toLocaleString('en-US', { hourCycle: 'h23' }))
  })

  it('keeps a chosen format active for this page when storage is unavailable', () => {
    const storage = localStorage
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.getItem(key), setItem: () => { throw new Error('blocked') } })
    try {
      expect(setYuPrefs({ timeFormat: '24-hour' })).toBe(false)
      expect(isTimeFormatMemoryOnly()).toBe(true)
      expect(formatClock(new Date('2027-01-02T15:45:00Z'), { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }, undefined, 'en-US')).toBe('15:45')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('clears clock warning when a later successful chattiness write persists the whole snapshot', () => {
    const storage = localStorage
    let blocked = true
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.getItem(key),
      setItem: (key: string, value: string) => {
        if (blocked && key === 'yuhaul.yu-looks') throw new Error('blocked')
        storage.setItem(key, value)
      },
    })
    const props = { preview: todaysLook, onPreviewChange: () => {} }
    try {
      const first = render(<YuLooksSettings {...props} />)
      fireEvent.click(screen.getByRole('radio', { name: '24-hour' }))
      expect(screen.getByRole('status')).toHaveTextContent(/could not save/i)
      first.unmount()
      blocked = false
      render(<YuLooksSettings {...props} />)
      expect(screen.getByRole('radio', { name: '24-hour' })).toBeChecked()
      expect(screen.getByRole('status')).toHaveTextContent(/could not save/i)
      fireEvent.click(screen.getByRole('radio', { name: 'Brief' }))
      expect(screen.queryByRole('status')).toBeNull()
      expect(JSON.parse(storage.getItem('yuhaul.yu-looks') ?? '{}')).toMatchObject({
        timeFormat: '24-hour',
        chattiness: 'brief',
      })
      expect(isTimeFormatMemoryOnly()).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('does not claim a persisted clock is memory-only after an unrelated write fails', () => {
    setYuPrefs({ timeFormat: '24-hour' })
    const storage = localStorage
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.getItem(key),
      setItem: () => { throw new Error('blocked') },
    })
    try {
      const { unmount } = render(<YuLooksSettings preview={todaysLook} onPreviewChange={() => {}} />)
      fireEvent.click(screen.getByRole('radio', { name: 'Brief' }))
      expect(screen.getByRole('radio', { name: '24-hour' })).toBeChecked()
      expect(screen.queryByRole('status')).toBeNull()
      expect(isTimeFormatMemoryOnly()).toBe(false)
      unmount()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('rebases a pending chattiness edit over a newer clock from another tab before the next write', () => {
    setYuPrefs({ timeFormat: '12-hour', chattiness: 'chatty', motion: 'cozy' })
    const storage = localStorage
    let blocked = true
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.getItem(key),
      setItem: (key: string, value: string) => {
        if (blocked && key === 'yuhaul.yu-looks') throw new Error('blocked')
        storage.setItem(key, value)
      },
    })
    try {
      const view = render(<YuLooksSettings preview={todaysLook} onPreviewChange={() => {}} />)
      try {
        fireEvent.click(screen.getByRole('radio', { name: 'Brief' }))
        expect(screen.queryByRole('status')).toBeNull()
        expect(isTimeFormatMemoryOnly()).toBe(false)

        const fromTabB = JSON.stringify({
          ...JSON.parse(storage.getItem('yuhaul.yu-looks') ?? '{}'),
          timeFormat: '24-hour',
        })
        storage.setItem('yuhaul.yu-looks', fromTabB)
        act(() => {
          window.dispatchEvent(new StorageEvent('storage', {
            key: 'yuhaul.yu-looks',
            newValue: fromTabB,
            storageArea: storage,
          }))
        })
        expect(screen.getByRole('radio', { name: '24-hour' })).toBeChecked()
        expect(screen.queryByRole('status')).toBeNull()
        expect(isTimeFormatMemoryOnly()).toBe(false)

        blocked = false
        fireEvent.click(screen.getByRole('radio', { name: 'Still' }))
        expect(JSON.parse(storage.getItem('yuhaul.yu-looks') ?? '{}')).toMatchObject({
          timeFormat: '24-hour',
          chattiness: 'brief',
          motion: 'still',
        })
      } finally {
        view.unmount()
      }
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('rebases a pending field on the current durable snapshot during a render before storage notification', () => {
    setYuPrefs({ timeFormat: '12-hour', chattiness: 'chatty' })
    const storage = localStorage
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.getItem(key),
      setItem: () => { throw new Error('blocked') },
    })
    function Preferences() {
      const prefs = useYuPrefs()
      return <output>{prefs.timeFormat}/{prefs.chattiness}</output>
    }
    try {
      expect(setYuPrefs({ chattiness: 'brief' })).toBe(false)
      const view = render(<Preferences />)
      expect(screen.getByText('12-hour/brief')).toBeInTheDocument()

      vi.unstubAllGlobals()
      const durable = JSON.stringify({ ...JSON.parse(storage.getItem('yuhaul.yu-looks') ?? '{}'), timeFormat: '24-hour' })
      storage.setItem('yuhaul.yu-looks', durable)
      view.rerender(<Preferences />)

      expect(screen.getByText('24-hour/brief')).toBeInTheDocument()
      expect(isTimeFormatMemoryOnly()).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('clears a memory-only warning when another tab durably stores that clock choice', () => {
    const storage = localStorage
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.getItem(key),
      setItem: () => { throw new Error('blocked') },
    })
    try {
      const view = render(<YuLooksSettings preview={todaysLook} onPreviewChange={() => {}} />)
      try {
        fireEvent.click(screen.getByRole('radio', { name: '24-hour' }))
        expect(screen.getByRole('status')).toHaveTextContent(/could not save/i)

        vi.unstubAllGlobals()
        const newValue = JSON.stringify({ ...JSON.parse(storage.getItem('yuhaul.yu-looks') ?? '{}'), timeFormat: '24-hour' })
        storage.setItem('yuhaul.yu-looks', newValue)
        act(() => {
          window.dispatchEvent(new StorageEvent('storage', {
            key: 'yuhaul.yu-looks',
            newValue,
            storageArea: storage,
          }))
        })
        expect(screen.queryByRole('status')).toBeNull()
        expect(screen.getByRole('radio', { name: '24-hour' })).toBeChecked()
        expect(isTimeFormatMemoryOnly()).toBe(false)
      } finally {
        view.unmount()
      }
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('exposes the setting as an immediate radio group in Yu & looks', () => {
    render(<YuLooksSettings preview={todaysLook} onPreviewChange={() => {}} />)
    const group = screen.getByRole('group', { name: 'Time format' })
    fireEvent.click(screen.getByRole('radio', { name: '24-hour' }))
    expect(group).toContainElement(screen.getByRole('radio', { name: '24-hour', checked: true }))
    expect(JSON.parse(localStorage.getItem('yuhaul.yu-looks') ?? '{}').timeFormat).toBe('24-hour')
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByText(/Changes how times are displayed, not when hauls run/i)).toBeInTheDocument()
  })
})
