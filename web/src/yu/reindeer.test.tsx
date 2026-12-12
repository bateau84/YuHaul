import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Reindeer } from './Reindeer'

describe('Reindeer', () => {
  it.each(['parked', 'hauling'] as const)('renders one decorative animal when %s', (pose) => {
    const { container } = render(<Reindeer pose={pose} look="tv-cart" />)
    const svg = container.querySelector('svg')!
    expect(container.querySelectorAll('svg')).toHaveLength(1)
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('focusable', 'false')
    expect(svg.querySelectorAll('ellipse[cx="82"]')).toHaveLength(1)
    expect(svg.querySelectorAll('circle[cx="74"]')).toHaveLength(1)
    expect(svg.querySelectorAll('rect[x="31"]')).toHaveLength(1)
  })

  it.each([['tv-cart', 86], ['classic', 83]] as const)('anchors %s reins to Yu and changes their shape with pose', (look, anchor) => {
    const { container, rerender } = render(<Reindeer pose="parked" look={look} />)
    const parkedReins = container.querySelector('svg > path')?.getAttribute('d')
    const parkedLegs = container.querySelector('svg > g > path')?.getAttribute('d')
    expect(parkedReins).toMatch(new RegExp(`^M${anchor} 65Q`))
    rerender(<Reindeer pose="hauling" look={look} />)
    const haulingReins = container.querySelector('svg > path')?.getAttribute('d')
    expect(haulingReins).toMatch(new RegExp(`^M${look === 'tv-cart' ? 78 : anchor} 64L`))
    expect(haulingReins).not.toBe(parkedReins)
    expect(container.querySelector('svg > g > path')?.getAttribute('d')).not.toBe(parkedLegs)
  })
})
