import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Reindeer } from './Reindeer'

describe('Reindeer', () => {
  it.each(['parked', 'hauling'] as const)('renders one decorative animal when %s', (pose) => {
    const { container } = render(<Reindeer pose={pose} />)
    const svg = container.querySelector('svg')!
    expect(container.querySelectorAll('svg')).toHaveLength(1)
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('focusable', 'false')
    expect(svg.querySelectorAll('ellipse[cx="82"]')).toHaveLength(1)
    expect(svg.querySelectorAll('circle[cx="74"]')).toHaveLength(1)
    expect(svg.querySelectorAll('rect[x="31"]')).toHaveLength(1)
  })

  it('changes the reins and legs for hauling', () => {
    const { container, rerender } = render(<Reindeer pose="parked" />)
    const parkedReins = container.querySelector('svg > path')?.getAttribute('d')
    const parkedLegs = container.querySelector('svg > g > path')?.getAttribute('d')
    rerender(<Reindeer pose="hauling" />)
    expect(container.querySelector('svg > path')).toHaveAttribute('d', 'M113 78L156 79M113 82L156 83')
    expect(container.querySelector('svg > path')?.getAttribute('d')).not.toBe(parkedReins)
    expect(container.querySelector('svg > g > path')?.getAttribute('d')).not.toBe(parkedLegs)
  })
})
