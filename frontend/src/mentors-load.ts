import { gql } from './api'
import type { Mentor } from './data'

type MentorProfileGql = {
  userId: string
  bio: string
  topics: string[]
  verifiedHours: number
  thumbsUp: number
  thumbsDown: number
  user: { name: string }
}

export const MENTOR_PROFILE_FIELDS = `
  userId
  bio
  topics
  verifiedHours
  thumbsUp
  thumbsDown
  user { name }
`

export function mapMentorProfile(row: MentorProfileGql): Mentor {
  return {
    id: row.userId,
    name: row.user.name,
    bio: row.bio,
    subjects: row.topics,
    up: row.thumbsUp,
    down: row.thumbsDown,
    hours: row.verifiedHours,
  }
}

export function mentorHelpfulPct(up: number, down: number) {
  const total = up + down
  return total ? Math.round((up / total) * 100) : null
}

export async function fetchMentorProfiles(search?: string, topic?: string): Promise<Mentor[]> {
  const data = await gql<{ mentors: MentorProfileGql[] }>(
    `query($search: String, $topic: String) { mentors(search: $search, topic: $topic, limit: 48) { ${MENTOR_PROFILE_FIELDS} } }`,
    { search: search?.trim() || null, topic: topic || null },
  )
  return data.mentors.map(mapMentorProfile)
}

export async function fetchMentorProfile(id: string): Promise<Mentor | null> {
  const data = await gql<{ mentor: MentorProfileGql | null }>(
    `query($id: ID!) { mentor(id: $id) { ${MENTOR_PROFILE_FIELDS} } }`,
    { id },
  )
  return data.mentor ? mapMentorProfile(data.mentor) : null
}