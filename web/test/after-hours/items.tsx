// Every item part drawn raw in Yu's 140 × 110 box, so the check can compare its
// true bounds with placement.ts's table.
import { createRoot } from 'react-dom/client'
import { items } from '../../src/yu/cover/compose'
import { itemParts } from '../../src/yu/cover/parts'
import { itemBounds } from '../../src/yu/cover/placement'

;(window as unknown as { __bounds: unknown }).__bounds = itemBounds

createRoot(document.getElementById('root')!).render(
  <div>
    {items.map((item) => (
      <svg key={item} viewBox="0 0 140 110" width={140} height={110} data-raw={item}>
        <g data-item={item}>{itemParts[item]}</g>
      </svg>
    ))}
  </div>,
)
