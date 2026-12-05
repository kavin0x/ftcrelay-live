import {afterEach, expect, test, vi} from 'vitest'
import {gql} from './api'

afterEach(() => {
  vi.unstubAllGlobals()
})

test('gql sends the csrf header and returns data', async () => {
  document.cookie = 'ftc_csrf=abc'
  const fetchMock = vi.fn(async () => ({
    ok: true,
    json: async () => ({data: {me: {name: 'Ada'}}}),
  }))
  vi.stubGlobal('fetch', fetchMock)
  const data = await gql<{me: {name: string}}>('query { me { name } }')
  expect(data.me.name).toBe('Ada')
  const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  const init = call[1]
  expect((init.headers as Record<string, string>)['x-ftcrelay-csrf']).toBe('abc')
  expect(init.credentials).toBe('include')
})

test('gql surfaces GraphQL errors', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({errors: [{message: 'UNAUTHORIZED'}]}),
  })))
  await expect(gql('query { me { id } }')).rejects.toThrow('UNAUTHORIZED')
})
