import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { gql } from './api'

export type SessionUser = {
  id: string
  name: string
  email: string
  role: 'MENTEE' | 'MENTOR' | 'ADMIN'
  timezone: string
  isMinor: boolean
  guardianConsented: boolean
}

type SessionValue = {
  user: SessionUser | null
  ready: boolean
  refresh: () => Promise<void>
  login: (email: string, password: string) => Promise<void>
  signup: (input: {
    email: string
    password: string
    name: string
    role: 'MENTEE' | 'MENTOR'
    birthday: string
    timezone: string
  }) => Promise<void>
  logout: () => Promise<void>
}

const SessionContext = createContext<SessionValue | null>(null)
const ME = `query { me { id name email role timezone isMinor guardianConsented } }`

async function loadMe() {
  const data = await gql<{ me: SessionUser | null }>(ME)
  return data.me
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [ready, setReady] = useState(false)

  const refresh = async () => {
    try {
      setUser(await loadMe())
    } catch {
      setUser(null)
    }
  }

  useEffect(() => {
    refresh().finally(() => setReady(true))
  }, [])

  const login = async (email: string, password: string) => {
    const data = await gql<{ auth: { user: SessionUser } }>(
      `mutation($email: String!, $password: String!) { auth: login(email: $email, password: $password) { user { id name email role timezone isMinor guardianConsented } } }`,
      { email, password },
    )
    setUser(data.auth.user)
  }

  const signup = async (input: SessionValue['signup'] extends (arg: infer A) => unknown ? A : never) => {
    const data = await gql<{ auth: { user: SessionUser } }>(
      `mutation($email: String!, $password: String!, $name: String!, $role: Role!, $birthday: String!, $timezone: String!) {
        auth: signup(email: $email, password: $password, name: $name, role: $role, birthday: $birthday, timezone: $timezone) {
          user { id name email role timezone isMinor guardianConsented }
        }
      }`,
      input,
    )
    setUser(data.auth.user)
  }

  const logout = async () => {
    try {
      await gql(`mutation { logout }`)
    } catch {
      /* session already gone */
    }
    setUser(null)
  }

  return <SessionContext.Provider value={{ user, ready, refresh, login, signup, logout }}>{children}</SessionContext.Provider>
}

export function useSession() {
  const value = useContext(SessionContext)
  if (!value) throw new Error('useSession requires SessionProvider')
  return value
}
