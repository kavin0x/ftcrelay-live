import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import { PRODUCT, TAGLINE } from './brand'

/** Confirmed product routes (must match App.tsx). */
export const PRODUCT_ROUTES = [
  '/',
  '/login',
  '/signup',
  '/dashboard',
  '/mentors',
  '/mentors/:id',
  '/record',
  '/admin',
] as const

const appTsx = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'App.tsx'),
  'utf8',
)

test('brand constants', () => {
  expect(PRODUCT).toBe('FTCRelay')
  expect(TAGLINE).toContain('recorded sessions')
  expect(TAGLINE).toContain('verified volunteer hours')
})

test('App exposes all product routes', () => {
  for (const path of PRODUCT_ROUTES) {
    const lit = path.replace(':id', ':id')
    expect(appTsx, path).toMatch(new RegExp(`path="${lit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`))
  }
})