import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const ROOT = join(import.meta.dirname, '.')

function* sourceFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, name.name)
    if (name.isDirectory()) {
      if (name.name === 'node_modules') continue
      yield* sourceFiles(p)
      continue
    }
    if (/\.(tsx?|css)$/.test(name.name) && !name.name.endsWith('.test.ts') && !name.name.endsWith('.test.tsx')) {
      yield p
    }
  }
}

const FABRICATED_STAT_PATTERNS = [
  /\b12\.5h\b/,
  /\b95%\b/,
  /testimonial/i,
  /case study/i,
  /as seen in/i,
  /volunteers logged \d+/i,
]

test('UI source has no fabricated proof stats or testimonial marketing', () => {
  const hits: string[] = []
  for (const file of sourceFiles(ROOT)) {
    const text = readFileSync(file, 'utf8')
    for (const re of FABRICATED_STAT_PATTERNS) {
      if (re.test(text)) hits.push(`${file}: ${re}`)
    }
  }
  expect(hits).toEqual([])
})