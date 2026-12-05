import {motion, useReducedMotion, useScroll, useSpring} from 'framer-motion'
import {Link, NavLink} from 'react-router-dom'
import type {ReactNode} from 'react'
import {
  TAGLINE,
  TEAM_NAME,
  TEAM_NUMBER,
  TEAM_URL,
  hasSiteCredit,
  hasTeamBranding,
  SITE_CREDIT_NAME,
  SITE_CREDIT_URL,
} from './brand'
import {useSession} from './session'

export const BrandMark = ({
  as: Tag = 'span',
  size = 'md',
}: {
  as?: 'span' | 'h1' | 'a'
  size?: 'md' | 'lg'
}) => (
  <Tag className={`logo brand-mark brand-mark--${size}`}>
    FTC<b>Relay</b>
  </Tag>
)

const navClass = ({isActive}: {isActive: boolean}) => (isActive ? 'on' : undefined)

export const Page = ({
  children,
  wide,
  still,
}: {
  children: ReactNode
  wide?: boolean
  still?: boolean
}) => {
  const reduce = useReducedMotion()
  if (still) {
    return <main className={wide ? 'wide' : undefined}>{children}</main>
  }
  return (
    <motion.main
      className={wide ? 'wide' : undefined}
      initial={reduce ? false : {opacity: 0, y: 12}}
      animate={{opacity: 1, y: 0}}
      transition={{duration: 0.3, ease: [0.22, 1, 0.36, 1]}}
    >
      {children}
    </motion.main>
  )
}

export const Progress = () => {
  const {scrollYProgress} = useScroll()
  const x = useSpring(scrollYProgress, {stiffness: 120, damping: 25})
  return (
    <motion.div
      aria-hidden
      style={{
        scaleX: x,
        transformOrigin: '0 50%',
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        height: 3,
        background: 'var(--stamp)',
        zIndex: 20,
      }}
    />
  )
}

export const Footer = () => (
  <footer className="foot">
    <div className="foot__col">
      <Link to="/" aria-label="FTCRelay home">
        <BrandMark />
      </Link>
      <p className="foot__tag">{TAGLINE}</p>
    </div>
    <nav className="foot__links" aria-label="Footer">
      <Link to="/mentors">Mentors</Link>
      <Link to="/dashboard">Dashboard</Link>
      <Link to="/legal/privacy">Privacy</Link>
      <Link to="/legal/terms">Terms</Link>
      <Link to="/signup">Sign up</Link>
    </nav>
    {(hasTeamBranding || hasSiteCredit) && (
      <p className="foot__credit">
        {hasTeamBranding && TEAM_NAME && TEAM_NUMBER ? (
          <>
            {TEAM_URL ? (
              <a href={TEAM_URL} target="_blank" rel="noreferrer">
                {TEAM_NAME}
              </a>
            ) : (
              TEAM_NAME
            )}
            <span className="team-num"> #{TEAM_NUMBER}</span>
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
  </footer>
)

export const Nav = () => {
  const {user, logout, ready} = useSession()
  return (
    <nav className="top">
      <Link to="/" aria-label="FTCRelay home">
        <BrandMark />
      </Link>
      <div className="links">
        <NavLink to="/mentors" className={navClass}>
          Mentors
        </NavLink>
        <NavLink to="/match" className={navClass}>
          Match
        </NavLink>
        <NavLink to="/connections" className={navClass}>
          Connections
        </NavLink>
        <NavLink to="/dashboard" className={navClass}>
          Dashboard
        </NavLink>
        {user?.role === 'MENTOR' && (
          <NavLink to="/hours" className={navClass}>
            Hours
          </NavLink>
        )}
        {user?.role === 'MENTEE' && (
          <NavLink to="/saved" className={navClass}>
            Saved
          </NavLink>
        )}
        <NavLink to="/notifications" className={navClass}>
          Alerts
        </NavLink>
        {user?.role === 'ADMIN' && (
          <NavLink to="/admin" className={navClass}>
            Admin
          </NavLink>
        )}
        {user ? (
          <>
            <NavLink to="/account" className={navClass}>
              Account
            </NavLink>
            <button type="button" className="btn ghost" onClick={() => void logout()}>
              Log out
            </button>
          </>
        ) : ready ? (
          <Link to="/login" className="btn ghost">
            Log in
          </Link>
        ) : null}
      </div>
    </nav>
  )
}

export const Rise = ({
  children,
  i = 0,
}: {
  children: ReactNode
  i?: number
}) => {
  const reduce = useReducedMotion()
  return (
    <motion.div
      initial={reduce ? false : {opacity: 0, y: 20}}
      whileInView={{opacity: 1, y: 0}}
      viewport={{once: true}}
      transition={{delay: i * 0.07, duration: 0.4, ease: [0.22, 1, 0.36, 1]}}
      whileHover={reduce ? undefined : {y: -3}}
    >
      {children}
    </motion.div>
  )
}
