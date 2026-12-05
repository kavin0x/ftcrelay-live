import {Link} from 'react-router-dom'
import {Page} from '../components'

export default function NotFound() {
  return (
    <Page>
      <h2>Page not found</h2>
      <p className="mut">That address is not part of FTCRelay.</p>
      <Link to="/" className="btn">Back home</Link>
    </Page>
  )
}
