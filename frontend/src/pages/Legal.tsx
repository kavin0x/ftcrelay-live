import {Link, useParams} from 'react-router-dom'
import {Page} from '../components'

const pages: Record<string, {title: string; body: string[]}> = {
  terms: {
    title: 'Terms',
    body: [
      'FTCRelay is a volunteer mentoring log for FIRST Tech Challenge teams. There is no payment. Hours count only after a recording or in-person evidence is reviewed and an admin signs them off.',
      'You are responsible for the sessions you book and for telling the truth about who attended. Accounts that farm hours or harass other people can be suspended.',
    ],
  },
  privacy: {
    title: 'Privacy',
    body: [
      'We store your name, email, birthday, timezone, messages, session notes, and files you upload. Email is shown only to you and admins.',
      'Recordings and evidence stay in this deployment’s private storage. Admins can open them to verify hours. Password reset is a code from an admin. Nothing is emailed.',
    ],
  },
  recording: {
    title: 'Recording and minors',
    body: [
      'Online sessions are recorded in the browser: the meeting tab plus the microphone. The file uploads straight to storage. Both people consent in the app before check-in.',
      'If your birthday says you are under 18, a guardian’s name is recorded before you can join. You cannot share a phone number or personal email with an adult. Meet in a public place for in-person sessions.',
    ],
  },
  safeguarding: {
    title: 'Safeguarding',
    body: [
      'Anyone under 13 cannot create an account. Teens need a guardian on file before a session. A safety report pauses new requests until an admin looks at it.',
      'Use the report button when a session or message feels wrong. Admins see the exception, not every ordinary hour.',
    ],
  },
}

export default function Legal() {
  const {page} = useParams()
  const doc = pages[page ?? '']
  if (!doc) {
    return <Page><p>That page is not here. <Link to="/legal/terms">Terms</Link></p></Page>
  }
  return (
    <Page>
      <h2>{doc.title}</h2>
      {doc.body.map((p) => <p key={p}>{p}</p>)}
      <p className="mut"><Link to="/legal/terms">Terms</Link> · <Link to="/legal/privacy">Privacy</Link> · <Link to="/legal/recording">Recording</Link> · <Link to="/legal/safeguarding">Safeguarding</Link></p>
    </Page>
  )
}
