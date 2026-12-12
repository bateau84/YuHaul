// Real YuStage paint geometry in Chromium. Set CHROME_BIN if Chrome is not in
// the usual Linux location; SANTA_EVIDENCE_DIR optionally keeps screenshots.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0, proxy: {} }, logLevel: 'error' })
let browser
try {
  await server.listen()
  const port = server.httpServer.address().port
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-background-networking'] })
  const evidence = process.env.SANTA_EVIDENCE_DIR
  if (evidence) await mkdir(evidence, { recursive: true })
  const failures = []
  for (const [width, parked, look] of [[375, false, 'tv-cart'], [1280, false, 'tv-cart'], [375, true, 'tv-cart'], [1280, true, 'tv-cart'], [360, true, 'classic']]) {
      const context = await browser.newContext({ viewport: { width, height: 740 }, reducedMotion: 'no-preference' })
      try {
        const page = await context.newPage()
        await page.addInitScript(look => {
          const NativeDate = Date
          const now = new NativeDate(2026, 11, 24, 12).getTime()
          // Fix only wall-clock input; browser animations and timers remain real.
          globalThis.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : [now])) } static now() { return now } }
          Math.random = () => 0
          localStorage.setItem('yuhaul.yu-looks', JSON.stringify({ look, motion: 'lively', chattiness: 'brief', seasonalOutfits: true, timeOfDaySky: false }))
        }, look)
        await page.goto(`http://127.0.0.1:${port}/test/santa-reins/${parked ? '?parked=1' : ''}`)
        await page.locator('[data-santa-reindeer] svg').waitFor()
        if (!parked) {
          // Wait for the actual Lively hauling flourish, then seek its real CSS
          // animation across the complete bump while all animations are paused.
          await page.waitForFunction(() => document.querySelector('svg.yu')?.getAnimations({ subtree: true }).some(a => a.animationName === 'yu-flourish-bump'), null, { timeout: 8000 })
          await page.evaluate(async () => { for (const a of document.getAnimations()) a.pause(); await Promise.all(document.getAnimations().map(a => a.ready)) })
        }
        const times = parked ? [null] : Array.from({ length: 17 }, (_, i) => i * 25)
        const results = await page.evaluate(times => {
          return times.map(time => {
            const yu = document.querySelector('svg.yu'), deer = document.querySelector('[data-santa-reindeer] svg'), rope = deer.firstElementChild
            if (time !== null) {
              const bump = yu.getAnimations({ subtree: true }).find(a => a.animationName === 'yu-flourish-bump')
              if (!bump) throw new Error('actual bump animation missing')
              bump.currentTime = time
            } else { for (const a of document.getAnimations()) a.pause() }
            const d = rope.getAttribute('d')
            const starts = [...d.matchAll(/M(\d+) (\d+)/g)].map(m => new DOMPoint(+m[1], +m[2]))
            const ends = [...d.matchAll(/(?:[QL])([^MLQ]+)/g)].map(m => m[1].trim().split(/\s+/).map(Number).slice(-2)).map(([x, y]) => new DOMPoint(x, y))
            const shapes = nodes => nodes.map(n => { const s = getComputedStyle(n); return { n, inverse: n.getScreenCTM().inverse(), fill: s.fill !== 'none' && s.fillOpacity !== '0', stroke: s.stroke !== 'none' && s.strokeOpacity !== '0' } })
            const body = shapes([...yu.querySelectorAll('[data-cart] > rect,[data-tv] > rect,.yu-actor > g > rect')])
            const harness = shapes([...deer.querySelectorAll('g > path')].filter(n => n.getAttribute('stroke') === '#c1121f'))
            const prop = shapes([...yu.querySelectorAll('g[data-prop="magnifier"] path,g[data-prop="magnifier"] circle')])
            const inside = (list, p) => list.some(({ n, inverse, fill, stroke }) => { const q = p.matrixTransform(inverse); return (fill && n.isPointInFill(q)) || (stroke && n.isPointInStroke(q)) })
            const matrix = rope.getScreenCTM(), inverse = matrix.inverse(), left = deer.getBoundingClientRect().left
            const contact = (point, list) => {
              const origin = point.matrixTransform(matrix)
              for (let dx = -30; dx <= 30; dx++) for (let dy = -30; dy <= 30; dy++) {
                const p = new DOMPoint(origin.x + dx / 10, origin.y + dy / 10)
                if (p.x >= left && rope.isPointInStroke(p.matrixTransform(inverse)) && inside(list, p)) return true
              }
              return false
            }
            let sag = 0, propHits = 0
            for (let i = 0; i <= 100; i++) if (inside(prop, rope.getPointAtLength(rope.getTotalLength() * i / 100).matrixTransform(matrix))) propHits++
            if (starts.length === 1) for (let i = 0; i <= 100; i++) {
              const p = rope.getPointAtLength(rope.getTotalLength() * i / 100), a = starts[0], b = ends[0]
              sag = Math.max(sag, p.y - (a.y + (b.y - a.y) * (p.x - a.x) / (b.x - a.x)))
            }
            return { time, d, actorTransform: getComputedStyle(yu.querySelector('.yu-actor')).transform, body: starts.map(p => contact(p, body)), harness: ends.map(p => contact(p, harness)), sag, propHits }
          })
        }, times)
        if (!parked && results[0].actorTransform === results[12].actorTransform) failures.push(`bump did not advance at ${width}px`)
        for (const result of results) {
          const time = result.time
          console.log(JSON.stringify({ width, parked, look, time, ...result }))
          if (evidence && parked) await page.locator('.yu-stage').screenshot({ path: `${evidence}/${width}-${look}-parked.png`, animations: 'allow' })
          if (result.body.length !== (parked ? 1 : 2)) failures.push(`wrong rein count at ${width}px, ${time}ms`)
          if (!result.body.every(Boolean)) failures.push(`Yu contact lost at ${width}px, ${time}ms`)
          if (!result.harness.every(Boolean) || result.harness.length !== result.body.length) failures.push(`harness contact lost at ${width}px, ${time}ms`)
          if (parked && result.sag <= 2) failures.push(`parked rein has no sag at ${width}px`)
          if (result.propHits) failures.push(`rein crosses magnifier at ${width}px, ${time}ms`)
        }
      } finally { await context.close() }
  }
  assert.deepEqual(failures, [], 'Santa rein geometry')
  console.log('Santa rein geometry passed')
} finally {
  await browser?.close()
  await server.close()
}
