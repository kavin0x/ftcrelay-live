import {useCallback, useEffect, useState} from 'react'
import {Link} from 'react-router-dom'
import {AnimatePresence, motion, useReducedMotion} from 'framer-motion'
import {Page} from '../components'
import {heroEyebrow} from '../brand'
import type {Mentor} from '../data'
import {fetchMentorProfiles, mentorHelpfulPct} from '../mentors-load'
import './home.css'

const SESSION_SECONDS = 47 * 60 + 12
const HASH = '9f3a61c4e07b…d2c07e'

const steps = [
  {title: 'Sign up', body: 'Create a profile and list the subjects you can teach.'},
  {title: 'Mentor', body: 'Meet students on your schedule. Pair on code, design, or outreach.'},
  {title: 'Record', body: 'Record the whole meeting. The recording is the proof of the session you logged.'},
  {title: 'Verified', body: 'A reviewer checks the recording. Approved time lands in your volunteer hour log.'},
] as const

const faqs = [
  {q: 'Who can sign up as a mentor?', a: 'Experienced students and adults who can teach FTC skills. You set your subjects when you register.'},
  {q: 'Why do sessions need a recording?', a: 'Recordings let us confirm the meeting happened and lasted the time you report. We also use this to take notes on the session.'},
  {q: 'How do ratings work?', a: 'Students leave a thumbs up or down after a session. Downs need a short reason so mentors can improve.'},
  {q: 'When do hours count as verified?', a: 'After a reviewer watches the recording and approves the session on the dashboard.'},
] as const

