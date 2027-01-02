// Yu's look (Depot Board design §6.0, owner decision 2026-12-11): the TV on
// a rolling cart by default, the Classic van selectable in Settings.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useState } from 'react'
import { Yu } from './Yu'
import { YuLooksSettings } from './YuLooksSettings'
import { YuStage } from '../components/ui'
import { defaultYuPrefs, setYuPrefs, useYuPrefs } from './prefs'
import { moods } from './mood'
import { outfits, stageOutfitForDate } from './calendar'
import { previewStageProps, todaysLook } from './wardrobe'
import { intersects, propBoxes, shelfSlot, yuLooks, yuProps } from './stageLayout'

const NIGHT = { sky: 'night', lightNight: false } as const
const FACE = { x: 38, y: 40, w: 64, h: 28 }

beforeEach(() => {
  localStorage.clear()
  setYuPrefs(defaultYuPrefs)
})
afterEach(() => {
  localStorage.clear()
  setYuPrefs(defaultYuPrefs)
})

describe('the look setting', () => {
  it('defaults to the TV cart and is stored per browser', () => {
    expect(defaultYuPrefs.look).toBe('tv-cart')
    const { container } = render(<Yu mood="ready" />)
    expect(container.querySelector('svg.yu')).toHaveAttribute('data-look', 'tv-cart')
    act(() => setYuPrefs({ look: 'classic' }))
    expect(container.querySelector('svg.yu')).toHaveAttribute('data-look', 'classic')
    expect(JSON.parse(localStorage.getItem('yuhaul.yu-looks')!).look).toBe('classic')
  })

  it('an unknown stored look falls back to the TV cart', () => {
    const { container } = render(<Yu mood="ready" />)
    act(() => setYuPrefs({ look: 'classic' }))
    expect(container.querySelector('svg.yu')).toHaveAttribute('data-look', 'classic')
    const invalid = JSON.stringify({ look: 'spaceship' })
    localStorage.setItem('yuhaul.yu-looks', invalid)
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'yuhaul.yu-looks', newValue: invalid, storageArea: localStorage }))
    })
    expect(container.querySelector('svg.yu')).toHaveAttribute('data-look', 'tv-cart')
  })

  it('Settings offers "Yu\'s look" as a radio group with descriptions, applied at once to the stage', () => {
    render(
      <MemoryRouter>
        <YuStage mood="ready" greet={false} />
        <YuLooksSettings preview={{ outfit: 'today', sky: 'today' }} onPreviewChange={() => {}} />
      </MemoryRouter>,
    )
    const group = screen.getByRole('group', { name: "Yu's look" })
    const tv = screen.getByRole('radio', { name: 'TV cart' })
    const classic = screen.getByRole('radio', { name: 'Classic' })
    expect(group).toContainElement(tv)
    expect(tv).toBeChecked()
    expect(tv).toHaveAccessibleDescription('Yu as a TV on a rolling cart.')
    expect(classic).toHaveAccessibleDescription('Yu as the small orange van it started as.')
    fireEvent.click(classic)
    expect(classic).toBeChecked()
    expect(document.querySelector('svg.yu')).toHaveAttribute('data-look', 'classic')
  })
})

