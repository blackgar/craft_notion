// Live relay: sends each change straight to the other devices through a Supabase Realtime channel,
// so they see it in well under a second. GitHub stays the place where everything is stored.
// Everything sent is encrypted on the device with a key kept in the data repository, so the relay service cannot read it.
import { Page, Relay, getState, mergePages, normalizePage, onEdit, setState } from './store'
import { syncNow } from './github'

const MAX = 180_000 // bytes of one message; larger pages are left to the regular GitHub sync
const b64 = (a: ArrayBuffer | Uint8Array) => { let s = ''; new Uint8Array(a as ArrayBuffer).forEach((b) => (s += String.fromCharCode(b))); return btoa(s) }
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const hex = (a: ArrayBuffer) => [...new Uint8Array(a)].map((b) => b.toString(16).padStart(2, '0')).join('')

export const newSecret = () => b64(crypto.getRandomValues(new Uint8Array(32)))

async function keys(secret: string) {
  const raw = bytes(secret)
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
  // The channel name is derived from the key, so it cannot be guessed from the repository name.
  const room = 'bn-' + hex(await crypto.subtle.digest('SHA-256', raw)).slice(0, 32)
  return { key, room }
}
export async function seal(key: CryptoKey, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  return { iv: b64(iv), data: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text))) }
}
export async function unseal(key: CryptoKey, m: { iv: string; data: string }) {
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(m.iv) }, key, bytes(m.data)))
}

/** Takes in a page another device just sent. Nothing is marked for upload: the sender uploads it. */
export function applyRemote(theirs: Page) {
  const s = getState()
  const mine = s.pages[theirs.id]
  if (mine && mine.updatedAt >= theirs.updatedAt && !s.dirty.includes(theirs.id)) return
  const page = mine ? { ...mergePages(mine, theirs), updatedAt: Math.max(mine.updatedAt, theirs.updatedAt) } : theirs
  sentAt[page.id] = page.updatedAt
  setState({ pages: { ...s.pages, [page.id]: page } })
}

const sentAt: Record<string, number> = {}
let stop: (() => void) | null = null
let current = ''

async function start(relay: Relay) {
  const { createClient } = await import('@supabase/supabase-js')
  const { key, room } = await keys(relay.secret)
  const client = createClient(relay.url, relay.key, { auth: { persistSession: false, autoRefreshToken: false }, realtime: { params: { eventsPerSecond: 8 } } })
  const channel = client.channel(room, { config: { broadcast: { self: false } } })
  let live = false
  let timer: number | undefined
  const flush = async () => {
    timer = undefined
    if (!live) return
    for (const p of Object.values(getState().pages)) {
      if (p.seed || p.updatedAt <= (sentAt[p.id] ?? 0)) continue
      const text = JSON.stringify(p)
      sentAt[p.id] = p.updatedAt
      if (text.length > MAX) continue
      channel.send({ type: 'broadcast', event: 'page', payload: await seal(key, text) })
    }
  }
  // Only what changes from now on is sent; what is already there came through GitHub.
  for (const p of Object.values(getState().pages)) sentAt[p.id] = p.updatedAt
  const off = onEdit(() => { timer ??= window.setTimeout(flush, 200) })
  channel.on('broadcast', { event: 'page' }, async ({ payload }) => {
    try { applyRemote(normalizePage({ removed: {}, ...JSON.parse(await unseal(key, payload)) } as Page)) } catch { /* not ours, or damaged */ }
  })
  channel.subscribe((status) => {
    live = status === 'SUBSCRIBED'
    setState({ live })
    if (live) syncNow('poll') // catch up on whatever was missed while away
  })
  // A free project is paused after a week without requests; one small request per start counts as use.
  fetch(`${relay.url}/rest/v1/`, { headers: { apikey: relay.key } }).catch(() => {})
  return () => { off(); clearTimeout(timer); client.removeChannel(channel); setState({ live: false }) }
}

/** Follows the settings: connects when a relay is set, reconnects when it changes, disconnects when it is removed. */
export function startRelay() {
  const check = async () => {
    const s = getState()
    const want = s.cfg && s.relay ? JSON.stringify(s.relay) : ''
    if (want === current) return
    current = want
    stop?.()
    stop = null
    if (want) try { stop = await start(s.relay!) } catch { setState({ live: false }) }
  }
  setInterval(check, 1000)
  check()
}
