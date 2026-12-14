// Every theme's After Hours card in both looks, drawn by the real CoverArt
// (no motion unless ?motion=cozy|lively). ?size=160|288 sets the card width;
// ?parts=old draws the original (non-After Hours) parts of the same theme;
// ?items=all draws every item of every theme, not just the first. Card
// boxes have the picture's real size on the Board: 150 × 80 at 160 px and
// 276 × 150 at 288 px.
import { createRoot } from 'react-dom/client'
import { CoverArt } from '../../src/yu/cover/CoverArt'
import { afterHours, coverLibrary } from '../../src/yu/cover/compose'
import { themes } from '../../src/yu/cover/themes'
import type { MotionLevel } from '../../src/yu/prefs'
import '../../src/index.css'

const q = new URLSearchParams(location.search)
const motion = (q.get('motion') ?? 'still') as MotionLevel
const size = Number(q.get('size') ?? 288)
const pose = Number(q.get('pose') ?? 0)
const outfit = (q.get('outfit') as never) ?? null
const old = q.get('parts') === 'old'
const every = q.get('items') === 'all'
const [boxW, boxH] = size === 160 ? [150, 80] : [276, 150]

createRoot(document.getElementById('root')!).render(
  <main style={{ display: 'grid', gridTemplateColumns: `repeat(2, ${boxW}px)`, gap: 8, padding: 8, background: '#2c2a25' }}>
    {themes.flatMap((theme) =>
      (every ? coverLibrary[theme].items : [coverLibrary[theme].items[0]]).flatMap((item) =>
        (['tv-cart', 'classic'] as const).map((look) => {
          const lib = coverLibrary[theme]
          const ah = afterHours[theme]
          const cover = {
            theme,
            pose,
            expression: old ? lib.expressions[0] : ah.expression,
            item,
            headwear: old ? lib.headwear[0] : ah.costume,
            background: old ? 0 : lib.backgrounds.length - 1,
            palette: 0,
          }
          return (
            <div key={`${theme}-${look}-${item}`} data-card={`${theme}-${look}`} data-item-name={item} style={{ width: boxW, height: boxH, overflow: 'hidden', borderRadius: 2 }}>
              <CoverArt cover={cover} look={look} outfit={outfit} motion={motion} />
            </div>
          )
        }),
      ),
    )}
  </main>,
)
