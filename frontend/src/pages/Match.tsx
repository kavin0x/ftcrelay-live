import {Link} from 'react-router-dom'
import {Page} from '../components'

const needs = ['Java', 'Onshape', 'Drive train', 'Autonomous', 'Outreach', 'Scouting', 'Strategy', 'Judging']

export default function Match() {
  return (
    <Page>
      <h2>What are you stuck on?</h2>
      <p className="mut">Pick one subject. Mentors who list it show up first.</p>
      <div className="row" style={{flexWrap: 'wrap', marginTop: 18}}>
        {needs.map((topic) => (
          <Link key={topic} className="btn ghost" to={`/mentors?topic=${encodeURIComponent(topic)}`}>{topic}</Link>
        ))}
      </div>
    </Page>
  )
}
