import {useEffect, useRef, useState} from 'react'
import {useSearchParams} from 'react-router-dom'
import {motion} from 'framer-motion'
import {Page} from '../components'
import {gql, uploadRecording} from '../api'
import {persistChunk} from '../recording-chunks'
import './app.css'

type Ended = {id: string; scheduledStart: string; mode: string; status: string}

export default function Record() {
  const [params] = useSearchParams()
  const [meetings, setMeetings] = useState<Ended[]>([])
  const [meetingId, setMeetingId] = useState(params.get('meeting') ?? '')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [rec, setRec] = useState(false)
  const [url, setUrl] = useState('')
  const [blob, setBlob] = useState<Blob | null>(null)
  const live = useRef<HTMLVideoElement>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])

  useEffect(() => {
    gql<{myMeetings: Ended[]}>(`query { myMeetings { id scheduledStart mode status } }`).then((data) => {
      const ended = data.myMeetings.filter((row) => row.status === 'ENDED' && row.mode === 'ONLINE')
      setMeetings(ended)
      if (!meetingId && ended[0]) setMeetingId(ended[0].id)
    }).catch((err: Error) => setError(err.message))
  }, [meetingId])

  const start = async () => {
    setError('')
    const display = await navigator.mediaDevices.getDisplayMedia({video: true, audio: true})
    const mic = await navigator.mediaDevices.getUserMedia({audio: true})
    const context = new AudioContext()
    const dest = context.createMediaStreamDestination()
    const micTrack = mic.getAudioTracks()[0]
    if (micTrack) context.createMediaStreamSource(new MediaStream([micTrack])).connect(dest)
    const tabAudio = display.getAudioTracks()[0]
    if (tabAudio) context.createMediaStreamSource(new MediaStream([tabAudio])).connect(dest)
    const mixed = new MediaStream([...display.getVideoTracks(), ...dest.stream.getAudioTracks()])
    if (live.current) {
      live.current.srcObject = mixed
      await live.current.play().catch(() => {})
    }
    chunks.current = []
    const media = new MediaRecorder(mixed)
    media.ondataavailable = (e) => {
      if (!e.data.size) return
      chunks.current.push(e.data)
      void persistChunk(meetingId, chunks.current.length, e.data)
    }
    media.onstop = () => {
      mixed.getTracks().forEach((t) => t.stop())
      display.getTracks().forEach((t) => t.stop())
      mic.getTracks().forEach((t) => t.stop())
      void context.close()
      const next = new Blob(chunks.current, {type: 'video/webm'})
      setBlob(next)
      setUrl(URL.createObjectURL(next))
    }
    media.start(10_000)
    recorder.current = media
    setRec(true)
  }

  return (
    <Page>
      <div className="app-shell record-stage">
        <motion.div initial={{opacity: 0, y: 10}} animate={{opacity: 1, y: 0}}>
          <h2>Record the call</h2>
          <p className="mut">Share the meeting tab and your microphone. The server reads the file length. It does not trust a number you type.</p>
        </motion.div>
        <div className="card">
          <div className="preview-box">
            {url && !rec ? <video src={url} controls style={{width: '100%'}} /> : <video ref={live} muted playsInline autoPlay />}
          </div>
          <label htmlFor="ended">Ended online meeting</label>
          <select id="ended" value={meetingId} onChange={(e) => setMeetingId(e.target.value)}>
            <option value="">Choose a meeting</option>
            {meetings.map((row) => <option key={row.id} value={row.id}>{new Date(row.scheduledStart).toLocaleString()}</option>)}
          </select>
          <label htmlFor="notes">Notes</label>
          <textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} />
          <div className="row">
            {!rec && <button type="button" className="btn" onClick={() => void start().catch((err: Error) => setError(err.message))}>Start recording</button>}
            {rec && <button type="button" className="btn" onClick={() => { recorder.current?.stop(); setRec(false) }}>Stop</button>}
            <button type="button" className="btn" disabled={!blob || !meetingId || notes.trim().length < 20} onClick={() => {
              if (!blob) return
              setError('')
              uploadRecording(meetingId, blob, notes.trim()).then((result) => setStatus(result.recordingStatus)).catch((err: Error) => setError(err.message))
            }}>Submit recording</button>
          </div>
          {error && <p role="alert">{error}</p>}
          {status && <p>Status <span className="badge">{status}</span></p>}
        </div>
      </div>
    </Page>
  )
}
