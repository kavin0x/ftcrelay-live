import {useEffect, useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {gql} from '../api'
import {Page} from '../components'
import {useSession} from '../session'

export default function Account() {
  const {user, refresh, logout} = useSession()
  const client = useQueryClient()
  const [msg, setMsg] = useState('')
  const [name, setName] = useState(user?.name ?? '')
  const [timezone, setTimezone] = useState(user?.timezone ?? 'UTC')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [guardian, setGuardian] = useState('')
  const [bio, setBio] = useState('')
  const [headline, setHeadline] = useState('')
  const [topics, setTopics] = useState('')
  const [city, setCity] = useState('')
  const [link, setLink] = useState('')
  const [team, setTeam] = useState('')
  const [goals, setGoals] = useState('')
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5])
  const [startMinute, setStartMinute] = useState(16 * 60)
  const [endMinute, setEndMinute] = useState(20 * 60)
  const profile = useQuery({
    queryKey: ['my-mentor'],
    enabled: user?.role === 'MENTOR',
    queryFn: () => gql<{myMentorProfile: {headline: string; bio: string; status: string; topics: string[]; city: string; meetingLink: string} | null}>(
      `query { myMentorProfile { headline bio status topics city meetingLink } }`,
    ),
  })

  useEffect(() => {
    const row = profile.data?.myMentorProfile
    if (!row) return
    setHeadline(row.headline)
    setBio(row.bio)
    setTopics(row.topics.join(', '))
    setCity(row.city)
    setLink(row.meetingLink)
  }, [profile.data])

  const run = (work: Promise<unknown>) => {
    setMsg('')
    work.then(() => setMsg('Saved.')).catch((err: Error) => setMsg(err.message))
  }

  return (
    <Page>
      <h2>Account</h2>
      <p className="mut">{user?.email} · {user?.role}</p>
      {msg && <p role="status">{msg}</p>}
      <form className="card" onSubmit={(e) => { e.preventDefault(); run(gql(`mutation($name: String!, $timezone: String!) { updateAccount(name: $name, timezone: $timezone) { id } }`, {name, timezone}).then(() => refresh())) }}>
        <h3>Profile</h3>
        <label htmlFor="acct-name">Name</label>
        <input id="acct-name" value={name} onChange={(e) => setName(e.target.value)} />
          <label htmlFor="acct-tz">Timezone</label>
          <input id="acct-tz" value={timezone} onChange={(e) => setTimezone(e.target.value)} list="tz-list" />
          <datalist id="tz-list">
            {['UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles'].map((zone) => <option key={zone} value={zone} />)}
          </datalist>
        <button className="btn" type="submit">Save</button>
      </form>
      {user?.isMinor && !user.guardianConsented && (
        <form className="card" style={{marginTop: 16}} onSubmit={(e) => { e.preventDefault(); run(gql(`mutation($name: String!) { recordGuardianConsent(guardianName: $name) }`, {name: guardian}).then(() => refresh())) }}>
          <h3>Guardian consent</h3>
          <p className="mut">A parent or guardian must agree before you join a session.</p>
          <label htmlFor="guardian">Guardian name</label>
          <input id="guardian" value={guardian} onChange={(e) => setGuardian(e.target.value)} />
          <button className="btn" type="submit">Record consent</button>
        </form>
      )}
      {user?.role === 'MENTEE' && (
        <form className="card" style={{marginTop: 16}} onSubmit={(e) => {
          e.preventDefault()
          run(gql(`mutation($team: String!, $goals: String!) { updateMenteeProfile(teamNumber: $team, goals: $goals) { userId } }`, {team, goals}))
        }}>
          <h3>Mentee profile</h3>
          <label htmlFor="team">Team number</label>
          <input id="team" value={team} onChange={(e) => setTeam(e.target.value)} />
          <label htmlFor="goals">What you want help with</label>
          <textarea id="goals" rows={3} value={goals} onChange={(e) => setGoals(e.target.value)} />
          <button className="btn" type="submit">Save mentee profile</button>
        </form>
      )}
      {user?.role === 'MENTOR' && (
        <form className="card" style={{marginTop: 16}} onSubmit={(e) => {
          e.preventDefault()
          const topicsList = topics.split(',').map((s) => s.trim()).filter(Boolean)
          const exists = profile.data?.myMentorProfile
          const query = exists
            ? `mutation($bio: String!, $headline: String!, $topics: [String!]!, $city: String!, $link: String!) { updateMentorProfile(bio: $bio, headline: $headline, topics: $topics, city: $city, meetingLink: $link) { userId } }`
            : `mutation($bio: String!, $headline: String!, $topics: [String!]!, $city: String!, $link: String!) { createMentorProfile(bio: $bio, headline: $headline, topics: $topics, city: $city, meetingLink: $link) { userId status } }`
          run(gql(query, {bio, headline, topics: topicsList, city, link}).then(() => client.invalidateQueries({queryKey: ['my-mentor']})))
        }}>
          <h3>Mentor profile {profile.data?.myMentorProfile ? `· ${profile.data.myMentorProfile.status}` : ''}</h3>
          <p className="mut">New profiles stay pending until an admin approves them.</p>
          <label htmlFor="headline">Headline</label>
          <input id="headline" value={headline} onChange={(e) => setHeadline(e.target.value)} />
          <label htmlFor="bio">Bio</label>
          <textarea id="bio" rows={4} value={bio} onChange={(e) => setBio(e.target.value)} />
          <label htmlFor="topics">Topics, comma separated</label>
          <input id="topics" value={topics} onChange={(e) => setTopics(e.target.value)} />
          <label htmlFor="city">City or region</label>
          <input id="city" value={city} onChange={(e) => setCity(e.target.value)} />
          <label htmlFor="link">Default meeting link</label>
          <input id="link" value={link} onChange={(e) => setLink(e.target.value)} />
          <button className="btn" type="submit">{profile.data?.myMentorProfile ? 'Update profile' : 'Publish profile'}</button>
        </form>
      )}
      {user?.role === 'MENTOR' && (
        <form className="card" style={{marginTop: 16}} onSubmit={(e) => {
          e.preventDefault()
          if (endMinute <= startMinute) {
            setMsg('End time has to be after the start.')
            return
          }
          run(gql(
            `mutation($days: [Int!]!, $starts: [Int!]!, $ends: [Int!]!) { setAvailability(weekdays: $days, startMinutes: $starts, endMinutes: $ends) { id } }`,
            {days, starts: days.map(() => startMinute), ends: days.map(() => endMinute)},
          ))
        }}>
          <h3>Weekly availability</h3>
          <p className="mut">Pick the days you can meet. Times are minutes from midnight in your timezone.</p>
          <div className="row" style={{flexWrap: 'wrap', marginBottom: 12}}>
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((label, index) => (
              <label key={label} style={{display: 'flex', gap: 6, alignItems: 'center'}}>
                <input type="checkbox" checked={days.includes(index)} onChange={() => setDays((cur) => cur.includes(index) ? cur.filter((day) => day !== index) : [...cur, index].sort())} />
                {label}
              </label>
            ))}
          </div>
          <label htmlFor="start-min">Start minute</label>
          <input id="start-min" type="number" min={0} max={1439} value={startMinute} onChange={(e) => setStartMinute(Number(e.target.value))} />
          <label htmlFor="end-min">End minute</label>
          <input id="end-min" type="number" min={1} max={1440} value={endMinute} onChange={(e) => setEndMinute(Number(e.target.value))} />
          <button className="btn" type="submit">Save availability</button>
        </form>
      )}
      <form className="card" style={{marginTop: 16}} onSubmit={(e) => { e.preventDefault(); run(gql(`mutation($current: String!, $next: String!) { changePassword(current: $current, next: $next) }`, {current, next}).then(() => refresh())) }}>
        <h3>Password</h3>
        <label htmlFor="cur">Current password</label>
        <input id="cur" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        <label htmlFor="next">New password</label>
        <input id="next" type="password" value={next} onChange={(e) => setNext(e.target.value)} />
        <button className="btn" type="submit">Change password</button>
      </form>
      {user?.role !== 'ADMIN' && (
        <button type="button" className="btn ghost" style={{marginTop: 16}} onClick={() => {
          if (confirm('Delete this account? Sessions you already logged stay for the hour record.')) {
            void gql(`mutation { deleteAccount }`).then(() => logout())
          }
        }}>Delete account</button>
      )}
    </Page>
  )
}
