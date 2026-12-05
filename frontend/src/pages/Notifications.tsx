import {useQuery, useQueryClient} from '@tanstack/react-query'
import {Link} from 'react-router-dom'
import {gql} from '../api'
import {Page} from '../components'

type Note = {id: string; kind: string; body: string; href: string; read: boolean; createdAt: string}

export default function Notifications() {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['notifications'],
    queryFn: () => gql<{notifications: Note[]}>(`query { notifications { id kind body href read createdAt } }`),
  })
  const rows = query.data?.notifications ?? []
  return (
    <Page>
      <h2>Alerts</h2>
      <p className="mut">Session requests, reminders, and review results show up here. Nothing is emailed.</p>
      {query.isError && <p role="alert">{(query.error as Error).message}</p>}
      {rows.length === 0 && <p className="mut">No alerts yet.</p>}
      <ul style={{listStyle: 'none', padding: 0}}>
        {rows.map((row) => (
          <li key={row.id} className="card" style={{marginBottom: 12}}>
            <p style={{margin: 0}}>{row.body}</p>
            <p className="mut">{new Date(row.createdAt).toLocaleString()} · {row.kind}</p>
            {row.href && <Link to={row.href}>Open</Link>}
            {!row.read && (
              <button type="button" className="btn ghost" onClick={() => {
                void gql(`mutation($ids: [ID!]!) { markNotificationsRead(ids: $ids) }`, {ids: [row.id]}).then(() => client.invalidateQueries({queryKey: ['notifications']}))
              }}>Mark read</button>
            )}
          </li>
        ))}
      </ul>
    </Page>
  )
}
