import {useState} from 'react'
import {Link} from 'react-router-dom'
import {useQuery} from '@tanstack/react-query'
import {gql} from '../api'
import {Page} from '../components'
import {useSession} from '../session'

type Hour = {id: string; minutes: number; status: string; meetingId: string}

const label: Record<string, string> = {PENDING: 'Pending', VERIFIED: 'Verified', SIGNED_OFF: 'Signed off'}

export default function Hours() {
  const {user} = useSession()
  const [msg, setMsg] = useState('')
  const hours = useQuery({
    queryKey: ['hours', user?.id],
    enabled: user?.role === 'MENTOR',
    queryFn: () => gql<{myVolunteerHours: Hour[]}>(`query { myVolunteerHours { id minutes status meetingId } }`),
  })
  const rows = hours.data?.myVolunteerHours ?? []
  const signed = rows.filter((row) => row.status === 'SIGNED_OFF').reduce((sum, row) => sum + row.minutes, 0)
  return (
    <Page>
      <h2>Hour ledger</h2>
      <p className="mut">Signed-off time can be printed as a certificate. The public check page shows the code and the hours, not your email.</p>
      {user?.role !== 'MENTOR' && <p>Hour certificates are issued to mentors. <Link to="/mentors">Find a mentor</Link></p>}
      {user?.role === 'MENTOR' && (
        <div className="card">
          <p className="stat">{(signed / 60).toFixed(1)}h signed off</p>
          {rows.length === 0 && <p className="mut">No sessions logged yet.</p>}
          {rows.map((row) => (
            <p key={row.id}>{label[row.status] ?? row.status} · {row.minutes} min · session {row.meetingId.slice(0, 8)}</p>
          ))}
          <button type="button" className="btn" onClick={() => {
            gql<{issueCertificate: {code: string}}>(`mutation { issueCertificate { code minutes } }`)
              .then((data) => setMsg(`/verify/${data.issueCertificate.code}`))
              .catch((err: Error) => setMsg(err.message))
          }}>Issue certificate</button>
          {msg.startsWith('/verify/') ? <p role="status">Share <Link to={msg}>{msg}</Link></p> : msg && <p role="status">{msg}</p>}
        </div>
      )}
    </Page>
  )
}
