// Test reader for this sheet's direct DesignApp frames only. Qualify any
// different syntax (especially instances with inherited props) before use.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { DesignAppProps } from '../../src/elyx/DesignApp'
import type { Scenario } from '../../src/elyx/fixtures'

export const root = resolve(import.meta.dirname, '../../..')
export const board = 'docs/design/elyx/board.elyx'
export const sheet = readFileSync(resolve(root, board), 'utf8')

function fields(body: string, key: string) {
  const value = body.match(new RegExp(key + ':\\s*(\\{[^{}]*\\})'))?.[1]
  if (!value) throw new Error('Missing ' + key)
  return JSON.parse(value.replace(/([{,]\s*)(\w+):/g, '$1"$2":').replace(/:\s*\.(true|false)/g, ':$1'))
}

export const frames = [...sheet.matchAll(/(?:^@with-context\(([^\n]+)\)\n)?^(\w+) = frame : app\.DesignApp \{([\s\S]*?)^\}/gm)].map(([, context, name, body]) => ({
  name, context,
  width: Number(body.match(/^  width: (\d+)px,/m)?.[1]),
  height: Number(body.match(/^  height: (\d+)px,/m)?.[1]),
  meta: fields(body, 'meta'),
  props: fields(body, 'props') as DesignAppProps & { scenario: Scenario; date: string },
}))
