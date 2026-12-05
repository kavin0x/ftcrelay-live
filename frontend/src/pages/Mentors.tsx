import {useEffect,useMemo,useState} from 'react'
import {Link, useSearchParams} from 'react-router-dom'
import {motion,AnimatePresence,LayoutGroup} from 'framer-motion'
import {Page,Rise} from '../components'
import type {Mentor} from '../data'
import {fetchMentorProfiles,mentorHelpfulPct} from '../mentors-load'
import './people.css'

const rating=(up:number,down:number)=>up+down?up/(up+down):0

export default()=>{
const [catalog,setCatalog]=useState<Mentor[]>([])
const [mentors,setMentors]=useState<Mentor[]>([])
const [ready,setReady]=useState(false)
const [params]=useSearchParams()
const [q,setQ]=useState('')
const [subject,setSubject]=useState<string|null>(params.get('topic'))
useEffect(()=>{
  fetchMentorProfiles().then(setCatalog).catch(()=>setCatalog([]))
},[])
useEffect(()=>{
  const handle=setTimeout(()=>{
    setReady(false)
    fetchMentorProfiles(q, subject ?? undefined)
      .then(setMentors)
      .catch(()=>setMentors([]))
      .finally(()=>setReady(true))
  }, 200)
  return ()=>clearTimeout(handle)
},[q, subject])
const allSubjects=useMemo(()=>Array.from(new Set(catalog.flatMap(m=>m.subjects))).sort(),[catalog])
const [sort,setSort]=useState<'rating'|'hours'|'name'>('hours')
const list=useMemo(()=>{
const rows=[...mentors]
rows.sort((a,b)=>{
if(sort==='name')return a.name.localeCompare(b.name)
if(sort==='hours')return b.hours-a.hours
return rating(b.up,b.down)-rating(a.up,a.down)})
return rows},[mentors,sort])
return(<Page><div className="people-shell">
<div className="people-hero"><h2>Find a mentor</h2><p className="mut">Browse mentors by subject. Hours and ratings come from verified sessions.</p></div>
<div className="people-toolbar">
<div className="people-search-wrap"><span className="people-search-icon" aria-hidden>⌕</span>
<input type="search" placeholder="Search name, bio, or subject" value={q} onChange={e=>setQ(e.target.value)} aria-label="Search mentors"/></div>
<div className="people-sort"><label className="mut" htmlFor="mentor-sort">Sort</label>
<select id="mentor-sort" value={sort} onChange={e=>setSort(e.target.value as typeof sort)}>
<option value="hours">Most verified hours</option><option value="rating">Top rated</option><option value="name">Name, A to Z</option></select></div>
</div>
<LayoutGroup><motion.div className="people-chips" layout>
<AnimatePresence mode="popLayout"><motion.button key="all" layout initial={{opacity:0,scale:.9}} animate={{opacity:1,scale:1}} exit={{opacity:0,scale:.9}} type="button" className={'people-chip'+(subject===null?' on':'')} onClick={()=>setSubject(null)}>All</motion.button>
{allSubjects.map(s=><motion.button key={s} layout initial={{opacity:0,scale:.9}} animate={{opacity:1,scale:1}} exit={{opacity:0,scale:.9}} type="button"
className={'people-chip'+(subject===s?' on':'')} onClick={()=>setSubject(subject===s?null:s)}>{s}</motion.button>)}
</AnimatePresence></motion.div></LayoutGroup>
{!ready&&<p className="mut" role="status">Loading mentors…</p>}
{ready&&mentors.length===0&&<div className="card" style={{padding:24}}><p style={{margin:0}}>No mentor profiles are live yet.</p><p className="mut" style={{marginTop:8}}>Sign up as a mentor and publish your subjects to appear here.</p><Link to="/signup" className="btn" style={{marginTop:16}}>Sign up</Link></div>}
<div className="people-grid">{list.map((m,i)=><Rise key={m.id} i={i}>
<Link to={'/mentors/'+m.id} className="people-card card">
<div className="people-card-head"><div className="avatar">{m.name[0]}</div><div><h3>{m.name}</h3><p className="mut" style={{fontSize:14,marginTop:6}}>{m.hours} verified hrs</p></div></div>
<p className="mut" style={{fontSize:14,lineHeight:1.5}}>{m.bio}</p>
<div>{m.subjects.map(s=><span className="tag" key={s}>{s}</span>)}</div>
{mentorHelpfulPct(m.up,m.down)!==null&&<div className="people-rating-row"><div className="people-rating-bar"><motion.div className="people-rating-fill" initial={{width:0}} whileInView={{width:mentorHelpfulPct(m.up,m.down)+'%'}} viewport={{once:true}} transition={{duration:.6}}/></div>
<span className="people-rating-pct">{mentorHelpfulPct(m.up,m.down)}%</span></div>}
</Link></Rise>)}
</div>
{ready&&list.length===0&&mentors.length>0&&<p className="mut">No mentors match your filters.</p>}
</div></Page>)}