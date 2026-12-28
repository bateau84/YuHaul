// Depot Board §9.1. Check real hit areas and text bounds, which jsdom cannot measure.
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

function measure() {
  const failures = []
  const check = (ok, message) => { if (!ok) failures.push(message) }
  const table = document.querySelector('.ui-board__table')
  const rows = [...table.querySelectorAll('.ui-board__row')]
  check(table.getBoundingClientRect().right <= innerWidth, 'table extends beyond viewport')
  const status = table.querySelector('thead')
  check((status.getBoundingClientRect().height > 1) === (innerWidth > 640), 'wrong column heading layout')
  check(rows.length === 7, 'missing rows')
  const haul = document.querySelector('.board-header-haul')
  check(haul.offsetWidth <= haul.parentElement.clientWidth, 'haul time clipped')

  for (const row of rows) {
    const link = row.querySelector('th a')
    const name = link.innerText
    link.scrollIntoView({ block: 'center' })
    const rect = link.getBoundingClientRect()
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    check(rect.width >= 24 && rect.height >= 24 && [-11.5, 11.5].every(dy => document.elementFromPoint(x, y + dy)?.closest('a') === link),
      name + ': link has no 24 px target')
    check(row.scrollWidth <= row.clientWidth, name + ': horizontal overflow')

    // A row with zero overflow can still have the label painted over its count.
    for (const cell of row.cells) {
      const bounds = cell.getBoundingClientRect()
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (getComputedStyle(node.parentElement).position === 'absolute') continue // Screen-reader text.
        const range = document.createRange()
        range.selectNode(node)
        for (const box of range.getClientRects()) {
          check(box.left >= bounds.left - 1 && box.right <= bounds.right + 1, name + ': text crosses cells')
          check(box.height <= parseFloat(getComputedStyle(node.parentElement).lineHeight) + 1, name + ': lines overlap')
        }
      }
    }
  }

  const holding = document.querySelector('a[href="/errors?tab=deferred"]')
  check(holding.innerText === (innerWidth <= 480 ? 'Holding bay' : 'Holding bay (deferred)'), 'wrong visible label')
  if (innerWidth <= 640 && getComputedStyle(document.documentElement).fontSize === '16px') {
    check(holding.closest('tr').getBoundingClientRect().height === 30, 'expected 28 px + 2 px separator')
  }
  return [...new Set(failures)]
}

function titleClearance() {
  const scroller = document.querySelector('.main-scroll')
  scroller.scrollTop = 0
  const title = document.createRange()
  title.selectNodeContents(document.querySelector('.postcards__title'))
  return document.querySelector('.bottom-nav').getBoundingClientRect().top - title.getClientRects()[0].bottom
}

const server = await createServer({ server: { host: '127.0.0.1', port: 0, proxy: {} }, logLevel: 'error' })
let browser
try {
  await server.listen()
  const url = `http://127.0.0.1:${server.httpServer.address().port}/test/board-layout/`
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' })
  const errors = []
  for (const locale of ['en-US', 'en-GB', 'nb-NO']) {
    const page = await browser.newPage({ locale, viewport: { width: 360, height: 740 } })
    page.on('pageerror', error => errors.push(error.message))
    for (const look of ['tv-cart', 'classic']) {
      await page.goto(url + '?look=' + look)
      const holding = page.getByRole('link', { name: 'Holding bay (deferred)', exact: true })
      await page.locator('.postcards__title').waitFor()
      const status = page.getByRole('columnheader', { name: 'Status', exact: true })
      for (const size of [16, 32]) {
        await page.evaluate(px => { document.documentElement.style.fontSize = px + 'px' }, size)
        for (const width of [320, 360, 375, 390, 480, 481, 640, 641, 768, 1280]) {
          await page.setViewportSize({ width, height: 740 })
          await holding.waitFor({ timeout: 3000 })
          await status.waitFor({ state: 'attached', timeout: 3000 })
          const failures = await page.evaluate(measure)
          if (size === 16 && [360, 480, 481, 640].includes(width)) {
            const clearance = await page.evaluate(titleClearance)
            if (clearance < 4) failures.push(`first title line clears the bottom bar by ${clearance}px`)
          }
          if (failures.length) errors.push(`${locale} ${look} ${width}px font ${size}px: ${failures.join(', ')}`)
        }
      }
      // A failed delivery request replaces a number and a short status
      // with two long strings. The route link must still be usable.
      await page.goto(url + '?fail-deliveries&look=' + look)
      const route = page.getByRole('row', { name: /New Discoveries Unknown Route status unavailable/ })
      await route.waitFor({ timeout: 3000 })
      for (const size of [16, 32]) {
        await page.evaluate(px => { document.documentElement.style.fontSize = px + 'px' }, size)
        for (const width of [320, 332, 360, 481]) {
          await page.setViewportSize({ width, height: 740 })
          const failures = await page.evaluate(measure)
          if (failures.length) errors.push(`${locale} ${look} missing deliveries ${width}px font ${size}px: ${failures.join(', ')}`)
        }
      }
    }
    await page.setViewportSize({ width: 360, height: 740 })
    await page.goto(url + '?scenario=offline')
    const icon = await page.locator('[role="alert"] p svg').boundingBox()
    if (icon.width !== 16 || icon.height !== 16) errors.push(`${locale} offline: ${icon.width}×${icon.height}`)
    await page.close()
  }
  if (errors.length) throw new Error(errors.join('\n'))
  console.log('PASS Board links, text reflow, compact rows, title clearance and offline icon', browser.version())
} finally {
  await browser?.close()
  await server.close()
}
