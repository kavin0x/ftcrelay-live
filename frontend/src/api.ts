type GqlResult<T> = { data?: T; errors?: { message: string; extensions?: { code?: string } }[] }

export class GqlClientError extends Error {
  readonly code?: string

  constructor(message: string, code?: string) {
    super(message)
    this.name = 'GqlClientError'
    this.code = code
  }
}

export function csrfToken() {
  if (typeof document === 'undefined') return ''
  const match = document.cookie.match(/(?:^|; )ftc_csrf=([^;]*)/)
  return match?.[1] ? decodeURIComponent(match[1]) : ''
}

export async function gql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  const csrf = csrfToken()
  if (csrf) headers['x-ftcrelay-csrf'] = csrf
  const res = await fetch('/graphql', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({ query, variables }),
  })
  if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}`)
  const json = (await res.json()) as GqlResult<T>
  if (json.errors?.length) {
    const first = json.errors[0]!
    throw new GqlClientError(first.message, first.extensions?.code)
  }
  if (!json.data) throw new Error('Empty GraphQL response')
  return json.data
}

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export type UploadRecordingResult = { verified: boolean; recordingStatus: string }

export async function uploadRecording(meetingId: string, file: Blob, notes: string): Promise<UploadRecordingResult> {
  const intent = await gql<{ recordingUploadRequest: { storageKey: string; uploadUrl: string | null } }>(
    `mutation($meetingId: ID!) { recordingUploadRequest(meetingId: $meetingId) { storageKey uploadUrl } }`,
    { meetingId },
  )
  const { storageKey, uploadUrl } = intent.recordingUploadRequest
  const hash = await sha256Hex(file)
  if (uploadUrl) {
    const put = await fetch(uploadUrl, { method: 'PUT', body: file })
    if (!put.ok) throw new Error('Blob upload failed')
  } else {
    const form = new FormData()
    form.append('storageKey', storageKey)
    form.append('file', file, 'session.webm')
    const headers: Record<string, string> = {}
    const csrf = csrfToken()
    if (csrf) headers['x-ftcrelay-csrf'] = csrf
    const posted = await fetch('/upload', { method: 'POST', body: form, credentials: 'include', headers })
    if (!posted.ok) throw new Error('Upload failed')
  }
  const fin = await gql<{ finalizeRecording: UploadRecordingResult }>(
    `mutation($meetingId: ID!, $storageKey: String!, $sha256: String!, $notes: String) {
      finalizeRecording(meetingId: $meetingId, storageKey: $storageKey, sha256: $sha256, notes: $notes) { verified recordingStatus }
    }`,
    { meetingId, storageKey, sha256: hash, notes: notes || null },
  )
  return fin.finalizeRecording
}

export async function uploadFile(input: {
  purpose: 'SHARED' | 'EVIDENCE'
  filename: string
  contentType: string
  file: Blob
  connectionId?: string
  meetingId?: string
}) {
  const intent = await gql<{ fileUploadRequest: { storageKey: string; uploadUrl: string | null } }>(
    `mutation($purpose: FilePurpose!, $filename: String!, $contentType: String!, $connectionId: ID, $meetingId: ID) {
      fileUploadRequest(purpose: $purpose, filename: $filename, contentType: $contentType, connectionId: $connectionId, meetingId: $meetingId) { storageKey uploadUrl }
    }`,
    input,
  )
  const { storageKey, uploadUrl } = intent.fileUploadRequest
  const hash = await sha256Hex(input.file)
  if (uploadUrl) {
    const put = await fetch(uploadUrl, { method: 'PUT', body: input.file })
    if (!put.ok) throw new Error('Blob upload failed')
  } else {
    const form = new FormData()
    form.append('storageKey', storageKey)
    form.append('file', input.file, input.filename)
    const headers: Record<string, string> = {}
    const csrf = csrfToken()
    if (csrf) headers['x-ftcrelay-csrf'] = csrf
    const posted = await fetch('/upload', { method: 'POST', body: form, credentials: 'include', headers })
    if (!posted.ok) throw new Error('Upload failed')
  }
  return gql(`mutation($storageKey: String!, $sha256: String!) { finalizeFile(storageKey: $storageKey, sha256: $sha256) { id filename } }`, {
    storageKey,
    sha256: hash,
  })
}
