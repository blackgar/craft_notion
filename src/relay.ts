// Live relay: sends each change straight to the other devices through a Supabase Realtime channel,
// so they see it in a fraction of a second. GitHub stays the place where everything is stored.
// Everything sent is encrypted on the device with a key kept in the data repository, so the relay service cannot read it.
//
// What travels is small: only the blocks that changed, plus the order of the page's blocks.
// Each changed block says which text it was typed over (`from`). A device whose own text is still that
// one simply takes the new text; a device that typed something else meanwhile merges the two (merge.ts).
import { sanitize } from './inline'
import { merge3 } from './merge'
import { Block, Page, Relay, Space, getState, mergePages, normalizePage, notifyEdit, onEdit, setState, spaceOf, typingState } from './store'
import { syncNow } from './github'

const MAX = 180_000 // characters in one message; anything larger is left to the regular GitHub sync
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

export interface Delta {
  id: string
  /** The page without its blocks. */
  meta: Omit<Page, 'blocks'>
  /** Ids of all the page's blocks, in order. */
  order: string[]
  blocks: { b: Block; from?: string }[]
}

/** One device's view of what the others already have. */
export function makePeer() {
  /** Block id -> the `updatedAt` last sent or received. */
  const known = new Map<string, number>()
  /** Block id -> the text last sent or received: what the other devices are typing over. */
  const base = new Map<string, string>()
  const sentAt: Record<string, number> = {}
  const waiting: Delta[] = []

  const learn = (p: Page) => { sentAt[p.id] = p.updatedAt; for (const b of p.blocks) { known.set(b.id, b.updatedAt); base.set(b.id, b.text) } }

  /** What changed in the page since the last time, ready to send. Null when nothing did. */
  function diff(p: Page): Delta | null {
    if (p.updatedAt <= (sentAt[p.id] ?? 0)) return null
    const blocks = p.blocks.filter((b) => known.get(b.id) !== b.updatedAt).map((b) => ({ b, from: base.get(b.id) }))
    const { blocks: _all, ...meta } = p
    learn(p)
    return { id: p.id, meta, order: p.blocks.map((b) => b.id), blocks }
  }

  /** Takes in what another device sent. Returns 'need' when this device lacks part of the page and must ask for all of it. */
  function apply(d: Delta): 'ok' | 'need' | 'later' {
    const s = getState()
    const mine = s.pages[d.id]
    // A block in which a Korean syllable is still being composed is left alone until it is finished.
    if (typingState.composing && d.blocks.some((x) => x.b.id === typingState.composing)) { waiting.push(d); return 'later' }
    const have = new Map((mine?.blocks ?? []).map((b) => [b.id, b]))
    const removed: Record<string, number> = { ...(d.meta.removed ?? {}) }
    for (const [k, v] of Object.entries(mine?.removed ?? {})) removed[k] = Math.max(v, removed[k] ?? 0)
    const gone = (b: Block) => !!removed[b.id] && removed[b.id] >= b.updatedAt
    const out = new Map(have)
    let mixed = false
    for (const { b, from } of d.blocks) {
      const m = have.get(b.id)
      const untouched = !m || m.text === from || m.text === b.text || base.get(b.id) === m.text
      let next = b
      if (m && !untouched) {
        // Both devices typed in this block. Keep both changes when they are in different places.
        const text = from === undefined ? null : merge3(from, m.text, b.text)
        if (text !== null) { next = { ...(b.updatedAt >= m.updatedAt ? b : m), text: sanitize(text), updatedAt: Date.now() }; mixed = true }
        else next = b.updatedAt >= m.updatedAt ? b : m
      } else if (m && m.updatedAt > b.updatedAt && m.text === b.text) next = m
      out.set(b.id, next)
      base.set(b.id, b.text)
      if (next === b) known.set(b.id, b.updatedAt)
      if (m && next.text !== m.text) typingState.remote.add(b.id)
    }
    const theirsNewer = !mine || d.meta.updatedAt >= mine.updatedAt
    const first = theirsNewer ? d.order : mine!.blocks.map((b) => b.id)
    const second = theirsNewer ? (mine?.blocks.map((b) => b.id) ?? []) : d.order
    const order = first.filter((id) => out.has(id))
    second.forEach((id, i) => {
      if (!out.has(id) || order.includes(id)) return
      const at = i ? order.indexOf(second[i - 1]) : -1
      order.splice(at + 1, 0, id)
    })
    const missing = d.order.some((id) => !out.has(id) && !removed[id])
    const blocks = order.map((id) => out.get(id)!).filter((b) => !gone(b))
    const meta = theirsNewer ? d.meta : (({ blocks: _b, ...rest }) => rest)(mine!)
    const page: Page = {
      ...meta, blocks, removed,
      shareId: mine?.shareId ?? d.meta.shareId,
      seed: undefined,
      updatedAt: mixed ? Date.now() : Math.max(mine?.updatedAt ?? 0, d.meta.updatedAt),
    }
    if (!mixed) sentAt[page.id] = page.updatedAt
    setState({ pages: { ...s.pages, [page.id]: page }, dirty: mixed && !s.dirty.includes(page.id) ? [...s.dirty, page.id] : s.dirty })
    if (mixed) notifyEdit() // the combined text goes back out, and up to GitHub
    return missing ? 'need' : 'ok'
  }

  /** A whole page, sent when a device asked for it. */
  function applyWhole(theirs: Page) {
    const s = getState()
    const mine = s.pages[theirs.id]
    const page = mine ? { ...mergePages(mine, theirs), updatedAt: Math.max(mine.updatedAt, theirs.updatedAt) } : theirs
    learn(page)
    setState({ pages: { ...s.pages, [page.id]: page } })
  }

  const retry = () => waiting.splice(0).map(apply)
  return { learn, diff, apply, applyWhole, retry }
}

