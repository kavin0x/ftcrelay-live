import {expect, test} from 'vitest'
import {heroEyebrow, hasTeamBranding} from './brand'

test('default hero eyebrow is global', () => {
  expect(hasTeamBranding).toBe(false)
  expect(heroEyebrow()).toBe('Built for FTC teams worldwide')
})