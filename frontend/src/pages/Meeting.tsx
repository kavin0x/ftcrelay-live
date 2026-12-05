import {useState} from 'react'
import {Link, useParams} from 'react-router-dom'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {gql, uploadFile} from '../api'
import {Page} from '../components'
import {useSession} from '../session'

type Meet = {
  id: string
  status: string
  mode: string
  scheduledStart: string
  scheduledEnd: string
  meetingLink: string
  locationName: string
  locationAddress: string
  checkinCode: string | null
  mentorCheckedIn: boolean
  menteeCheckedIn: boolean
  mentorCheckedOut: boolean
  menteeCheckedOut: boolean
  mentorConsented: boolean
  menteeConsented: boolean
  partnerName: string
  mentorId: string
}

export default function Meeting() {
  const {id} = useParams()
  const {user} = useSession()
  const client = useQueryClient()
  const [code, setCode] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const query = useQuery({
    queryKey: ['meeting', id],
    refetchInterval: 15_000,
    queryFn: () => gql<{meeting: Meet | null}>(
      `query($id: ID!) { meeting(id: $id) { id status mode scheduledStart scheduledEnd meetingLink locationName locationAddress checkinCode mentorCheckedIn menteeCheckedIn mentorCheckedOut menteeCheckedOut mentorConsented menteeConsented partnerName mentorId } }`,
      {id},
    ),
  })
  const notes = useQuery({
    queryKey: ['notes', id],
    queryFn: () => gql<{notes: {id: string; body: string}[]}>(`query($id: ID!) { notes(meetingId: $id) { id body } }`, {id}),
  })
  const meeting = query.data?.meeting
  const act = (queryText: string, variables: Record<string, unknown>) => {
    setError('')
    gql(queryText, variables)
      .then(() => client.invalidateQueries({queryKey: ['meeting', id]}))
      .catch((err: Error) => setError(err.message))
  }
  if (!meeting) return <Page><p className="mut">{query.isLoading ? 'Loading…' : 'Meeting not found.'}</p></Page>
  const mine = user?.id === meeting.mentorId
  const labels: Record<string, string> = {
    REQUESTED: 'Waiting on the mentor',
    SCHEDULED: 'On the calendar',
    LIVE: 'Happening now',
    ENDED: 'Finished',
    CANCELLED: 'Cancelled',
    DECLINED: 'Declined',
  }
  const iConsented = mine ? meeting.mentorConsented : meeting.menteeConsented
  return (
    <Page>
      <h2>{meeting.partnerName}</h2>
      <p className="mut">{meeting.mode === 'ONLINE' ? 'Online' : 'In person'} · {labels[meeting.status] ?? meeting.status} · {new Date(meeting.scheduledStart).toLocaleString()}</p>
      {error && <p role="alert">{error}</p>}
      {meeting.meetingLink && <p><a href={meeting.meetingLink}>Open the call</a></p>}
      {meeting.locationName && <p>{meeting.locationName}<br />{meeting.locationAddress}</p>}
      {mine && meeting.checkinCode && <p>Check-in code <strong className="mono">{meeting.checkinCode}</strong>. Read it to the other person. Do not post it.</p>}
      <div className="row" style={{flexWrap: 'wrap'}}>
        {!iConsented && <button type="button" className="btn ghost" onClick={() => act(`mutation($id: ID!) { recordConsent(meetingId: $id) }`, {id: meeting.id})}>I consent</button>}
        {meeting.status === 'REQUESTED' && mine && <button type="button" className="btn" onClick={() => act(`mutation($id: ID!) { respondMeeting(meetingId: $id, accept: true) { id } }`, {id: meeting.id})}>Accept</button>}
        {(meeting.status === 'REQUESTED' || meeting.status === 'SCHEDULED') && <button type="button" className="btn ghost" onClick={() => act(`mutation($id: ID!) { cancelMeeting(meetingId: $id) { id } }`, {id: meeting.id})}>Cancel</button>}
        <button type="button" className="btn ghost" onClick={() => {
          void gql<{meetingCalendar: string}>(`query($id: ID!) { meetingCalendar(id: $id) }`, {id: meeting.id}).then((data) => {
            const blob = new Blob([data.meetingCalendar], {type: 'text/calendar'})
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = 'session.ics'
            a.click()
          })
        }}>Download calendar</button>
      </div>
      <p className="mut">Mentor in: {meeting.mentorCheckedIn ? 'yes' : 'no'} · Mentee in: {meeting.menteeCheckedIn ? 'yes' : 'no'} · Consent {meeting.mentorConsented && meeting.menteeConsented ? 'from both' : 'still needed'}</p>
      {(meeting.status === 'SCHEDULED' || meeting.status === 'LIVE') && (
        <form className="card" style={{marginTop: 16}} onSubmit={(e) => { e.preventDefault(); act(`mutation($id: ID!, $code: String!) { checkIn(meetingId: $id, code: $code) { status } }`, {id: meeting.id, code}) }}>
          <h3>Check in</h3>
          <label htmlFor="code">Code from the mentor</label>
          <input id="code" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" />
          <button className="btn" type="submit">Check in</button>
          <button type="button" className="btn ghost" onClick={() => act(`mutation($id: ID!, $code: String!) { checkOut(meetingId: $id, code: $code) { status } }`, {id: meeting.id, code})}>Check out</button>
        </form>
      )}
      {meeting.status === 'ENDED' && !mine && (
        <button type="button" className="btn ghost" style={{marginTop: 12}} onClick={() => act(`mutation($id: ID!) { confirmAttendance(meetingId: $id) }`, {id: meeting.id})}>I was there</button>
      )}
      {(meeting.status === 'LIVE' || meeting.status === 'ENDED') && (
        <button type="button" className="btn ghost" style={{marginTop: 12, marginLeft: 8}} onClick={() => {
          void gql<{draftSessionSummary: string}>(`mutation($id: ID!) { draftSessionSummary(meetingId: $id) }`, {id: meeting.id})
            .then((data) => { setNote(data.draftSessionSummary); setError('') })
            .catch((err: Error) => setError(err.message))
        }}>Draft a summary</button>
      )}
      {meeting.status === 'ENDED' && meeting.mode === 'ONLINE' && mine && <Link className="btn" to={`/record?meeting=${meeting.id}`}>Upload the recording</Link>}
      {meeting.mode === 'IN_PERSON' && (meeting.status === 'LIVE' || meeting.status === 'ENDED') && (
        <label className="card" style={{display: 'block', marginTop: 16}}>
          Evidence photo, sheet, or file
          <input type="file" onChange={(e) => {
            const file = e.target.files?.[0]
            if (!file) return
            void uploadFile({purpose: 'EVIDENCE', filename: file.name, contentType: file.type || 'application/pdf', file, meetingId: meeting.id}).catch((err: Error) => setError(err.message))
          }} />
        </label>
      )}
      <form className="card" style={{marginTop: 16}} onSubmit={(e) => {
        e.preventDefault()
        const body = note
        setError('')
        gql(`mutation($id: ID!, $body: String!) { addNote(meetingId: $id, body: $body) { id } }`, {id: meeting.id, body})
          .then(() => { setNote(''); return client.invalidateQueries({queryKey: ['notes', id]}) })
          .catch((err: Error) => setError(err.message))
      }}>
        <h3>Notes</h3>
        {(notes.data?.notes ?? []).map((row) => <p key={row.id}>{row.body}</p>)}
        <label htmlFor="note">Add a note</label>
        <textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="btn" type="submit">Save note</button>
      </form>
    </Page>
  )
}
