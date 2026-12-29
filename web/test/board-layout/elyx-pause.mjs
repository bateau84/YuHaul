// Optional integration check. Compare the real Elyx raster to a browser
// rendering the same desktop fixture without renderer-compat.css.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { board, frames, root } from './sheet.ts'

async function compare(png) {
  const image = new Image()
  image.src = 'data:image/png;base64,' + png
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, 0, 0)
  const { data } = ctx.getImageData(0, 0, image.width, image.height)
  const rgb = (x, y) => {
    const i = 4 * (y * image.width + x)
    return `rgb(${data[i]}, ${data[i + 1]}, ${data[i + 2]})`
  }
  // Find the top of the sky at the centre of the stage, clear of the
  // heading, figure and controls. Elyx may include a 1px canvas border.
  const stage = document.querySelector('.yu-stage').getBoundingClientRect()
  const x = Math.round(stage.left + stage.width / 2)
  let top = Math.round(stage.top) - 12
  const paper = rgb(x, top)
  while (top < stage.bottom && rgb(x, top) === paper) top++

  return ['pause', 'label'].map(part => {
    const element = document.querySelector('.yu-stage__' + part)
    const box = element.getBoundingClientRect()
    const fill = getComputedStyle(element).backgroundColor
    const browser = box.top - stage.top
    // Ignore antialiasing and isolated pixels. The round button first
    // contains six solid pixels about one row below its bounding box.
    for (let y = top; y < top + stage.height; y++) {
      let count = 0
      for (let x = Math.round(box.left); x < box.right; x++) {
        if (rgb(x, y) === fill) count++
      }
      if (count >= 6) return { part, browser, elyx: y - top }
    }
    return { part, browser, elyx: null }
  })
}

const desktop = frames.filter(f => f.name.endsWith('Desktop'))
assert.equal(desktop.length, 8)
const server = await createServer({ server: { host: '127.0.0.1', port: 0, proxy: {} }, logLevel: 'error' })
let browser
try {
  await server.listen()
  const url = `http://127.0.0.1:${server.httpServer.address().port}/test/board-layout/`
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' })
  const page = await browser.newPage({ locale: 'en-US' })
  const errors = []
  for (const { name, width, height, props } of desktop) {
    const { scenario, date, motion, look } = props
    await page.setViewportSize({ width, height })
    await page.goto(url + '?' + new URLSearchParams({ scenario, date, motion, look }))
    await page.getByRole('button', { name: 'Pause animation' }).waitFor()
    const png = execFileSync(process.env.ELYX_BIN || 'elyx', ['render', board, '--ref', name, '--no-annotations', '-o', '-'],
      { cwd: root, timeout: 120_000, maxBuffer: 8 * 1024 * 1024 })
    const measurements = await page.evaluate(compare, png.toString('base64'))
    console.log(name, measurements)
    for (const { part, browser, elyx } of measurements) {
      if ((part === 'pause' && browser !== 10) || elyx === null || Math.abs(elyx - browser) > 1) {
        errors.push(`${name} ${part} offset from stage top: browser ${browser}px, Elyx ${elyx ?? 'missing'}`)
      }
    }
  }
  if (errors.length) throw new Error(errors.join('\n'))
  console.log('PASS desktop Pause and mood label positions', browser.version())
} finally {
  await browser?.close()
  await server.close()
}
