import {useState} from 'react'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {motion} from 'framer-motion'
import {Page} from '../components'
import {getPlayback} from './admin-media'
import {gql} from '../api'
import './app.css'

type QueueItem = {
  id: string
  meetingId: string
  durationSeconds: number | null
  reviewReasons: string[]
  status: string
  storageKey: string
  meetingScheduledStart: string
  mode: string
}
type Report = {id: string; reason: string | null; mentorName: string; meetingId: string}
type Hour = {id: string; minutes: number; meetingId: string; mentorId: string}
type InPerson = {id: string; partnerName: string; scheduledStart: string; locationName: string}
type Person = {id: string; name: string; email: string; role: string}

async function play(storageKey: string) {
  const blob = await getPlayback(storageKey)
  window.open(URL.createObjectURL(blob), '_blank')
}

function Exceptions() {
  const counts = useQuery({
    queryKey: ['exceptions'],
    queryFn: () => gql<{exceptionCounts: {reports: number; queued: number; pendingMentors: number}}>(`query { exceptionCounts { reports queued pendingMentors } }`),
  })
  const row = counts.data?.exceptionCounts
  return (
    <div className="card" style={{marginBottom: 16}}>
      <h3>Exceptions</h3>
      <p className="mut">Ordinary hours verify themselves. This is what still needs a person.</p>
      <p>{row ? `${row.reports} reports · ${row.queued} recordings · ${row.pendingMentors} mentor profiles` : 'Loading…'}</p>
    </div>
  )
}

