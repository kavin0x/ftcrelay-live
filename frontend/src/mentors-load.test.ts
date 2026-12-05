import { expect, test } from 'vitest'
import { mapMentorProfile, mentorHelpfulPct } from './mentors-load'

test('mapMentorProfile maps GraphQL stats', () => {
  const m = mapMentorProfile({
    userId: 'abc',
    bio: 'FTC programming',
    topics: ['Java', 'Autonomous'],
    verifiedHours: 12.5,
    thumbsUp: 9,
    thumbsDown: 1,
    user: { name: 'Sam Lee' },
  })
  expect(m).toEqual({
    id: 'abc',
    name: 'Sam Lee',
    bio: 'FTC programming',
    subjects: ['Java', 'Autonomous'],
    hours: 12.5,
    up: 9,
    down: 1,
  })
})

test('mentorHelpfulPct omits empty ratings', () => {
  expect(mentorHelpfulPct(0, 0)).toBe(null)
  expect(mentorHelpfulPct(9, 1)).toBe(90)
})