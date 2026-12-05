import {useQuery} from '@tanstack/react-query'
import {Link} from 'react-router-dom'
import {Page, Rise} from '../components'
import {gql} from '../api'
import {useSession} from '../session'
import './app.css'

type Meeting = {id: string; status: string; scheduledStart: string; partnerName: string; mode: string}
type Hour = {id: string; minutes: number; status: string; meetingId: string}

export default function Dashboard() {
  const {user} = useSession()
  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: () => gql<{siteSettings: {hourGoal: number}}>(`query { siteSettings { hourGoal minSessionMinutes } }`),
  })
  const meetings = useQuery({
    queryKey: ['meetings', user?.id],
    queryFn: () => gql<{myMeetings: Meeting[]}>(`query { myMeetings { id status scheduledStart partnerName mode } }`),
  })
  const hours = useQuery({
    queryKey: ['hours', user?.id],
    enabled: user?.role === 'MENTOR',
    queryFn: () => gql<{myVolunteerHours: Hour[]}>(`query { myVolunteerHours { id minutes status meetingId } }`),
  })
  const ratings = useQuery({
    queryKey: ['ratings', user?.id],
    queryFn: () => gql<{myRatings: {vote: string}[]}>(`query { myRatings { vote } }`),
  })
  const goal = settings.data?.siteSettings.hourGoal ?? 50
  const logged = (hours.data?.myVolunteerHours ?? []).filter((row) => row.status !== 'PENDING').reduce((sum, row) => sum + row.minutes, 0) / 60
  const votes = ratings.data?.myRatings ?? []
  const satisfaction = votes.length ? Math.round(100 * votes.filter((v) => v.vote === 'UP').length / votes.length) : null
  const upcoming = (meetings.data?.myMeetings ?? []).filter((row) => row.status === 'SCHEDULED' || row.status === 'REQUESTED' || row.status === 'LIVE')
  return (
    <Page>
      <div className="app-shell">
        <header className="dash-head">
          <div>
            <h2>Dashboard</h2>
            <p className="dash-greet">{user?.name}, your sessions and hours.</p>
          </div>
          <Link to="/mentors" className="btn">Find a mentor</Link>
        </header>
        <div className="grid">
          <Rise><div className="card stat-card"><div className="mut">Verified hours</div><div className="stat-val">{logged.toFixed(1)}h</div><div className="stat-delta">{(goal - logged).toFixed(1)}h left of the {goal}h goal</div></div></Rise>
          <Rise i={1}><div className="card stat-card"><div className="mut">Sessions</div><div className="stat-val">{meetings.data?.myMeetings.length ?? 0}</div></div></Rise>
          <Rise i={2}><div className="card stat-card"><div className="mut">Satisfaction</div><div className="stat-val">{satisfaction == null ? '—' : `${satisfaction}%`}</div><div className="stat-delta">{satisfaction == null ? 'No ratings yet' : 'From session ratings'}</div></div></Rise>
        </div>
        {user?.role === 'MENTOR' && (
          <div className="card" id="hour-record">
            <h3>Hour record</h3>
            <p className="mut">Print this page for your nonprofit. Only verified and signed-off time is listed.</p>
            {(hours.data?.myVolunteerHours ?? []).filter((row) => row.status !== 'PENDING').map((row) => (
              <p key={row.id}>{user.name} · {row.minutes} min · {row.status} · session {row.meetingId.slice(0, 8)}</p>
            ))}
            <button type="button" className="btn ghost" onClick={() => window.print()}>Print certificate</button>
          </div>
        )}
        <div className="card">
          <h3>Coming up</h3>
          {upcoming.length === 0 && <p className="mut">Nothing scheduled. Connect with a mentor and book a time.</p>}
          {upcoming.map((row) => (
            <p key={row.id}><Link to={`/meetings/${row.id}`}>{row.partnerName}</Link> · {row.mode === 'IN_PERSON' ? 'In person' : 'Online'} · {new Date(row.scheduledStart).toLocaleString()} · {row.status}</p>
          ))}
        </div>
      </div>
    </Page>
  )
}