const stop: Record<Space, (() => void) | null> = { '': null, shared: null }
const current: Record<Space, string> = { '': '', shared: '' }
const lives: Record<Space, boolean> = { '': false, shared: false }
const composed: Record<Space, (() => void) | null> = { '': null, shared: null }
const showLive = () => setState({ live: lives[''] || lives.shared })

/** One connection per repository: its pages only. */
async function start(relay: Relay, sp: Space) {
  const mine = (p?: Page | null) => !!p && spaceOf(p) === sp
  const { createClient } = await import('@supabase/supabase-js')
  const { key, room } = await keys(relay.secret)
  const client = createClient(relay.url, relay.key, { auth: { persistSession: false, autoRefreshToken: false }, realtime: { params: { eventsPerSecond: 30 } } })
  const channel = client.channel(room, { config: { broadcast: { self: false } } })
  const peer = makePeer()
  const post = async (event: string, body: unknown) => {
    const text = JSON.stringify(body)
    if (text.length <= MAX) channel.send({ type: 'broadcast', event, payload: await seal(key, text) })
  }
  const open = async <T>(payload: { iv: string; data: string }) => { try { return JSON.parse(await unseal(key, payload)) as T } catch { return null } } // not ours, or damaged
  let live = false
  let timer: number | undefined
  let last = 0
  const flush = () => {
    timer = undefined
    last = Date.now()
    if (!live) return
    for (const p of Object.values(getState().pages)) {
      if (p.seed || !mine(p)) continue
      const d = peer.diff(p)
      if (d) post('d', d)
    }
  }
  // Only what changes from now on is sent; what is already there came through GitHub.
  for (const p of Object.values(getState().pages)) peer.learn(p)
  // The first change after a pause goes out at once; while typing goes on, at most one message every 50 ms.
  const off = onEdit(() => { timer ??= window.setTimeout(flush, Math.max(0, 50 - (Date.now() - last))) })
  composed[sp] = () => { peer.retry(); flush() }
  typingState.onComposed = () => { composed['']?.(); composed.shared?.() }
  channel.on('broadcast', { event: 'd' }, async ({ payload }) => {
    const d = await open<Delta>(payload)
    if (d && (d.meta.space ?? '') === sp && peer.apply(d) === 'need') post('need', { id: d.id })
  })
  channel.on('broadcast', { event: 'need' }, async ({ payload }) => {
    const q = await open<{ id: string }>(payload)
    const p = q && getState().pages[q.id]
    if (p && !p.seed && mine(p)) post('page', p)
  })
  channel.on('broadcast', { event: 'page' }, async ({ payload }) => {
    const p = await open<Page>(payload)
    if (p) peer.applyWhole(normalizePage({ ...p, removed: p.removed ?? {}, space: sp || undefined }))
  })
  channel.subscribe((status) => {
    live = status === 'SUBSCRIBED'
    lives[sp] = live
    showLive()
    if (live) syncNow('poll') // catch up on whatever was missed while away
  })
  // A free project is paused after a week without requests; one small request per start counts as use.
  fetch(`${relay.url}/rest/v1/`, { headers: { apikey: relay.key } }).catch(() => {})
  return () => { off(); composed[sp] = null; clearTimeout(timer); client.removeChannel(channel); lives[sp] = false; showLive() }
}

/** Follows the settings: connects when a relay is set, reconnects when it changes, disconnects when it is removed. */
export function startRelay() {
  const check = async () => {
    for (const sp of ['', 'shared'] as Space[]) {
      const s = getState()
      const relay = sp ? (s.shared ? s.sharedRelay : null) : s.cfg ? s.relay : null
      const want = relay ? JSON.stringify(relay) : ''
      if (want === current[sp]) continue
      current[sp] = want
      stop[sp]?.()
      stop[sp] = null
      if (relay) try { stop[sp] = await start(relay, sp) } catch { lives[sp] = false; showLive() }
    }
  }
  setInterval(check, 1000)
  check()
}
