import {useState} from 'react'
import {Link, useParams} from 'react-router-dom'
import {useQuery, useQueryClient} from '@tanstack/react-query'
import {gql, uploadFile} from '../api'
import {Page} from '../components'
import {useSession} from '../session'

type Conn = {id: string; mentorId: string; menteeId: string; status: string; intro: string; partnerName: string; waitlisted: boolean}
type Msg = {id: string; authorId: string; body: string; createdAt: string}

export default function Connections() {
  const {id} = useParams()
  const {user} = useSession()
  const client = useQueryClient()
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const list = useQuery({
    queryKey: ['connections'],
    queryFn: () => gql<{myConnections: Conn[]}>(`query { myConnections { id mentorId menteeId status intro partnerName waitlisted } }`),
  })
  const thread = useQuery({
    queryKey: ['messages', id],
    enabled: Boolean(id),
    queryFn: () => gql<{messages: Msg[]}>(`query($id: ID!) { messages(connectionId: $id) { id authorId body createdAt } }`, {id}),
  })
  const files = useQuery({
    queryKey: ['files', id],
    enabled: Boolean(id),
    queryFn: () => gql<{connectionFiles: {id: string; filename: string; storageKey: string}[]}>(`query($id: ID!) { connectionFiles(connectionId: $id) { id filename storageKey } }`, {id}),
  })
  const shares = useQuery({
    queryKey: ['shares', id],
    enabled: Boolean(id),
    queryFn: () => gql<{connectionShares: {id: string; field: string; value: string; fromUserId: string}[]}>(`query($id: ID!) { connectionShares(connectionId: $id) { id field value fromUserId } }`, {id}),
  })
  const current = list.data?.myConnections.find((row) => row.id === id)
  return (
    <Page>
      <h2>Connections</h2>
      <div className="grid">
        {(list.data?.myConnections ?? []).map((row) => (
          <Link key={row.id} to={`/connections/${row.id}`} className="card">
            <strong>{row.partnerName}</strong>
            <p className="mut">{row.waitlisted ? 'Waitlist' : row.status} · {row.intro}</p>
          </Link>
        ))}
      </div>
      {list.data?.myConnections.length === 0 && <p className="mut">Find a mentor and send an introduction.</p>}
      {current && (
        <div className="card" style={{marginTop: 18}}>
          <h3>Thread</h3>
          {(thread.data?.messages ?? []).map((msg) => (
            <p key={msg.id}><strong>{msg.authorId === user?.id ? 'You' : current.partnerName}:</strong> {msg.body}</p>
          ))}
          {current.status === 'REQUESTED' && user?.role === 'MENTOR' && (
            <div className="row">
              <button type="button" className="btn" onClick={() => void gql(`mutation($id: ID!) { respondConnection(id: $id, accept: true) { status } }`, {id: current.id}).then(() => client.invalidateQueries({queryKey: ['connections']}))}>Accept</button>
              <button type="button" className="btn ghost" onClick={() => {
                const reason = window.prompt('A short reason helps the mentee. Leave blank to skip.') ?? ''
                void gql(`mutation($id: ID!, $reason: String) { respondConnection(id: $id, accept: false, reason: $reason) { status } }`, {id: current.id, reason}).then(() => client.invalidateQueries({queryKey: ['connections']}))
              }}>Decline</button>
            </div>
          )}
          {current.status === 'ACTIVE' && (
            <form onSubmit={(e) => {
              e.preventDefault()
              setError('')
              gql(`mutation($id: ID!, $body: String!) { sendMessage(connectionId: $id, body: $body) { id } }`, {id: current.id, body})
                .then(() => { setBody(''); return client.invalidateQueries({queryKey: ['messages', id]}) })
                .catch((err: Error) => setError(err.message))
            }}>
              <label htmlFor="msg">Message</label>
              <textarea id="msg" value={body} onChange={(e) => setBody(e.target.value)} />
              <button className="btn" type="submit">Send</button>
            </form>
          )}
          {current.status === 'ACTIVE' && (
            <label style={{display: 'block', marginTop: 12}}>
              Share a file
              <input type="file" onChange={(e) => {
                const file = e.target.files?.[0]
                if (!file) return
                void uploadFile({purpose: 'SHARED', filename: file.name, contentType: file.type || 'application/pdf', file, connectionId: current.id})
                  .catch((err: Error) => setError(err.message))
              }} />
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          {(files.data?.connectionFiles ?? []).map((file) => <p key={file.id}>{file.filename}</p>)}
          {(shares.data?.connectionShares ?? []).map((share) => <p key={share.id}>{share.field}: {share.value}</p>)}
          {current.status === 'ACTIVE' && (
            <button type="button" className="btn ghost" onClick={() => void gql(`mutation($id: ID!) { endConnection(id: $id) { status } }`, {id: current.id}).then(() => client.invalidateQueries({queryKey: ['connections']}))}>End mentorship</button>
          )}
        </div>
      )}
    </Page>
  )
}
