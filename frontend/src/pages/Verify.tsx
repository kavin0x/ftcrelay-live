import {useParams} from 'react-router-dom'
import {useQuery} from '@tanstack/react-query'
import {gql} from '../api'
import {Page} from '../components'

export default function Verify() {
  const {code} = useParams()
  const query = useQuery({
    queryKey: ['cert', code],
    queryFn: () => gql<{verifyCertificate: {code: string; minutes: number; periodFrom: string; periodTo: string} | null}>(
      `query($code: String!) { verifyCertificate(code: $code) { code minutes periodFrom periodTo } }`,
      {code},
    ),
  })
  const row = query.data?.verifyCertificate
  return (
    <Page>
      <h2>Check a certificate</h2>
      {query.isLoading && <p className="mut">Looking up that code…</p>}
      {!query.isLoading && !row && <p>No certificate matches that code.</p>}
      {row && (
        <div className="card">
          <p className="stat">{(row.minutes / 60).toFixed(1)}h</p>
          <p>Code <span className="mono">{row.code}</span></p>
          <p className="mut">Issued for sessions signed off on this deployment. Names are not on this page.</p>
        </div>
      )}
    </Page>
  )
}
