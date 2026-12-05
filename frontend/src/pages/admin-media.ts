export async function getPlayback(storageKey: string) {
  const csrf = document.cookie.match(/(?:^|; )ftc_csrf=([^;]*)/)?.[1] ?? ''
  const res = await fetch(`/recordings/${encodeURIComponent(storageKey)}`, {
    credentials: 'include',
    headers: csrf ? {'x-ftcrelay-csrf': decodeURIComponent(csrf)} : {},
  })
  if (!res.ok) throw new Error('Could not load the recording')
  return res.blob()
}
