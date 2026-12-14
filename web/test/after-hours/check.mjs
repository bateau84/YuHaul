// Yu After Hours (Depot Board design §9.1) in real Chromium: the real CoverArt
// and cover.css for all 14 themes in both looks, then the assembled Board with
// its real postcard stack, Pause, reduced motion and Journey against a faked
// backend. Set CHROME_BIN if Chrome is not at /usr/bin/google-chrome;
// AFTER_HOURS_EVIDENCE_DIR optionally keeps screenshots.
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const gesture = { electronic: 'bounce', lofi: 'slow-sway', ambient: 'float', jazz: 'sway', house: 'side-step', dnb: 'nod', live: 'bounce', rock: 'headbang', hiphop: 'lean', classical: 'conduct', folk: 'sway', pop: 'hop', games: 'hop', neutral: 'tilt' }
const failures = []
const check = (ok, message) => { if (!ok) failures.push(message) }

const server = await createServer({ server: { host: '127.0.0.1', port: 0, proxy: {} }, logLevel: 'error' })
let browser
try {
  await server.listen()
  const port = server.httpServer.address().port
  const base = `http://127.0.0.1:${port}`
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-background-networking'] })
  const evidence = process.env.AFTER_HOURS_EVIDENCE_DIR
  if (evidence) await mkdir(evidence, { recursive: true })
  const shot = async (page, name) => { if (evidence) await page.screenshot({ path: `${evidence}/${name}.png`, fullPage: true }) }

  // ---- 1. The art: geometry, silhouette, motion levels ----------------------
  const gallery = async (context, query) => {
    const page = await context.newPage()
    page.on('pageerror', (e) => failures.push(`page error: ${e.message}`))
    await page.goto(`${base}/test/after-hours/index.html?${query}`)
    await page.waitForSelector('svg.cover-art')
    return page
  }

  // Poses that stress the frame: centred, close-up, both off-centre ones.
  for (const pose of [0, 4, 6, 7]) {
    const context = await browser.newContext({ viewport: { width: 640, height: 900 }, reducedMotion: 'no-preference' })
    const page = await gallery(context, `size=288&pose=${pose}`)
    const problems = await page.evaluate(() => {
      const out = []
      const live = (n) => { const s = getComputedStyle(n); return { fill: s.fill !== 'none' && s.fillOpacity !== '0', stroke: s.stroke !== 'none' && s.strokeOpacity !== '0' && s.strokeWidth !== '0px' } }
      const shapes = (nodes) => nodes.map((n) => ({ n, inv: n.getScreenCTM().inverse(), ...live(n) }))
      const hit = (list, p) => list.some(({ n, inv, fill, stroke }) => { const q = p.matrixTransform(inv); return (fill && n.isPointInFill(q)) || (stroke && n.isPointInStroke(q)) })
      for (const card of document.querySelectorAll('[data-card]')) {
        const name = card.getAttribute('data-card')
        const svg = card.querySelector('svg')
        const hat = svg.querySelector('[data-headwear]')
        const costume = shapes([...hat.querySelectorAll('path, rect, circle, ellipse')])
        const ctm = hat.getScreenCTM()
        const body = shapes([...svg.querySelectorAll('[data-cart] *, .yu-wheel *, circle[cy="80"][r="3.5"]')].filter((n) => n instanceof SVGGeometryElement))
        // The face window x 38–102, y 40–68 stays clear of the whole costume.
        const first = (x0, x1, y0, y1, step, covered) => {
          for (let x = x0; x <= x1; x += step) for (let y = y0; y <= y1; y += step) if (covered(new DOMPoint(x, y).matrixTransform(ctm))) return `${x},${y}`
          return null
        }
        const face = first(38, 102, 40, 68, 1.5, (p) => hit(costume, p))
        if (face) out.push(`${name}: costume covers the face window at ${face}`)
        // The cart shelf and wheels, or the van's lamps and tyres, stay visible.
        const base = first(20, 120, 66, 106, 1, (p) => hit(costume, p) && hit(body, p))
        if (base) out.push(`${name}: costume covers the cart or van base at ${base}`)
        // Nothing of the costume leaves the card.
        const frame = svg.getBoundingClientRect()
        for (const { n } of costume) {
          const b = n.getBoundingClientRect()
          if (b.left < frame.left - 0.5 || b.right > frame.right + 0.5 || b.top < frame.top - 0.5) out.push(`${name}: ${n.tagName} leaves the card`)
        }
      }
      return out
    })
    check(problems.length === 0, `pose ${pose}: ${problems.join('; ')}`)
    if (pose === 0) await shot(page, 'gallery-288-still')
    await context.close()
  }

  // placement.ts places each prop by a table of its drawn bounds: the table must match the browser's.
  {
    const page = await browser.newPage()
    await page.goto(`${base}/test/after-hours/items.html`)
    await page.waitForSelector('svg[data-raw]')
    const off = await page.evaluate(() => [...document.querySelectorAll('[data-item]')].flatMap((g) => {
      const item = g.getAttribute('data-item')
      const b = g.getBBox()
      const actual = [b.x, b.y, b.x + b.width, b.y + b.height]
      const listed = window.__bounds[item]
      return actual.some((v, i) => Math.abs(v - listed[i]) > 0.6) ? [`${item}: drawn ${actual.map((v) => v.toFixed(1))}, table ${listed}`] : []
    }))
    check(off.length === 0, `placement.ts bounds differ from the drawn parts: ${off.join('; ')}`)
    await page.close()
  }

  // The one large prop opposite Yu reads at 160 px and 288 px, in both looks, for every item of
  // every theme in every pose: at least half Yu's height, beside Yu (not behind or over it), and
  // inside the picture with a margin, so nothing clips at the paper.
  for (const size of [160, 288]) {
    const context = await browser.newContext({ viewport: { width: 700, height: 900 }, reducedMotion: 'no-preference' })
    for (const pose of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const page = await gallery(context, `size=${size}&pose=${pose}&items=all`)
      const problems = await page.evaluate(() => {
        const out = []
        for (const card of document.querySelectorAll('[data-card]')) {
          const name = `${card.getAttribute('data-card')}/${card.getAttribute('data-item-name')}`
          const box = card.getBoundingClientRect()
          const figure = card.querySelector('[data-yu-figure]').getBoundingClientRect()
          const prop = card.querySelector('[data-item]').getBoundingClientRect()
          const big = Math.max(prop.width, prop.height)
          if (big < 0.5 * figure.height) out.push(`${name}: prop ${big.toFixed(1)} px against Yu ${figure.height.toFixed(1)} px`)
          if (prop.left < box.left + 2 || prop.right > box.right - 2 || prop.top < box.top + 2 || prop.bottom > box.bottom - 2) out.push(`${name}: prop leaves the picture`)
          if (prop.right > figure.left + 1 && prop.left < figure.right - 1) out.push(`${name}: prop overlaps Yu horizontally`)
        }
        return out
      })
      check(problems.length === 0, `props at ${size} px, pose ${pose}: ${problems.slice(0, 6).join('; ')}${problems.length > 6 ? ` (+${problems.length - 6} more)` : ''}`)
      if (pose === 0 || pose === 6) await shot(page, `props-${size}-pose${pose}`)
      await page.close()
    }
    await context.close()
  }

  // Named prop motion in Lively: each moving prop runs its own animation on its own parts, and
  // that animation really changes them while they stay inside the prop's own box.
  {
    const expected = { vinyl: 'cover-spin', 'disco-ball': 'cover-spin', subwoofer: 'cover-pulse', mic: 'cover-rock', 'electric-guitar': 'cover-rock', speaker: 'cover-pulse', boombox: 'cover-pulse', baton: 'cover-rock', parcel: 'cover-rock', candy: 'cover-spin', coin: 'cover-bob', 'paper-plane': 'cover-float', mug: 'cover-steam', banjo: 'cover-note' }
    const context = await browser.newContext({ viewport: { width: 700, height: 900 }, reducedMotion: 'no-preference' })
    const page = await gallery(context, 'size=288&items=all&motion=lively')
    const report = await page.evaluate(async (expected) => {
      const out = []
      const seen = new Set()
      for (const card of document.querySelectorAll('[data-card]')) {
        const item = card.getAttribute('data-item-name')
        if (!(item in expected) || seen.has(`${card.getAttribute('data-card')}/${item}`)) continue
        seen.add(`${card.getAttribute('data-card')}/${item}`)
        const group = card.querySelector('[data-item]')
        const anims = group.getAnimations({ subtree: true })
        const names = [...new Set(anims.map((a) => a.animationName))]
        if (!names.includes(expected[item]) || names.length !== 1) { out.push(`${card.getAttribute('data-card')}/${item}: runs ${JSON.stringify(names)}, wanted ${expected[item]}`); continue }
        const box = group.getBoundingClientRect()
        for (const a of anims) {
          const target = a.effect.target
          a.pause()
          const frames = []
          for (const f of [0, 0.5, 0.75]) {
            a.currentTime = a.effect.getComputedTiming().duration * f
            await a.ready
            const s = getComputedStyle(target)
            frames.push(`${s.transform}|${s.opacity}`)
            const r = target.getBoundingClientRect()
            if (r.left < box.left - 6 || r.right > box.right + 6 || r.top < box.top - 8 || r.bottom > box.bottom + 6) out.push(`${card.getAttribute('data-card')}/${item}: ${expected[item]} leaves the prop's box`)
          }
          if (new Set(frames).size < 2) out.push(`${card.getAttribute('data-card')}/${item}: ${expected[item]} changes nothing (${frames[0]})`)
        }
      }
      return [out, [...seen]]
    }, expected)
    check(report[0].length === 0, `named prop motion: ${report[0].slice(0, 8).join('; ')}`)
    check(report[1].length >= Object.keys(expected).length, `named prop motion saw only ${report[1].length} prop cards`)
    // Electronic's speaker is reachable and its cone pulses, in both looks.
    for (const card of ['electronic-tv-cart/speaker', 'electronic-classic/speaker']) check(report[1].includes(card), `named prop motion never saw ${card}`)
    await shot(page, 'props-lively-288')
    await context.close()
  }

  // Motion levels, per card, from the real animation objects.
  const levels = {}
  for (const motion of ['still', 'cozy', 'lively']) {
    const context = await browser.newContext({ viewport: { width: 640, height: 900 }, reducedMotion: 'no-preference' })
    const page = await gallery(context, `size=288&motion=${motion}`)
    levels[motion] = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-card]')].map((card) => [
      card.getAttribute('data-card'),
      card.querySelector('svg').getAnimations({ subtree: true }).map((a) => ({ name: a.animationName, target: a.effect.target.getAttribute('class') ?? '' })),
    ])))
    if (motion === 'lively') await shot(page, 'gallery-288-lively')
    await context.close()
  }
  for (const key of Object.keys(levels.still)) {
    check(levels.still[key].length === 0, `${key}: Still runs ${levels.still[key].map((a) => a.name)}`)
    const cozy = levels.cozy[key].map((a) => a.name)
    const lively = levels.lively[key].map((a) => a.name)
    check(cozy.length > 0, `${key}: Cozy has no motion at all`)
    check(!cozy.some((n) => n.startsWith('cover-g-') || ['cover-spin', 'cover-pulse', 'cover-rock', 'cover-bob', 'cover-float', 'cover-steam'].includes(n)), `${key}: Cozy runs a gesture or prop movement: ${cozy}`)
    const theme = key.split('-')[0]
    check(lively.includes(`cover-g-${gesture[theme]}`), `${key}: Lively does not run cover-g-${gesture[theme]}: ${lively}`)
    check(lively.length > cozy.length, `${key}: Lively adds nothing to Cozy`)
    check(new Set(lively.filter((n) => n.startsWith('cover-g-'))).size === 1, `${key}: more than one gesture runs`)
  }

  // Reduced motion wins even when the art is told to be Lively.
  {
    const context = await browser.newContext({ viewport: { width: 640, height: 900 }, reducedMotion: 'reduce' })
    const page = await gallery(context, 'size=288&motion=lively')
    const running = await page.evaluate(() => document.getAnimations().length)
    check(running === 0, `reduced motion: ${running} animations still run`)
    await context.close()
  }

  // Gestures stay within about 5° and 6 CSS px at desktop size (288 px wide), and the cart stays planted.
  {
    const context = await browser.newContext({ viewport: { width: 640, height: 900 }, reducedMotion: 'no-preference' })
    const page = await gallery(context, 'size=288&motion=lively')
    const report = await page.evaluate(async () => {
      const out = []
      for (const card of document.querySelectorAll('[data-card]')) {
        const name = card.getAttribute('data-card')
        const svg = card.querySelector('svg')
        const g = svg.querySelector('.cover-gesture')
        const anim = g.getAnimations().find((a) => a.animationName.startsWith('cover-g-'))
        const duration = anim.effect.getComputedTiming().duration
        anim.pause()
        const cart = svg.querySelector('[data-cart]')
        const rest = cart?.getBoundingClientRect()
        const scale = svg.getBoundingClientRect().width / 276
        let rot = 0, move = 0, cartShift = 0
        for (let i = 0; i <= 32; i++) {
          anim.currentTime = (duration * i) / 32
          await anim.ready
          const m = new DOMMatrix(getComputedStyle(g).transform)
          rot = Math.max(rot, Math.abs((Math.atan2(m.b, m.a) * 180) / Math.PI))
          move = Math.max(move, Math.hypot(m.e, m.f) * scale)
          if (cart) { const b = cart.getBoundingClientRect(); cartShift = Math.max(cartShift, Math.abs(b.left - rest.left), Math.abs(b.top - rest.top)) }
        }
        out.push({ name, rot, move, cartShift, duration })
      }
      return out
    })
    for (const r of report) {
      check(r.rot <= 5.01, `${r.name}: tilts ${r.rot.toFixed(2)}°`)
      check(r.move <= 6, `${r.name}: travels ${r.move.toFixed(2)} CSS px`)
      check(r.cartShift < 0.01, `${r.name}: the cart base moves ${r.cartShift}`)
    }
    await context.close()
  }

  // ---- 2. The assembled Board, its postcard stack and Journey ----------------
  const titles = ['Late Night Jazz Mix', 'Lofi Rain Study Beats', 'Liquid Drum & Bass Mix', 'Ambient Space Drone', 'Synthwave Techno Night', 'Pop Hit 2026']
  const run = { id: 42, started_at: '2026-10-05T07:00:00Z', completed_at: '2026-10-05T07:10:00Z', run_type: 'scheduled', status: 'completed', videos_discovered: 6, videos_accepted: 6, videos_rejected: 0, videos_excluded: 0, videos_deferred: 0, videos_failed: 0, videos_not_yet_evaluated: 0, quota_cost: 100 }
  // The deliveries the faked backend lists; a check may replace them before opening the Board.
  let fixture = titles.map((title, i) => ({ id: `vid${i}`, title }))
  const video = (i) => ({
    id: i + 1, video_id: fixture[i].id, channel_id: 'c', processing_state: 'completed', final_outcome: 'accepted',
    current_local_metadata: { attribution: 'current_local_not_necessarily_evaluated', title: fixture[i].title, title_availability: 'current_local', channel_name: 'Chan', channel_name_availability: 'current_local', duration_seconds: 240, duration_availability: 'current_local' },
    route_decisions: [{ route_id: 'r1', route_name: 'New Discoveries', evaluation_order: 1, decision: 'matched', action_counts: { succeeded: 1, failed: 0, deferred: 0, not_attempted: 0 }, executed_actions: [{ action_type: 'add_to_playlist', target_playlist_id: 'P', outcome: 'succeeded' }] }],
    continued_decision_run_ids: [],
  })
  const route = { id: 'r1', name: 'New Discoveries', description: '', evaluation_order: 1, is_final: true, is_enabled: true, condition_composition: 'all', conditions: [], actions: [], exclusions: [], created_at: run.started_at, updated_at: run.started_at }
  const json = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  const unhandled = new Set()
  const fakeBackend = async (page) => {
    await page.route((url) => url.pathname.startsWith('/api/'), (r) => {
      const u = new URL(r.request().url())
      const p = u.pathname
      if (p === '/api/overview') return r.fulfill(json({ last_run: run, runs_today: 1, quota: { daily_limit: 10000, consumed_today: 100, remaining: 9900, reset_at: '2026-10-06T07:00:00Z' }, error_count: 0, deferred_count: 0 }))
      if (p === '/api/runs/42') return r.fulfill(json(run))
      if (p === '/api/runs') return r.fulfill(json({ runs: [run] }))
      if (p === '/api/routes') return r.fulfill(json({ routes: [route] }))
      if (p === '/api/account/status') return r.fulfill(json({ connected: true, authorization_state: 'authorized' }))
      if (p.startsWith('/api/analytics/route-match-rates')) return r.fulfill(json({ routes: [] }))
      if (p === '/api/runs/42/videos') return r.fulfill(json({ videos: fixture.map((_, i) => video(i)), pagination: { page: 1, page_size: 100, total: fixture.length, total_pages: 1 } }))
      const m = p.match(/^\/api\/runs\/42\/videos\/([^/]+)$/)
      const at = m ? fixture.findIndex((f) => f.id === m[1]) : -1
      if (at >= 0) return r.fulfill(json({ video: video(at) }))
      unhandled.add(p)
      return r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not found' }) })
    })
  }
  const newBoard = async ({ width, look, motion, reduced = false, date = [2026, 9, 5], seasonal = true }) => {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: reduced ? 'reduce' : 'no-preference' })
    const page = await context.newPage()
    page.on('pageerror', (e) => failures.push(`page error: ${e.message}`))
    await page.addInitScript(([look, motion, date, seasonal]) => {
      const NativeDate = Date
      const now = new NativeDate(date[0], date[1], date[2], 12).getTime()
      globalThis.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : [now])) } static now() { return now } }
      localStorage.setItem('yuhaul.yu-looks', JSON.stringify({ look, motion, chattiness: 'brief', seasonalOutfits: seasonal, timeOfDaySky: false }))
    }, [look, motion, date, seasonal])
    await fakeBackend(page)
    await page.goto(`${base}/`)
    try {
      await page.locator('.postcard--top svg.cover-art').waitFor({ timeout: 8000 })
    } catch (e) {
      console.error('Board did not show a postcard. Unanswered API paths:', [...unhandled], '\n', (await page.locator('body').innerText()).slice(0, 600))
      throw e
    }
    return { context, page }
  }
  // The stack's drawn art that is moving, by animation objects, not by attributes.
  const movingArt = (page) => page.evaluate(() => [...document.querySelectorAll('.postcards__stack svg.cover-art')].filter((s) => s.getAnimations({ subtree: true }).length > 0).map((s) => s.closest('.postcard').className))
  const settled = (page) => page.waitForFunction(() => !document.querySelector('.postcard--leaving'))

  // The postmark is drawn over the picture's top-right corner on the Board. No prop of any card may
  // sit under it, on the real Board at every phone width and on desktop, in both looks, and the prop
  // must still read (at least half Yu's height) at each card size. One card per (item, pose) pair,
  // chosen by the real seeded generator.
  const { composeCover, coverLibrary } = await server.ssrLoadModule('/src/yu/cover/compose.ts')
  const { themeKeywords, themes } = await server.ssrLoadModule('/src/yu/cover/themes.ts')
  const byPair = new Map()
  for (const theme of themes) {
    for (let n = 0; n < 4000; n++) {
      const title = themeKeywords[theme][0] ?? ''
      const cover = composeCover({ videoId: `pm-${theme}-${n}`, title, channel: '', routes: [] })
      const key = `${cover.item}|${cover.pose}`
      if (!byPair.has(key)) byPair.set(key, { id: `pm-${theme}-${n}`, title, item: cover.item, pose: cover.pose, theme })
    }
  }
  const pairs = [...byPair.values()]
  check(pairs.length >= 37 * 8 - 40, `only ${pairs.length} item/pose pairs found for the postmark check`)
  const measure = (page) => page.evaluate(() => {
    const top = document.querySelector('.postcard--top')
    const prop = top.querySelector('[data-item]').getBoundingClientRect()
    const mark = top.querySelector('.postcard__postmark').getBoundingClientRect()
    const figure = top.querySelector('[data-yu-figure]').getBoundingClientRect()
    const [cx, cy, r] = [mark.left + mark.width / 2, mark.top + mark.height / 2, top.querySelector('.postcard__postmark').offsetWidth / 2]
    let hidden = 0
    const N = 24
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const x = prop.left + ((i + 0.5) / N) * prop.width
      const y = prop.top + ((j + 0.5) / N) * prop.height
      if (Math.hypot(x - cx, y - cy) <= r) hidden++
    }
    return { hidden: hidden / (N * N), size: Math.max(prop.width, prop.height), figure: figure.height }
  })
  for (const [width, look] of [[320, 'tv-cart'], [320, 'classic'], [360, 'classic'], [420, 'tv-cart'], [420, 'classic'], [1280, 'tv-cart']]) {
    const bad = []
    for (let from = 0; from < pairs.length; from += 100) {
      const chunk = pairs.slice(from, from + 100)
      fixture = chunk.map((c) => ({ id: c.id, title: c.title }))
      const { context, page } = await newBoard({ width, look, motion: 'still' })
      const next = page.getByRole('button', { name: 'Next ›' })
      for (let i = 0; i < chunk.length; i++) {
        const m = await measure(page)
        const c = chunk[i]
        if (m.hidden > 0) bad.push(`${c.item}/pose ${c.pose}: ${(m.hidden * 100).toFixed(0)}% under the postmark`)
        else if (m.size < 0.5 * m.figure) bad.push(`${c.item}/pose ${c.pose}: prop ${m.size.toFixed(1)} px against Yu ${m.figure.toFixed(1)} px`)
        if (i < chunk.length - 1) await next.click()
      }
      if (from === 0) await shot(page, `postmark-${width}-${look}`)
      await context.close()
    }
    check(bad.length === 0, `Board ${width}/${look}: ${bad.slice(0, 8).join('; ')}${bad.length > 8 ? ` (+${bad.length - 8} more)` : ''}`)
  }
  fixture = titles.map((title, i) => ({ id: `vid${i}`, title }))

  // The approved neon-highway walkthrough: Electronic's neon cap, mirrored visor and sunset highway
  // with its speaker, found by the real seeded generator, opened on the real Board. The speaker
  // cone pulses in Lively and does not in Cozy; the card is one the library can really draw.
  {
    const { afterHours } = await server.ssrLoadModule('/src/yu/cover/compose.ts')
    const ah = afterHours.electronic
    let neon = null
    for (let n = 0; n < 300000 && !neon; n++) {
      const c = composeCover({ videoId: `neon-${n}`, title: 'synthwave', channel: '', routes: [] })
      if (c.theme === 'electronic' && c.item === 'speaker' && c.expression === ah.expression && c.headwear === ah.costume && coverLibrary.electronic.backgrounds[c.background].id === ah.background) neon = `neon-${n}`
    }
    check(neon !== null, 'no video ID draws the neon-highway card with the speaker')
    if (neon) {
      fixture = [{ id: neon, title: 'synthwave' }]
      for (const look of ['tv-cart', 'classic']) {
        for (const motion of ['cozy', 'lively']) {
          // Seasonal outfits off: with one on, the season's outfit replaces the costume (§9.1).
          const { context, page } = await newBoard({ width: 420, look, motion, seasonal: false })
          await page.waitForTimeout(150)
          const card = await page.evaluate(() => {
            const art = document.querySelector('.postcard--top svg.cover-art')
            const item = art.querySelector('[data-item]')
            return {
              item: item.getAttribute('data-item'),
              cap: !!art.querySelector('[data-headwear="neon-cap"]'),
              visor: !!art.querySelector('[data-expression="smug-visor"]'),
              road: !!art.querySelector('[data-background="sunset-highway"]'),
              pulse: item.getAnimations({ subtree: true }).map((a) => a.animationName),
            }
          })
          const label = `neon highway ${look}/${motion}`
          check(card.item === 'speaker' && card.cap && card.visor && card.road, `${label}: ${JSON.stringify(card)}`)
          check(motion === 'lively' ? card.pulse.length > 0 && card.pulse.every((n) => n === 'cover-pulse') : card.pulse.length === 0, `${label}: the speaker's animations are ${JSON.stringify(card.pulse)}`)
          if (motion === 'lively') await shot(page, `neon-highway-${look}`)
          await context.close()
        }
      }
    }
    fixture = titles.map((title, i) => ({ id: `vid${i}`, title }))
  }

  // Evidence: the House mirror ball clear of the postmark, where the review found it ~45 % (420) and ~71 % (320 Classic) covered.
  {
    const ball = pairs.find((c) => c.item === 'disco-ball' && c.pose === 0)
    if (ball) {
      fixture = [{ id: ball.id, title: ball.title }]
      for (const [width, look] of [[320, 'classic'], [420, 'tv-cart'], [420, 'classic']]) {
        const { context, page } = await newBoard({ width, look, motion: 'still' })
        const m = await measure(page)
        check(m.hidden === 0, `House mirror ball ${width}/${look}: ${(m.hidden * 100).toFixed(0)}% under the postmark`)
        await shot(page, `mirror-ball-${width}-${look}`)
        await context.close()
      }
      fixture = titles.map((title, i) => ({ id: `vid${i}`, title }))
    }
  }

  for (const [width, look] of [[1280, 'tv-cart'], [360, 'classic'], [320, 'tv-cart']]) {
    const { context, page } = await newBoard({ width, look, motion: 'lively' })
    await settled(page)
    await page.waitForTimeout(150)
    let moving = await movingArt(page)
    check(moving.length === 1 && moving[0].includes('postcard--top'), `${width}/${look}: only the front card should move, got ${JSON.stringify(moving)}`)
    await shot(page, `board-${width}-${look}-lively`)
    // Motion changes no layout: nothing scrolls sideways even at 320 CSS px (WCAG 1.4.10).
    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}/${look}: the Board scrolls sideways`)

    // A rapid change: three quick Next clicks never leave two running.
    const next = page.getByRole('button', { name: 'Next ›' })
    let most = 0
    for (let i = 0; i < 3; i++) { await next.click(); most = Math.max(most, (await movingArt(page)).length) }
    check(most === 0, `${width}/${look}: art kept moving through a rapid change (${most})`)
    await settled(page)
    await page.waitForTimeout(150)
    moving = await movingArt(page)
    check(moving.length === 1, `${width}/${look}: after the turn exactly one card should move, got ${moving.length}`)
    check((await page.locator('.postcards__info .postcards__counter, .postcards__counter--phone [aria-hidden]').first().innerText()).includes('4'), `${width}/${look}: the third Next did not land on card 4`)

    // Pause stops it at once and keeps the selected delivery; resuming restarts only the front card.
    const title = await page.locator('.postcards__title').innerText()
    await page.getByRole('button', { name: 'Pause animation' }).click()
    check((await movingArt(page)).length === 0, `${width}/${look}: Pause left art moving`)
    await page.getByRole('button', { name: '‹ Previous' }).click()
    check(!(await page.evaluate(() => document.querySelector('.postcard--leaving'))), `${width}/${look}: a turn slid while paused`)
    check((await movingArt(page)).length === 0, `${width}/${look}: a turn under Pause started art`)
    await page.getByRole('button', { name: 'Pause animation' }).click()
    await page.waitForTimeout(150)
    moving = await movingArt(page)
    check(moving.length === 1 && moving[0].includes('postcard--top'), `${width}/${look}: resuming should move only the front card, got ${JSON.stringify(moving)}`)
    check((await page.locator('.postcards__title').innerText()) !== title, `${width}/${look}: Previous did not change the delivery`)

    // Journey: the same illustration at rest, never moving.
    const front = await page.locator('.postcard--top svg.cover-art').evaluate((n) => n.outerHTML.replace(/data-motion="\w+"/, ''))
    await page.locator('.postcards__title').click()
    try {
      await page.getByTestId('journey-thumb').waitFor({ timeout: 8000 })
    } catch (e) {
      console.error('Journey did not show. Unanswered API paths:', [...unhandled], page.url(), '\n', (await page.locator('body').innerText()).slice(0, 500))
      throw e
    }
    const journey = await page.getByTestId('journey-thumb').locator('svg.cover-art').evaluate((n) => ({ html: n.outerHTML.replace(/data-motion="\w+"/, ''), motion: n.getAttribute('data-motion'), running: n.getAnimations({ subtree: true }).length }))
    check(journey.motion === 'still' && journey.running === 0, `${width}/${look}: Journey art moves (${journey.motion}, ${journey.running})`)
    check(journey.html === front, `${width}/${look}: Journey is not the postcard's illustration`)
    await shot(page, `journey-${width}-${look}`)
    await context.close()
  }

  // Cozy keeps Yu planted; Still and reduced motion run nothing.
  {
    const { context, page } = await newBoard({ width: 1280, look: 'tv-cart', motion: 'cozy' })
    await page.waitForTimeout(150)
    const names = await page.evaluate(() => document.querySelector('.postcard--top svg.cover-art').getAnimations({ subtree: true }).map((a) => a.animationName))
    check(names.length > 0 && !names.some((n) => n.startsWith('cover-g-')), `Cozy board art: ${names}`)
    await context.close()
  }
  for (const [label, opts] of [['Still', { motion: 'still' }], ['reduced motion with Lively', { motion: 'lively', reduced: true }]]) {
    const { context, page } = await newBoard({ width: 1280, look: 'tv-cart', ...opts })
    await page.waitForTimeout(250)
    const running = await page.evaluate(() => [...document.querySelectorAll('svg.cover-art')].flatMap((s) => s.getAnimations({ subtree: true })).length)
    check(running === 0, `${label}: ${running} cover animations run`)
    await context.close()
  }

  // A turn that is stopped by Pause or by reduced motion is cancelled outright (keyboard, with the
  // page's timers held so Pause and Resume both land inside the original 300 ms): no outgoing card is
  // painted over the newly selected delivery, its title and Watch link stay reachable, and a quick
  // resume brings back no slide.
  for (const [stop, width] of [['keyboard Pause', 1280], ['live reduced motion', 1280], ['keyboard Pause', 360], ['live reduced motion', 360]]) {
    const { context, page } = await newBoard({ width, look: width === 360 ? 'classic' : 'tv-cart', motion: 'lively' })
    await page.clock.install()
    await page.clock.pauseAt(new Date(2030, 0, 1))
    const label = `${stop} during a turn at ${width}`
    const state = () => page.evaluate(() => {
      const hit = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest(sel.startsWith('.postcards__watch') ? '.postcards__watch' : sel) !== null }
      return {
        leaving: document.querySelectorAll('.postcard--leaving').length,
        arriving: document.querySelectorAll('.postcard--arriving').length,
        slides: document.getAnimations().filter((a) => a.animationName?.startsWith('postcard-')).length,
        titleReachable: hit('.postcards__title'),
        watchReachable: hit('.postcards__watch a'),
        counter: document.querySelector('.postcards__info .postcards__counter')?.textContent,
      }
    })
    await page.getByRole('button', { name: 'Next ›' }).focus()
    await page.keyboard.press('Enter')
    check((await state()).leaving === 1, `${label}: the turn did not start`)
    if (stop === 'keyboard Pause') {
      await page.getByRole('button', { name: 'Pause animation' }).focus()
      await page.keyboard.press('Space')
    } else {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      // The browser reports the media change on its next rendering step; the held clock does not stop that.
      await page.waitForFunction(() => document.querySelector('.postcards[data-motion="still"]'), null, { polling: 25, timeout: 3000 }).catch(() => {})
    }
    let s = await state()
    check(s.leaving === 0 && s.arriving === 0 && s.slides === 0, `${label}: the turn was not cancelled ${JSON.stringify(s)}`)
    check(s.titleReachable && s.watchReachable, `${label}: the title or Watch link is covered ${JSON.stringify(s)}`)
    check(s.counter === 'Postcard 2 of 6', `${label}: wrong delivery selected ${s.counter}`)
    await page.clock.runFor(100)
    if (stop === 'keyboard Pause') await page.keyboard.press('Space')
    else {
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await page.waitForFunction(() => document.querySelector('.postcards[data-motion="lively"]'), null, { polling: 25, timeout: 3000 }).catch(() => {})
    }
    for (const wait of [0, 150, 500]) {
      await page.clock.runFor(wait)
      s = await state()
      check(s.leaving === 0 && s.arriving === 0 && s.slides === 0, `${label}: resuming brought back a slide after ${wait} ms ${JSON.stringify(s)}`)
      check(s.titleReachable && s.watchReachable, `${label}: the title or Watch link is covered after resume ${JSON.stringify(s)}`)
    }
    check((await movingArt(page)).length === 1, `${label}: after resuming only the front card should move`)
    await context.close()
  }

  // The Christmas exception: 24 December keeps the ordinary Christmas hat on the card (no Santa suit) and the art still moves.
  {
    const { context, page } = await newBoard({ width: 1280, look: 'tv-cart', motion: 'lively', date: [2026, 11, 24] })
    await page.waitForTimeout(250)
    const dressed = await page.evaluate(() => ({ santa: document.querySelectorAll('.postcard--top [data-santa-coat], .postcard--top [data-santa-reindeer]').length, outfit: document.querySelector('.postcard--top svg.cover-art g[data-outfit]')?.getAttribute('data-outfit'), costume: document.querySelectorAll('.postcard--top svg.cover-art [data-headwear]').length, moving: document.querySelector('.postcard--top svg.cover-art').getAnimations({ subtree: true }).length }))
    check(dressed.santa === 0 && dressed.outfit === 'christmas' && dressed.costume === 0 && dressed.moving > 0, `24 December card: ${JSON.stringify(dressed)}`)
    await shot(page, 'board-1280-24-december')
    await context.close()
  }
  check(unhandled.size === 0, `the fake backend did not answer: ${[...unhandled]}`)
} finally {
  await browser?.close()
  await server.close()
}
if (failures.length) {
  console.error(failures.join('\n'))
  process.exit(1)
}
console.log('After Hours browser check passed')