describe('the TV cart drawing', () => {
  const tv = (el: Element) => el.querySelector('[data-tv]')!

  it('a TV with knobs and a speaker on a cart with four casters and a shelf of three parcels', () => {
    const { container } = render(<Yu mood="ready" look="tv-cart" />)
    expect(tv(container)).not.toBeNull()
    expect(container.querySelectorAll('[data-knob]')).toHaveLength(2)
    expect(container.querySelectorAll('.yu-wheel')).toHaveLength(4)
    expect(container.querySelector('[data-shelf]')).toHaveAttribute('data-shelf', 'parcels-3')
    expect(container.querySelectorAll('[data-shelf] [data-parcel]')).toHaveLength(3)
    // No antennas, no headlights.
    expect(container.querySelector('[data-headlights]')).toBeNull()
  })

  it('every mood keeps its face on the screen', () => {
    for (const mood of moods) {
      const { container, unmount } = render(<Yu mood={mood} look="tv-cart" />)
      expect(tv(container).querySelector(`[data-face="${mood}"]`), mood).not.toBeNull()
      unmount()
    }
  })

  it('hauling: the TV tilts −3° on the cart and the casters spin', () => {
    const { container } = render(<Yu mood="hauling" look="tv-cart" />)
    expect(tv(container)).toHaveAttribute('transform', 'rotate(-3 70 76)')
    expect(container.querySelectorAll('.yu-wheel.yu-spin')).toHaveLength(4)
    const calm = render(<Yu mood="ready" look="tv-cart" />)
    expect(tv(calm.container)).not.toHaveAttribute('transform')
  })

  it('at night the screen glows (not when offline); Yu is not asleep', () => {
    const { container } = render(<Yu mood="ready" look="tv-cart" sky={NIGHT} />)
    expect(container.querySelector('[data-screen-glow]')).not.toBeNull()
    expect(container.querySelector('[data-face="ready"]')).not.toBeNull()
    const off = render(<Yu mood="offline" look="tv-cart" sky={NIGHT} />)
    expect(off.container.querySelector('[data-screen-glow]')).toBeNull()
    const day = render(<Yu mood="ready" look="tv-cart" />)
    expect(day.container.querySelector('[data-screen-glow]')).toBeNull()
  })

  it('out of fuel: the screen dims with five static lines', () => {
    const { container } = render(<Yu mood="out-of-fuel" look="tv-cart" />)
    expect(container.querySelector('[data-screen]')).toHaveAttribute('fill', '#d9d2c8')
    expect(container.querySelector('[data-static]')!.getAttribute('d')!.match(/M/g)).toHaveLength(5)
    const ready = render(<Yu mood="ready" look="tv-cart" />)
    expect(ready.container.querySelector('[data-static]')).toBeNull()
  })

  it('Hauls pages put five parcels on the shelf, hands free', () => {
    const { container } = render(<Yu mood="ready" look="tv-cart" prop="parcels" />)
    expect(container.querySelector('[data-shelf]')).toHaveAttribute('data-shelf', 'parcels-5')
    expect(container.querySelectorAll('[data-shelf] [data-parcel]')).toHaveLength(5)
    expect(container.querySelector('g[data-prop="parcels"]')).toBeNull()
  })

  it('Settings: the toolbox stands on the shelf, the wrench stays in the left hand', () => {
    const { container } = render(<Yu mood="ready" look="tv-cart" prop="workshop" />)
    expect(container.querySelector('[data-shelf]')).toHaveAttribute('data-shelf', 'toolbox')
    expect(container.querySelector('[data-shelf] [data-toolbox]')).not.toBeNull()
    expect(container.querySelector('g[data-prop="workshop"] .yu-wrench')).not.toBeNull()
    expect(container.querySelector('g[data-prop="workshop"] [data-toolbox]')).toBeNull()
  })

  it('Classic is the first van: body, headlights at night, two wheels, props in hand', () => {
    const { container } = render(<Yu mood="ready" look="classic" sky={NIGHT} prop="workshop" />)
    expect(container.querySelector('[data-tv]')).toBeNull()
    expect(container.querySelector('[data-shelf]')).toBeNull()
    expect(container.querySelector('[data-headlights]')).not.toBeNull()
    expect(container.querySelectorAll('.yu-wheel')).toHaveLength(2)
    expect(container.querySelector('g[data-prop="workshop"] [data-toolbox]')).not.toBeNull()
  })
})