const fmt = (s: number) =>
  `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

const ROSTER_LIMIT = 6

function SessionSlip() {
  const reduce = useReducedMotion()
  const [run, setRun] = useState(0)
  const [secs, setSecs] = useState(reduce ? SESSION_SECONDS : 0)
  const [stage, setStage] = useState<0 | 1 | 2 | 3>(reduce ? 3 : 0)

  useEffect(() => {
    if (reduce) {
      setSecs(SESSION_SECONDS)
      setStage(3)
      return
    }
    setSecs(0)
    setStage(0)
    let raf = 0
    const timers: number[] = []
    const t0 = performance.now() + 500
    const dur = 2600
    const tick = (now: number) => {
      const p = Math.max(0, Math.min(1, (now - t0) / dur))
      setSecs(Math.round(SESSION_SECONDS * (1 - (1 - p) ** 2)))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    timers.push(window.setTimeout(() => setStage(1), 500))
    timers.push(window.setTimeout(() => setStage(2), 500 + dur + 200))
    timers.push(window.setTimeout(() => setStage(3), 500 + dur + 1100))
    return () => {
      cancelAnimationFrame(raf)
      timers.forEach(clearTimeout)
    }
  }, [run, reduce])

  const replay = useCallback(() => setRun(n => n + 1), [])

  return (
    <motion.figure
      className="slip"
      aria-label="Example session slip being verified"
      initial={reduce ? false : {opacity: 0, y: 40, rotate: 4}}
      animate={{opacity: 1, y: 0, rotate: -2.5}}
      transition={{type: 'spring', stiffness: 90, damping: 16, delay: 0.1}}
    >
      <motion.div
        animate={stage === 3 && !reduce ? {x: [0, -5, 4, -2, 0]} : {x: 0}}
        transition={{duration: 0.3, delay: 0.05}}
        key={run}
      >
        <header className="slip__head">
          <span className="eyebrow">Session slip</span>
          <span className="tag">Example</span>
        </header>
        <dl className="slip__rows">
          <div><dt>Topic</dt><dd>Autonomous debugging</dd></div>
          <div><dt>Meeting</dt><dd>Mentor + mentee</dd></div>
          <div>
            <dt>Recorded</dt>
            <dd className="mono slip__time">{fmt(secs)}</dd>
          </div>
          <div>
            <dt>SHA-256</dt>
            <dd className="mono slip__hash">{stage >= 2 ? HASH : '············'}</dd>
          </div>
          <div>
            <dt>Hours</dt>
            <dd className="mono slip__hours">{stage === 3 ? '+0.75 h' : '0.00 h'}</dd>
          </div>
        </dl>
        <div className="slip__wave" aria-hidden>
          {Array.from({length: 36}, (_, i) => (
            <motion.i
              key={i + '-' + run}
              animate={
                stage === 1 && !reduce
                  ? {scaleY: [0.2, 0.35 + ((i * 37) % 10) / 12, 0.25]}
                  : {scaleY: 0.2 + (((i * 53) % 10) / 20)}
              }
              transition={
                stage === 1 && !reduce
                  ? {repeat: Infinity, duration: 0.5 + (i % 5) * 0.12, ease: 'easeInOut'}
                  : {duration: 0.3}
              }
            />
          ))}
        </div>
        <AnimatePresence>
          {stage === 3 && (
            <motion.div
              className="slip__stamp"
              aria-label="Verified"
              initial={reduce ? false : {scale: 2.6, opacity: 0, rotate: -22}}
              animate={{scale: 1, opacity: 1, rotate: -9}}
              transition={{type: 'spring', stiffness: 420, damping: 20}}
            >
              Verified
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
      <button type="button" className="slip__replay mono" onClick={replay}>
        Replay
      </button>
    </motion.figure>
  )
}

export default function Home() {
  const [open, setOpen] = useState<number | null>(0)
  const [bench, setBench] = useState<Mentor[]>([])
  const [benchReady, setBenchReady] = useState(false)
  const reduce = useReducedMotion()

  useEffect(() => {
    fetchMentorProfiles()
      .then(rows => {
        const sorted = [...rows].sort((a, b) => {
          if (b.hours !== a.hours) return b.hours - a.hours
          const ar = mentorHelpfulPct(a.up, a.down) ?? -1
          const br = mentorHelpfulPct(b.up, b.down) ?? -1
          return br - ar
        })
        setBench(sorted.slice(0, ROSTER_LIMIT))
      })
      .catch(() => setBench([]))
      .finally(() => setBenchReady(true))
  }, [])
  const rise = {
    initial: reduce ? false : {opacity: 0, y: 24},
    whileInView: {opacity: 1, y: 0},
    viewport: {once: true, margin: '-60px'},
    transition: {duration: 0.5, ease: [0.22, 1, 0.36, 1] as [number, number, number, number]},
  }

  return (
    <Page wide>
      <div className="home">
        <section className="hero">
          <div className="hero__inner">
            <p className="eyebrow hero__eyebrow">{heroEyebrow()}</p>
            <h1 className="hero__title">
              <span>Mentor.</span>
              <span>Record.</span>
              <span className="hero__ink">Verified.</span>
            </h1>
            <div className="hero__lower">
              <div className="hero__copy">
                <p>
                  FTC mentoring where every session is recorded and every volunteer hour is
                  checked against that recording.
                </p>
                <div className="hero__cta">
                  <Link to="/signup" className="btn paper lg">
                    Get started
                  </Link>
                  <Link to="/mentors" className="btn ghost lg">
                    Browse mentors
                  </Link>
                  <Link to="/match" className="btn ghost lg">
                    Match a subject
                  </Link>
                </div>
              </div>
              <SessionSlip />
            </div>
          </div>
        </section>

        <section className="flow" aria-labelledby="flow-h">
          <div className="home-wrap">
            <p className="eyebrow">How an hour gets made</p>
            <h2 id="flow-h">From call to ledger.</h2>
            <ol className="flow__list">
              {steps.map((s, i) => (
                <motion.li key={s.title} {...rise} transition={{...rise.transition, delay: i * 0.06}}>
                  <span className="flow__num mono">{String(i + 1).padStart(2, '0')}</span>
                  <h3>{s.title}</h3>
                  <p>{s.body}</p>
                </motion.li>
              ))}
            </ol>
          </div>
        </section>

        {benchReady && bench.length > 0 ? (
          <section className="roster" aria-labelledby="roster-h">
            <div className="home-wrap">
              <div className="roster__head">
                <div>
                  <p className="eyebrow">Active mentors</p>
                  <h2 id="roster-h">Mentors on the bench.</h2>
                </div>
                <Link to="/mentors" className="btn">
                  See all mentors
                </Link>
              </div>
              <ul className="roster__list">
                {bench.map((m, i) => {
                  const helpful = mentorHelpfulPct(m.up, m.down)
                  return (
                    <motion.li key={m.id} {...rise} transition={{...rise.transition, delay: i * 0.06}}>
                      <Link to={'/mentors/' + m.id} className="roster__row">
                        <span className="roster__who">
                          <span className="roster__avatar" aria-hidden>
                            {m.name.trim()[0]?.toUpperCase() ?? '?'}
                          </span>
                          <span>
                            <span className="roster__name">{m.name}</span>
                            <span className="roster__bio mut">{m.bio}</span>
                          </span>
                        </span>
                        <span className="roster__tags">
                          {m.subjects.map(s => (
                            <span className="tag" key={s}>
                              {s}
                            </span>
                          ))}
                        </span>
                        <span className="roster__fig mono">
                          {m.hours}
                          <small>verified hrs</small>
                        </span>
                        <span className="roster__fig mono roster__fig--rating">
                          {helpful !== null ? (
                            <>
                              {helpful}%<small>helpful</small>
                            </>
                          ) : (
                            <>
                              —<small>no ratings yet</small>
                            </>
                          )}
                        </span>
                      </Link>
                    </motion.li>
                  )
                })}
              </ul>
            </div>
          </section>
        ) : null}

        <section className="faq" aria-labelledby="faq-h">
          <div className="home-wrap faq__inner">
            <h2 id="faq-h">Questions.</h2>
            <div className="faq__list">
              {faqs.map((f, i) => (
                <div key={f.q} className={'faq__item' + (open === i ? ' open' : '')}>
                  <button
                    type="button"
                    aria-expanded={open === i}
                    onClick={() => setOpen(open === i ? null : i)}
                  >
                    <span>{f.q}</span>
                    <span className="faq__plus mono" aria-hidden>
                      {open === i ? '−' : '+'}
                    </span>
                  </button>
                  <AnimatePresence initial={false}>
                    {open === i && (
                      <motion.p
                        initial={{height: 0, opacity: 0}}
                        animate={{height: 'auto', opacity: 1}}
                        exit={{height: 0, opacity: 0}}
                        transition={{duration: 0.25}}
                      >
                        {f.a}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="close">
          <div className="home-wrap close__inner">
            <h2>Put your next session on the record.</h2>
            <div className="hero__cta">
              <Link to="/signup" className="btn paper lg">
                Create an account
              </Link>
              <Link to="/login" className="btn ghost lg">
                Log in
              </Link>
            </div>
          </div>
        </section>
      </div>
    </Page>
  )
}
