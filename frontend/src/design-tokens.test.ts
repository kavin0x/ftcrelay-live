import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import { DESIGN_TOKENS, GRID_PX } from './design-tokens'

const indexCss = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'index.css'),
  'utf8',
)

test('index.css defines canonical color tokens', () => {
  for (const [key, hex] of Object.entries(DESIGN_TOKENS)) {
    const cssName = key === 'blueD' ? '--blue-d' : `--${key.replace(/([A-Z])/g, '-$1').toLowerCase()}`
    expect(indexCss, cssName).toContain(`${cssName}:${hex}`)
  }
})

test('blueprint grid spacing on paper ground', () => {
  expect(indexCss).toContain(`background-size:${GRID_PX}px ${GRID_PX}px`)
})