import {Link} from 'react-router-dom'
import {useQuery} from '@tanstack/react-query'
import {gql} from '../api'
import {Page} from '../components'

export default function Saved() {
  const query = useQuery({
    queryKey: ['saved'],
    queryFn: () => gql<{savedMentorIds: string[]}>(`query { savedMentorIds }`),
  })
  const ids = query.data?.savedMentorIds ?? []
  return (
    <Page>
      <h2>Saved mentors</h2>
      {query.isLoading && <p className="mut">Loading…</p>}
      {!query.isLoading && ids.length === 0 && <p className="mut">Save a mentor from their profile. Nothing is here yet.</p>}
      {ids.map((id) => <p key={id}><Link to={`/mentors/${id}`}>Open mentor</Link></p>)}
    </Page>
  )
}