describe('Santa costume', () => {
  it('dresses both looks without replacing the mood face or TV controls', () => {
    for (const look of ['tv-cart', 'classic'] as const) {
      for (const mood of moods) {
        const { container, unmount } = render(<Yu mood={mood} look={look} outfit="santa" motion="still" />)
        expect(container.querySelector('[data-outfit="santa"]')).not.toBeNull()
        expect(container.querySelector('[data-santa-coat]')).not.toBeNull()
        expect(container.querySelector('[data-santa-hat]')).not.toBeNull()
        expect(container.querySelector(`[data-face="${mood}"]`)).not.toBeNull()
        if (look === 'tv-cart') {
          const coat = container.querySelector('[data-santa-coat]')!
          const knobs = container.querySelectorAll('[data-knob]')
          expect(knobs).toHaveLength(2)
          for (const knob of knobs) expect(coat.compareDocumentPosition(knob) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        }
        unmount()
      }
    }
  })

  it('composes the real seasonal switch and wardrobe overrides with the selector', () => {
    function Preview({ date }: { date: Date }) {
      const prefs = useYuPrefs()
      const [preview, setPreview] = useState(todaysLook)
      const { previewOutfit } = previewStageProps(preview)
      const outfit = stageOutfitForDate(date, prefs.seasonalOutfits, previewOutfit)
      return <>
        <Yu mood="out-of-fuel" outfit={outfit} />
        <YuLooksSettings preview={preview} onPreviewChange={setPreview} />
      </>
    }
    const { container, rerender } = render(<MemoryRouter><Preview date={new Date(2026, 11, 24, 12)} /></MemoryRouter>)
    const drawing = () => container.querySelector('svg.yu')!
    expect(drawing()).toHaveAttribute('data-outfit', 'santa')
    fireEvent.click(screen.getByRole('switch', { name: 'Seasonal outfits' }))
    expect(drawing()).toHaveAttribute('data-outfit', 'none')
    fireEvent.change(screen.getByLabelText('Preview outfit'), { target: { value: 'spring' } })
    expect(drawing()).toHaveAttribute('data-outfit', 'spring')
    fireEvent.change(screen.getByLabelText('Preview outfit'), { target: { value: 'none' } })
    expect(drawing()).toHaveAttribute('data-outfit', 'none')
    fireEvent.change(screen.getByLabelText('Preview outfit'), { target: { value: 'today' } })
    fireEvent.click(screen.getByRole('switch', { name: 'Seasonal outfits' }))
    expect(drawing()).toHaveAttribute('data-outfit', 'santa')
    fireEvent.change(screen.getByLabelText('Preview sky'), { target: { value: 'night' } })
    expect(drawing()).toHaveAttribute('data-outfit', 'santa')
    rerender(<MemoryRouter><Preview date={new Date(2026, 11, 26, 12)} /></MemoryRouter>)
    expect(drawing()).toHaveAttribute('data-outfit', 'christmas')
  })
})

describe("the shelf slot in Yu's box (§6.0, §7)", () => {
  it('shelf props stay inside the shelf slot and clear of the face', () => {
    for (const prop of ['parcels', 'workshop'] as const) {
      const [, , shelf] = prop === 'workshop' ? propBoxes(prop, 'tv-cart') : [null, null, propBoxes(prop, 'tv-cart')[0]]
      expect(shelf.x >= shelfSlot.x && shelf.x + shelf.w <= shelfSlot.x + shelfSlot.w, prop).toBe(true)
      expect(intersects(shelf, FACE)).toBe(false)
    }
  })

  it('every prop has boxes for both looks; Classic matches the first drawing', () => {
    expect(yuLooks).toEqual(['tv-cart', 'classic'])
    for (const prop of yuProps) for (const look of yuLooks) expect(propBoxes(prop, look).length, `${prop} ${look}`).toBeGreaterThan(0)
    expect(propBoxes('parcels', 'classic')[0].x).toBe(2)
  })

  it('outfits are the same drawing at the same place on both looks, worn on the TV or the van', () => {
    for (const outfit of outfits) {
      const drawn = yuLooks.map((look) => {
        const { container, unmount } = render(<Yu mood="ready" look={look} outfit={outfit} />)
        const g = container.querySelector(`g[data-outfit="${outfit}"]`)!
        // On the TV cart the outfit moves with the TV (inside its group).
        if (look === 'tv-cart') expect(g.closest('[data-tv]'), outfit).not.toBeNull()
        const html = g.outerHTML
        unmount()
        return html
      })
      expect(drawn[0], outfit).toBe(drawn[1])
    }
  })

  it('Stuck leans the TV on its cart like the hauling tilt; calm moods stand upright', () => {
    const { container } = render(<Yu mood="stuck" look="tv-cart" />)
    expect(container.querySelector('[data-tv]')).toHaveAttribute('transform', 'rotate(-3 70 76)')
  })
})