export default function Admin() {
  const client = useQueryClient()
  const [msg, setMsg] = useState('')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const queue = useQuery({
    queryKey: ['queue'],
    queryFn: () => gql<{reviewQueue: QueueItem[]}>(`query { reviewQueue { id meetingId durationSeconds reviewReasons status storageKey meetingScheduledStart mode } }`),
  })
  const reports = useQuery({
    queryKey: ['reports'],
    queryFn: () => gql<{pendingDownvotes: Report[]}>(`query { pendingDownvotes { id reason mentorName meetingId } }`),
  })
  const inPerson = useQuery({
    queryKey: ['in-person'],
    queryFn: () => gql<{pendingInPerson: InPerson[]}>(`query { pendingInPerson { id partnerName scheduledStart locationName } }`),
  })
  const hours = useQuery({
    queryKey: ['verified'],
    queryFn: () => gql<{verifiedHours: Hour[]}>(`query { verifiedHours { id minutes meetingId mentorId } }`),
  })
  const people = useQuery({
    queryKey: ['users'],
    queryFn: () => gql<{users: Person[]}>(`query { users(limit: 40) { id name email role } }`),
  })
  const refresh = () => {
    void client.invalidateQueries({queryKey: ['queue']})
    void client.invalidateQueries({queryKey: ['reports']})
    void client.invalidateQueries({queryKey: ['in-person']})
    void client.invalidateQueries({queryKey: ['verified']})
    void client.invalidateQueries({queryKey: ['users']})
  }
  const csv = () => {
    const rows = hours.data?.verifiedHours ?? []
    const text = ['id,meeting,mentor,minutes', ...rows.map((row) => `${row.id},${row.meetingId},${row.mentorId},${row.minutes}`)].join('\n')
    const url = URL.createObjectURL(new Blob([text], {type: 'text/csv'}))
    const a = document.createElement('a')
    a.href = url
    a.download = 'verified-hours.csv'
    a.click()
  }
  return (
    <Page wide>
      <motion.div className="app-shell" initial={{opacity: 0, y: 8}} animate={{opacity: 1, y: 0}}>
        <h2>Admin</h2>
        <Exceptions />
        {msg && <p role="status">{msg}</p>}
        <div className="card">
          <h3>Recording queue</h3>
          {(queue.data?.reviewQueue ?? []).map((item) => (
            <div key={item.id} className="card" style={{marginTop: 12}}>
              <p>{new Date(item.meetingScheduledStart).toLocaleString()} · {item.mode} · {item.status}</p>
              <ul>{item.reviewReasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
              <div className="row">
                <button type="button" className="btn ghost" onClick={() => void gql(`mutation($id: ID!) { claimReview(recordingId: $id) { id } }`, {id: item.id}).then(refresh)}>Claim</button>
                <button type="button" className="btn" onClick={() => void gql(`mutation($id: ID!) { resolveReview(recordingId: $id, accept: true) { id } }`, {id: item.id}).then(refresh)}>Accept</button>
                <button type="button" className="btn ghost" onClick={() => void gql(`mutation($id: ID!) { resolveReview(recordingId: $id, accept: false) { id } }`, {id: item.id}).then(refresh)}>Reject</button>
                <button type="button" className="btn ghost" onClick={() => void play(item.storageKey)}>Play</button>
              </div>
            </div>
          ))}
          {(queue.data?.reviewQueue.length ?? 0) === 0 && <p className="mut">No recordings waiting.</p>}
        </div>
        <div className="card" style={{marginTop: 16}}>
          <h3>Reports</h3>
          {(reports.data?.pendingDownvotes ?? []).map((row) => (
            <div key={row.id} className="card" style={{marginTop: 12}}>
              <p><strong>{row.mentorName}</strong> · {row.reason}</p>
              <div className="row">
                <button type="button" className="btn ghost" onClick={() => void gql(`mutation($id: ID!) { reviewDownvote(id: $id, disposition: DISMISSED) { id } }`, {id: row.id}).then(refresh)}>Dismiss</button>
                <button type="button" className="btn ghost" onClick={() => void gql(`mutation($id: ID!) { reviewDownvote(id: $id, disposition: WARNED) { id } }`, {id: row.id}).then(refresh)}>Warn</button>
                <button type="button" className="btn" onClick={() => void gql(`mutation($id: ID!) { reviewDownvote(id: $id, disposition: ACTIONED) { id } }`, {id: row.id}).then(refresh)}>Suspend</button>
              </div>
            </div>
          ))}
        </div>
        <div className="card" style={{marginTop: 16}}>
          <h3>In-person hours</h3>
          {(inPerson.data?.pendingInPerson ?? []).map((row) => (
            <div key={row.id} className="card" style={{marginTop: 12}}>
              <p>{row.partnerName} · {row.locationName || 'No place named'} · {new Date(row.scheduledStart).toLocaleString()}</p>
              <div className="row">
                <button type="button" className="btn" onClick={() => void gql(`mutation($id: ID!) { acceptMeetingHours(meetingId: $id, accept: true) { id } }`, {id: row.id}).then(refresh).catch((err: Error) => setMsg(err.message))}>Accept hours</button>
                <button type="button" className="btn ghost" onClick={() => void gql(`mutation($id: ID!) { acceptMeetingHours(meetingId: $id, accept: false) { id } }`, {id: row.id}).then(refresh)}>Reject</button>
              </div>
            </div>
          ))}
          {(inPerson.data?.pendingInPerson.length ?? 0) === 0 && <p className="mut">No in-person sessions waiting on evidence.</p>}
        </div>
        <div className="card" style={{marginTop: 16}}>
          <h3>Sign off hours</h3>
          <button type="button" className="btn ghost" onClick={csv}>Download CSV</button>
          {(hours.data?.verifiedHours ?? []).map((row) => (
            <label key={row.id} style={{display: 'block'}}>
              <input type="checkbox" checked={picked.includes(row.id)} onChange={() => setPicked((cur) => cur.includes(row.id) ? cur.filter((id) => id !== row.id) : [...cur, row.id])} />
              {' '}{row.minutes} min · {row.meetingId.slice(0, 8)}
            </label>
          ))}
          <button type="button" className="btn" onClick={() => void gql(`mutation($ids: [ID!]!) { signOffHours(ids: $ids) { signedCount } }`, {ids: picked}).then(() => { setPicked([]); refresh() })}>Sign off selected</button>
          <button type="button" className="btn ghost" onClick={() => void gql(`mutation { signOffVerifiedBatch { signedCount } }`).then(() => { setMsg('Verified hours were signed off'); refresh() }).catch((err: Error) => setMsg(err.message))}>Sign off every verified hour</button>
        </div>
        <div className="card" style={{marginTop: 16}}>
          <h3>People</h3>
          {(people.data?.users ?? []).map((person) => (
            <p key={person.id}>{person.name} · {person.email} · {person.role}{' '}
              {person.role === 'MENTOR' && <button type="button" className="btn ghost" onClick={() => void gql(`mutation($id: ID!) { approveMentor(userId: $id, status: ACTIVE) }`, {id: person.id}).then(() => setMsg('Mentor approved'))}>Approve</button>}
              {person.role === 'MENTOR' && <button type="button" className="btn ghost" onClick={() => void gql(`mutation($id: ID!) { approveMentor(userId: $id, status: SUSPENDED) }`, {id: person.id})}>Suspend</button>}
              {person.role === 'MENTOR' && <button type="button" className="btn ghost" onClick={() => void gql(`mutation($id: ID!) { approveMentor(userId: $id, status: ACTIVE) }`, {id: person.id})}>Reinstate</button>}
              <button type="button" className="btn ghost" onClick={() => void gql<{issuePasswordReset: {code: string}}>(`mutation($id: ID!) { issuePasswordReset(userId: $id) { code } }`, {id: person.id}).then((data) => setMsg(`Reset code ${data.issuePasswordReset.code}`))}>Reset code</button>
            </p>
          ))}
        </div>
        <form className="card" style={{marginTop: 16}} onSubmit={(e) => {
          e.preventDefault()
          void gql(`mutation($email: String!, $password: String!, $name: String!) { createAdmin(email: $email, password: $password, name: $name) { id } }`, {email, password, name})
            .then(() => setMsg('Admin created'))
            .catch((err: Error) => setMsg(err.message))
        }}>
          <h3>Create admin</h3>
          <label htmlFor="admin-name">Name</label>
          <input id="admin-name" value={name} onChange={(e) => setName(e.target.value)} />
          <label htmlFor="admin-email">Email</label>
          <input id="admin-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <label htmlFor="admin-pw">Password</label>
          <input id="admin-pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <button className="btn" type="submit">Create admin</button>
        </form>
      </motion.div>
    </Page>
  )
}
