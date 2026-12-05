import {cleanup,render,screen,fireEvent,waitFor} from '@testing-library/react'
import {MemoryRouter,Route,Routes} from 'react-router-dom'
import {expect,test,vi,afterEach} from 'vitest'
import App from './App'
import Mentor from './pages/Mentor'
import {SessionProvider} from './session'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function stubMentorsFetch(mentors: (typeof mentorFixture)[] | 'fail') {
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    const body = JSON.parse((init as RequestInit).body as string) as {query: string}
    if (body.query.includes('mentors(')) {
      if (mentors === 'fail') return {ok: false, json: async () => ({})}
      return {ok: true, json: async () => ({data: {mentors}})}
    }
    return {ok: true, json: async () => ({data: {}})}
  }))
}

const at=(p:string)=>render(<MemoryRouter initialEntries={[p]}><App/></MemoryRouter>)

const mentorFixture={
  userId:'mentor-1',
  bio:'Helps with autonomous.',
  topics:['Java'],
  verifiedHours:0,
  thumbsUp:0,
  thumbsDown:0,
  user:{name:'Test Mentor'},
}

function stubGraphqlFetch() {
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    const body = JSON.parse((init as RequestInit).body as string) as {query: string}
    if (body.query.includes('mentor(id')) {
      return {ok: true, json: async () => ({data: {mentor: mentorFixture}})}
    }
    if (body.query.includes('myMeetings')) {
      return {ok: true, json: async () => ({data: {myMeetings: []}})}
    }
    if (body.query.includes('mentors(')) {
      return {ok: true, json: async () => ({data: {mentors: [mentorFixture]}})}
    }
    return {ok: true, json: async () => ({data: {}})}
  }))
}

test('home', async () => {
  stubGraphqlFetch()
  at('/')
  expect(screen.getByText('Get started')).toBeTruthy()
  await screen.findByText('Mentors on the bench.')
})

test('home hides mentor roster when none are listed', async () => {
  stubMentorsFetch([])
  at('/')
  await waitFor(() => expect(screen.queryByRole('heading', {name: 'Mentors on the bench.'})).toBeNull())
  expect(screen.queryByText('Loading mentors…')).toBeNull()
})

test('home hides mentor roster when mentor fetch fails', async () => {
  stubMentorsFetch('fail')
  at('/')
  await waitFor(() => expect(screen.queryByRole('heading', {name: 'Mentors on the bench.'})).toBeNull())
})
test('login shows signup link when account is missing', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    const body = JSON.parse((init as RequestInit).body as string) as { query: string }
    if (body.query.includes('me {') || body.query.includes('query { me')) {
      return { ok: true, json: async () => ({ data: { me: null } }) }
    }
    if (body.query.includes('login(')) {
      return {
        ok: true,
        json: async () => ({
          errors: [{ message: 'Account not found', extensions: { code: 'ACCOUNT_NOT_FOUND' } }],
        }),
      }
    }
    return { ok: true, json: async () => ({ data: {} }) }
  }))
  at('/login')
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'nobody@example.com' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password12' } })
  fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
  await waitFor(() => {
    expect(screen.getByRole('link', { name: 'Create an account' }).getAttribute('href')).toBe('/signup')
  })
})

test('login hides password strength and demo accounts',()=>{
  const info=vi.spyOn(console,'info').mockImplementation(()=>{})
  at('/login')
  expect(screen.queryByText('Too weak')).toBeNull()
  expect(screen.queryByLabelText('Demo accounts')).toBeNull()
  expect(info.mock.calls.some(c=>String(c[0]).includes('demo-mentee@ftcrelay.local'))).toBe(false)
  expect(screen.getByRole('link',{name:'Need an account? Sign up'}).getAttribute('href')).toBe('/signup')
  info.mockRestore()
})
test('signup asks for name birthday and role',()=>{
  at('/signup')
  expect(screen.getByLabelText('Name')).toBeTruthy()
  expect(screen.getByLabelText('Birthday')).toBeTruthy()
  expect(screen.getByRole('button',{name:'Mentor'})).toBeTruthy()
  expect(screen.getByRole('button',{name:'Be mentored'})).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Password'),{target:{value:'password1'}})
  expect(screen.getByText('Fair')).toBeTruthy()
})
test('dashboard asks you to log in',async ()=>{
  vi.stubGlobal('fetch', vi.fn(async () => ({ok: true, json: async () => ({data: {me: null}})})))
  at('/dashboard')
  expect(await screen.findByRole('heading',{name:'Welcome back'})).toBeTruthy()
  expect(screen.queryByText('12.5h')).toBeNull()
  expect(screen.queryByText('95%')).toBeNull()
})
test('thumbs down requires reason',async ()=>{
  stubGraphqlFetch()
  render(
    <MemoryRouter initialEntries={['/mentors/mentor-1']}>
      <SessionProvider>
        <Routes>
          <Route path="/mentors/:id" element={<Mentor/>}/>
        </Routes>
      </SessionProvider>
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByLabelText('thumbs down'))
  const b=screen.getByText('Submit') as HTMLButtonElement;expect(b.disabled).toBe(true)
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'late'}});expect(b.disabled).toBe(false)
})