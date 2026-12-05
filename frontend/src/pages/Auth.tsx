import {useMemo,useState} from 'react'
import {Link,useNavigate} from 'react-router-dom'
import {motion} from 'framer-motion'
import {BrandMark, Page} from '../components'
import {GqlClientError} from '../api'
import {useSession} from '../session'
import {
  TEAM_NAME,
  TEAM_NUMBER,
  TEAM_URL,
  hasSiteCredit,
  hasTeamBranding,
  SITE_CREDIT_NAME,
  SITE_CREDIT_URL,
} from '../brand'
import './people.css'
const strength=(pw:string)=>{
let n=0
if(pw.length>=8)n++
if(/[A-Z]/.test(pw))n++
if(/[0-9]/.test(pw))n++
if(/[^A-Za-z0-9]/.test(pw))n++
const colors=['#dc2626','#f97316','#eab308','#16a34a']
return{level:n,label:['Too weak','Fair','Good','Strong'][Math.max(0,n-1)]||'Too weak',color:colors[Math.max(0,n-1)]||colors[0],pct:Math.min(100,n*25)}
}
export default({signup}:{signup?:boolean})=>{
const nav=useNavigate()
const session=useSession()
const [error,setError]=useState('')
const [accountMissing,setAccountMissing]=useState(false)
const [busy,setBusy]=useState(false)
const [name,setName]=useState('')
const [email,setEmail]=useState('')
const [pw,setPw]=useState('')
const [showPw,setShowPw]=useState(false)
const [birthday,setBirthday]=useState('')
const [role,setRole]=useState<'mentor'|'mentee'>('mentee')
const [touched,setTouched]=useState({name:false,email:false,pw:false,birthday:false})
const emailOk=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
const nameOk=!signup||name.trim().length>=2
const pwOk=pw.length>=8
const birthdayOk=!signup||(birthday!==''&&new Date(birthday)<=new Date())
const st=useMemo(()=>strength(pw),[pw])
const canSubmit=emailOk&&pwOk&&nameOk&&birthdayOk
return(<Page still wide><div className="people-auth-wrap">
<div className="people-auth-brand">
<div className="people-auth-gradient" aria-hidden/>
<BrandMark as="h1" size="lg" />
{(hasTeamBranding || hasSiteCredit) && (
  <p className="people-auth-made">
    {hasTeamBranding && TEAM_NAME && TEAM_NUMBER ? (
      <>
        {TEAM_URL ? (
          <a href={TEAM_URL} target="_blank" rel="noreferrer">
            {TEAM_NAME}
          </a>
        ) : (
          TEAM_NAME
        )}{' '}
        · Team #{TEAM_NUMBER}
      </>
    ) : hasSiteCredit && SITE_CREDIT_NAME ? (
      SITE_CREDIT_URL ? (
        <a href={SITE_CREDIT_URL} target="_blank" rel="noreferrer">
          {SITE_CREDIT_NAME}
        </a>
      ) : (
        SITE_CREDIT_NAME
      )
    ) : null}
  </p>
)}
<p>
  {signup
    ? 'Sign up to mentor or be mentored, record sessions, and earn volunteer hours.'
    : 'Log in to see your sessions and volunteer hours.'}
</p>
</div>
<div className="people-auth-form"><form className="form" onSubmit={x=>{
x.preventDefault()
if(!canSubmit||busy)return
setBusy(true);setError('');setAccountMissing(false)
const run=signup
  ? session.signup({email,password:pw,name:name.trim(),role:role==='mentor'?'MENTOR':'MENTEE',birthday,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'})
  : session.login(email,pw)
run.then(()=>nav('/dashboard')).catch(err=>{
  const message=err instanceof Error?err.message:'Request failed'
  const missing=err instanceof GqlClientError&&(err.code==='ACCOUNT_NOT_FOUND'||message.toLowerCase().includes('account not found'))
  setAccountMissing(missing)
  setError(message)
}).finally(()=>setBusy(false))
}}>
<h2>{signup?'Create account':'Welcome back'}</h2>
{signup&&<><label htmlFor="auth-name">Name</label>
<input id="auth-name" required value={name} onChange={e=>setName(e.target.value)} onBlur={()=>setTouched(t=>({...t,name:true}))}/>
{touched.name&&!nameOk&&<p className="people-field-error">Enter at least 2 characters.</p>}</>}
<label htmlFor="auth-email">Email</label>
<input id="auth-email" type="email" required value={email} onChange={e=>setEmail(e.target.value)} onBlur={()=>setTouched(t=>({...t,email:true}))}/>
{touched.email&&email.length>0&&!emailOk&&<p className="people-field-error">Enter a valid email address.</p>}
<label htmlFor="auth-pw">Password</label>
<div className="people-pw-toggle"><input id="auth-pw" type={showPw?'text':'password'} required minLength={8} value={pw} onChange={e=>setPw(e.target.value)} onBlur={()=>setTouched(t=>({...t,pw:true}))}/>
<button type="button" className="people-pw-btn" onClick={()=>setShowPw(s=>!s)}>{showPw?'Hide':'Show'}</button></div>
{signup&&pw.length>0&&<><div className="people-strength"><div className="people-strength-fill" style={{width:st.pct+'%',background:st.color}}/></div>
<p className="mut" style={{fontSize:12,marginTop:-8,marginBottom:14}}>{st.label}</p></>}
{touched.pw&&pw.length>0&&!pwOk&&<p className="people-field-error">Use at least 8 characters.</p>}
{signup&&<><label htmlFor="auth-bday">Birthday</label>
<input id="auth-bday" type="date" required value={birthday} onChange={e=>setBirthday(e.target.value)} onBlur={()=>setTouched(t=>({...t,birthday:true}))}/>
{touched.birthday&&!birthdayOk&&<p className="people-field-error">Enter a birthday that is today or earlier.</p>}
<label>I want to</label>
<div className="people-segment" role="group" aria-label="Account role">
<motion.div className="people-segment-pill" layout layoutId="auth-role-pill" style={{left:role==='mentor'?'4px':'50%',width:'calc(50% - 4px)'}} transition={{type:'spring',stiffness:400,damping:28}}/>
<button type="button" className={role==='mentor'?'on':''} onClick={()=>setRole('mentor')}>Mentor</button>
<button type="button" className={role==='mentee'?'on':''} onClick={()=>setRole('mentee')}>Be mentored</button>
</div></>}
{!signup&&accountMissing&&<p className="people-field-error" role="alert">No account with that email. <Link to="/signup">Create an account</Link></p>}
{error&&!accountMissing&&<p className="people-field-error" role="alert">{error}</p>}
<button className="btn" style={{width:'100%'}} disabled={!canSubmit||busy}>{busy?'Please wait':signup?'Sign up':'Log in'}</button>
<p className="mut" style={{marginTop:16,marginBottom:0,fontSize:13}}>
{signup?<Link to="/login">Already have an account? Log in</Link>:<Link to="/signup">Need an account? Sign up</Link>}
</p>
</form></div>
</div></Page>)}