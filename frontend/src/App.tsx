import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {Component, type ReactNode} from 'react'
import {Navigate, Route, Routes, useLocation} from 'react-router-dom'
import {Nav, Footer, Progress} from './components'
import {SessionProvider, useSession} from './session'
import Home from './pages/Home'
import Auth from './pages/Auth'
import Dashboard from './pages/Dashboard'
import Mentors from './pages/Mentors'
import Mentor from './pages/Mentor'
import Record from './pages/Record'
import Admin from './pages/Admin'
import Connections from './pages/Connections'
import Meeting from './pages/Meeting'
import Account from './pages/Account'
import Notifications from './pages/Notifications'
import Legal from './pages/Legal'
import Hours from './pages/Hours'
import Verify from './pages/Verify'
import Match from './pages/Match'
import Saved from './pages/Saved'
import NotFound from './pages/NotFound'

class AppErrorBoundary extends Component<{children: ReactNode}, {error: Error | null}> {
  state = {error: null as Error | null}
  static getDerivedStateFromError(error: Error) {
    return {error}
  }
  render() {
    if (this.state.error) {
      return (
        <main className="page" role="alert">
          <h1>Something went wrong</h1>
          <p>Reload the page or try again in a moment.</p>
          <button type="button" onClick={() => this.setState({error: null})}>Retry</button>
        </main>
      )
    }
    return this.props.children
  }
}

function Gate({children, role}: {children: ReactNode; role?: 'ADMIN' | 'MENTOR' | 'MENTEE'}) {
  const {user, ready} = useSession()
  const loc = useLocation()
  if (!ready) return <main><p className="mut" role="status">Loading…</p></main>
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
  if (role && user.role !== role) return <Navigate to="/dashboard" replace />
  return children
}

const queryClient = new QueryClient()

export default function App() {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <Progress />
        <Nav />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Auth />} />
          <Route path="/signup" element={<Auth signup />} />
          <Route path="/mentors" element={<Mentors />} />
          <Route path="/mentors/:id" element={<Mentor />} />
          <Route path="/match" element={<Match />} />
          <Route path="/verify/:code" element={<Verify />} />
          <Route path="/legal/:page" element={<Legal />} />
          <Route path="/dashboard" element={<Gate><Dashboard /></Gate>} />
          <Route path="/hours" element={<Gate role="MENTOR"><Hours /></Gate>} />
          <Route path="/saved" element={<Gate role="MENTEE"><Saved /></Gate>} />
          <Route path="/connections" element={<Gate><Connections /></Gate>} />
          <Route path="/connections/:id" element={<Gate><Connections /></Gate>} />
          <Route path="/meetings/:id" element={<Gate><Meeting /></Gate>} />
          <Route path="/record" element={<Gate><Record /></Gate>} />
          <Route path="/account" element={<Gate><Account /></Gate>} />
          <Route path="/notifications" element={<Gate><Notifications /></Gate>} />
          <Route path="/admin" element={<Gate role="ADMIN"><Admin /></Gate>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        <Footer />
      </SessionProvider>
      </QueryClientProvider>
    </AppErrorBoundary>
  )
}
