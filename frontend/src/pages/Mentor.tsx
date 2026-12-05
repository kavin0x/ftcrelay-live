import {useEffect,useState} from 'react'
import {useParams} from 'react-router-dom'
import {motion,AnimatePresence} from 'framer-motion'
import {Page} from '../components'
import {gql} from '../api'
import {useSession} from '../session'
import {fetchMentorProfile} from '../mentors-load'
import type {Mentor} from '../data'
import './people.css'
const quickReasons=['Started late and unprepared','Hard to reach during the call','Not enough detail to use','Went off topic the whole time','Felt unsafe or inappropriate']
const thumbSpring={type:'spring' as const,stiffness:420,damping:22}
export default()=>{
const {id}=useParams()
const {user}=useSession()
const [mentor,setMentor]=useState<Mentor|null>(null)
const [loading,setLoading]=useState(true)
const [meetingId,setMeetingId]=useState<string|null>(null)
const [rateError,setRateError]=useState('')
useEffect(()=>{
  if(!id)return
  setLoading(true)
  fetchMentorProfile(id)
    .then(setMentor)
    .catch(()=>setMentor(null))
    .finally(()=>setLoading(false))
},[id])
useEffect(()=>{
  if(!user||!id)return
  gql<{myMeetings:{id:string;mentorId:string;status:string}[]}>(
    `query { myMeetings { id mentorId status } }`,
  ).then(data=>{
    const row=data.myMeetings.find(m=>m.mentorId===id&&m.status==='ENDED')
    setMeetingId(row?.id??null)
  }).catch(()=>{})
},[user,id])
const m=mentor
const [intro,setIntro]=useState('')
const [connectMsg,setConnectMsg]=useState('')
const [when,setWhen]=useState('')
const [v,setV]=useState<'up'|'down'|null>(null)
const [why,setWhy]=useState('')
const [sent,setSent]=useState(false)
const submit=()=>{
  if(!ok||!m)return
  if(!user){setRateError('Sign in before rating a mentor.');return}
  if(!meetingId){setRateError('Rate a mentor from a session you already finished.');return}
  setRateError('')
  gql(
    `mutation($meetingId: ID!, $vote: Vote!, $reason: String) {
      rateMentor(meetingId: $meetingId, vote: $vote, reason: $reason) { id }
    }`,
    {meetingId, vote: v==='up'?'UP':'DOWN', reason: v==='down'?why:null},
  ).then(()=>setSent(true)).catch(err=>setRateError(err instanceof Error?err.message:'Could not save rating'))
}
if(loading)return <Page><p className="mut" role="status">Loading mentor…</p></Page>
if(!m)return <Page><p>Mentor not found.</p></Page>
const ok=v==='up'||(v==='down'&&why.trim().length>0)
const upShown=m.up+(sent&&v==='up'?1:0)
const downShown=m.down+(sent&&v==='down'?1:0)
return(<Page><div className="people-shell">
<div className="people-profile-banner"/>
<div className="people-profile-head"><div className="avatar">{m.name[0]}</div>
<div><h2>{m.name}</h2><p className="mut">{m.bio}</p>{m.subjects.map(s=><span className="tag" key={s}>{s}</span>)}</div></div>
<div className="people-stats">
<div className="people-stat-card"><div className="mut">Thumbs up</div><div className="stat">{upShown}</div></div>
<div className="people-stat-card"><div className="mut">Thumbs down</div><div className="stat">{downShown}</div></div>
<div className="people-stat-card"><div className="mut">Verified hours</div><div className="stat">{m.hours}</div></div>
</div>
{user?.role==='MENTEE'&&<div className="card" style={{marginBottom:16}}>
<h3>Connect</h3>
<label htmlFor="intro">Introduction</label>
<textarea id="intro" value={intro} onChange={e=>setIntro(e.target.value)} />
<button type="button" className="btn" onClick={()=>gql(`mutation($id: ID!, $intro: String!) { requestConnection(mentorId: $id, intro: $intro) { id } }`,{id:m.id,intro}).then(()=>setConnectMsg('Request sent.')).catch(err=>setConnectMsg(err instanceof Error?err.message:'Could not connect'))}>Request connection</button>
{connectMsg&&<p role="status">{connectMsg}</p>}
<label htmlFor="when">Book after they accept</label>
<input id="when" type="datetime-local" value={when} onChange={e=>setWhen(e.target.value)} />
<button type="button" className="btn ghost" onClick={()=>{
  const start=new Date(when)
  const end=new Date(start.getTime()+60*60*1000)
  gql<{myConnections:{id:string;mentorId:string;status:string}[]}>(`query { myConnections { id mentorId status } }`).then(data=>{
    const row=data.myConnections.find(c=>c.mentorId===m.id&&c.status==='ACTIVE')
    if(!row) throw new Error('Connect and wait for acceptance first')
    return gql(`mutation($id: ID!, $start: DateTime!, $end: DateTime!) { bookMeeting(connectionId: $id, start: $start, end: $end, mode: ONLINE) { id } }`,{id:row.id,start:start.toISOString(),end:end.toISOString()})
  }).then(()=>setConnectMsg('Session requested.')).catch(err=>setConnectMsg(err instanceof Error?err.message:'Could not book'))
}}>Request an hour online</button>
</div>}
<div className="people-rate-card"><h3>Rate this mentor</h3>
<AnimatePresence mode="wait">{sent?<motion.div key="ok" className="people-success" initial={{opacity:0,scale:.85}} animate={{opacity:1,scale:1}} transition={thumbSpring}>
<motion.span className="people-success-icon" initial={{rotate:-20}} animate={{rotate:0}} transition={thumbSpring}>✓</motion.span>
<p>Thanks. Your feedback was sent to the team.</p></motion.div>:<motion.div key="form" initial={{opacity:1}} exit={{opacity:0}}>
<div className="people-vote-row">
<motion.button type="button" whileTap={{scale:.88}} animate={{scale:v==='up'?1.06:1}} transition={thumbSpring}
className={'people-vote up'+(v==='up'?' on':'')} onClick={()=>setV('up')} aria-label="thumbs up">👍</motion.button>
<motion.button type="button" whileTap={{scale:.88}} animate={{scale:v==='down'?1.06:1}} transition={thumbSpring}
className={'people-vote down'+(v==='down'?' on':'')} onClick={()=>setV('down')} aria-label="thumbs down">👎</motion.button>
</div>
<AnimatePresence>{v==='down'&&<motion.div initial={{height:0,opacity:0}} animate={{height:'auto',opacity:1}} exit={{height:0,opacity:0}} style={{overflow:'hidden'}}>
<p className="mut" style={{marginTop:16,fontSize:13}}>Tell us what went wrong. Admins review every report.</p>
<div className="people-reason-chips">{quickReasons.map(reason=>
<button key={reason} type="button" className="people-reason-chip" onClick={()=>setWhy(reason)}>{reason}</button>)}</div>
<label htmlFor="mentor-why">Details</label>
<textarea id="mentor-why" rows={3} value={why} onChange={e=>setWhy(e.target.value)}/>
</motion.div>}</AnimatePresence>
{rateError&&<p className="people-field-error">{rateError}</p>}
<br/><button type="button" className="btn" disabled={!ok} onClick={submit}>Submit</button>
</motion.div>}</AnimatePresence>
</div>
</div></Page>)}