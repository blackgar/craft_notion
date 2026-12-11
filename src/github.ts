import { get, set } from 'idb-keyval'
import { Config, Page, Relay, Space, appBase, getState, mergePages, normalizePage, notifyEdit, onEdit, setState, sharePage, spaceOf, treeOf, uid } from './store'

const API = 'https://api.github.com'

/** Set when GitHub asks us to slow down; nothing is sent before this time. */
let pauseUntil = 0
/** Times of recent uploads, to stay well under GitHub's limit on writes (about 500 an hour). */
let pushes: number[] = []
/** Versions of a page that this device has already replaced. GitHub can show one again for a moment right after an upload; it must not be taken back. */
const replaced: Record<string, Set<string>> = {}
/** True while an upload is waiting for typing to pause; the regular checks then only receive. */
let typing = false

async function gh(token: string, path: string, init: RequestInit = {}) {
  const r = await send(token, path, init)
  if (r.status === 429 || (r.status === 403 && (r.headers.get('retry-after') || r.headers.get('x-ratelimit-remaining') === '0'))) {
    const reset = Number(r.headers.get('x-ratelimit-reset')) * 1000
    const wait = Number(r.headers.get('retry-after')) * 1000 || (r.headers.get('x-ratelimit-remaining') === '0' && reset > Date.now() ? reset - Date.now() : 60000)
    pauseUntil = Date.now() + Math.min(wait, 15 * 60000)
  }
  return r
}

function send(token: string, path: string, init: RequestInit = {}) {
  return fetch(API + path, {
    cache: 'no-store', // the browser would otherwise reuse GitHub's answers for a minute
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.headers ?? {}),
    },
  })
}

async function fail(r: Response, what: string): Promise<never> {
  let msg = ''
  try { msg = (await r.json()).message } catch { /* no body */ }
  const hint = /personal access token/i.test(msg)
    ? ' 이 토큰에는 필요한 권한이 없어요. 이 저장소의 Contents 읽기·쓰기 권한이 있는 토큰인지 확인해 주세요.'
    : ''
  throw new Error(`${what} 실패 (${r.status}${msg ? `: ${msg}` : ''})${hint}`)
}

const toB64 = (s: string) => {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  bytes.forEach((b) => (bin += String.fromCharCode(b)))
  return btoa(bin)
}

async function ensureRepo(token: string, owner: string, repo: string, isPrivate: boolean, mayCreate: boolean) {
  let r = await gh(token, `/repos/${owner}/${repo}`)
  if (r.status === 404 && mayCreate) {
    r = await gh(token, '/user/repos', {
      method: 'POST',
      body: JSON.stringify({ name: repo, private: isPrivate, auto_init: true, description: 'Craft_Notion data' }),
    })
  }
  if (!r.ok) await fail(r, `저장소 ${owner}/${repo} 열기`)
  return (await r.json()) as { default_branch: string; private: boolean }
}

/** `repoInput` is `name` (own repository, created when missing) or `owner/name` (one you were invited to). */
/** `repoInput` is `name` (own repository, created when missing) or `owner/name`.
 *  With sign-in (`who`), each person has a folder of their own in the repository and `common/` is the one both use:
 *  only those two are ever read on a device. */
export async function connect(token: string, repoInput: string, who?: { id: string; name: string; root?: boolean; dir?: string }): Promise<Config> {
  const u = await gh(token, '/user')
  if (!u.ok) await fail(u, 'GitHub 로그인')
  const login = (await u.json()).login as string
  const [a, b] = repoInput.trim().split('/')
  const owner = b ? a : login
  const repo = b ?? a
  const info = await ensureRepo(token, owner, repo, true, owner === login)
  const cfg: Config = { token, login, owner, repo, branch: info.default_branch, publicRepo: `${repo}-public`, dir: '' }
  if (who) cfg.dir = who.dir ?? (await join(cfg, who))
  const shared = who ? { ...cfg, dir: 'common/' } : null
  eng[''] = newEng(); eng.shared = newEng()
  const mine = Object.values(getState().pages).filter((p) => !p.seed).map((p) => p.id)
  setState({ cfg, shared, shas: {}, dirty: mine })
  await syncNow()
  return cfg
}

/** Finds this person's folder in `people.json`, or gives them one. The notes that were in the repository before
 *  sign-in existed sit at the top; one person, the one who says they are theirs, keeps using that place. */
async function join(cfg: Config, who: { id: string; name: string; root?: boolean }) {
  const path = `/repos/${cfg.owner}/${cfg.repo}/contents/people.json`
  const r = await gh(cfg.token, `${path}?ref=${cfg.branch}`)
  if (!r.ok && r.status !== 404) await fail(r, '사용자 목록 받기')
  const file = r.ok ? ((await r.json()) as { content: string; sha: string }) : null
  let people: Record<string, { name: string; dir: string }> = {}
  try { if (file) people = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g, '')), (c) => c.charCodeAt(0)))) } catch { /* unreadable: written again below */ }
  const had = people[who.id]
  const dir = had ? had.dir : who.root && !Object.values(people).some((p) => p.dir === '') ? '' : `u/${who.id.replace(/[^0-9a-z]/gi, '').slice(0, 12)}/`
  if (!had || had.name !== who.name) {
    people[who.id] = { name: who.name, dir }
    const w = await gh(cfg.token, path, { method: 'PUT', body: JSON.stringify({ message: 'update people.json', content: toB64(JSON.stringify(people, null, 1)), sha: file?.sha, branch: cfg.branch }) })
    if (!w.ok) await fail(w, '사용자 등록')
  }
  return dir
}
export const repoName = (c?: Config | null) => (c ? `${c.owner}/${c.repo}` : '')

/** A link that connects another device to the same workspace. It carries the token, so it is only ever shown as a QR code. */
export function linkCode(cfg: Config) {
  const data = btoa(JSON.stringify({ t: cfg.token, r: `${cfg.owner}/${cfg.repo}`, })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${appBase()}#/link/${data}`
}
/** Reads what `linkCode` wrote: the whole link, or only the part after `#/link/`. */
export function readLink(text: string): { token: string; repo: string } | null {
  try {
    const data = (/#\/link\/([\w-]+)/.exec(text)?.[1] ?? text).replace(/-/g, '+').replace(/_/g, '/')
    const o = JSON.parse(atob(data))
    return typeof o.t === 'string' && typeof o.r === 'string' ? { token: o.t, repo: o.r } : null
  } catch { return null }
}

/** Saves the live relay's settings into the data repository (or removes them when `relay` is null). */
export async function saveRelay(relay: Relay | null, sp: Space = '') {
  const cfg = cfgOf(sp)
  if (!cfg) throw new Error('먼저 GitHub를 연결해 주세요.')
  const path = `/repos/${cfg.owner}/${cfg.repo}/contents/${cfg.dir ?? ''}relay.json`
  const now = await gh(cfg.token, `${path}?ref=${cfg.branch}`)
  const sha = now.ok ? ((await now.json()).sha as string) : undefined
  const r = relay
    ? await gh(cfg.token, path, { method: 'PUT', body: JSON.stringify({ message: 'update relay.json', content: toB64(JSON.stringify(relay, null, 1)), sha, branch: cfg.branch }) })
    : sha ? await gh(cfg.token, path, { method: 'DELETE', body: JSON.stringify({ message: 'remove relay.json', sha, branch: cfg.branch }) }) : null
  if (r && !r.ok) await fail(r, '실시간 설정 저장')
  eng[sp].relaySha = relay && r ? ((await r.json()).content.sha as string) : ''
  setState(sp ? { sharedRelay: relay } : { relay })
}

export function disconnect() {
  eng[''] = newEng(); eng.shared = newEng()
  setState({ cfg: null, shared: null, shas: {}, relay: null, sharedRelay: null })
}

async function putFile(cfg: Config, owner: string, repo: string, branch: string | undefined, path: string, text: string, sha?: string) {
  const r = await gh(cfg.token, `/repos/${owner}/${repo}/contents/${path}`, {
    method: 'PUT',
    body: JSON.stringify({ message: `update ${path}`, content: toB64(text), sha, branch }),
  })
  if (r.status === 409 || r.status === 422) return null // someone else wrote first; merge on the next round
  if (!r.ok) await fail(r, '올리기')
  return (await r.json()).content.sha as string
}

// ---- Attachments: kept on this device first, then uploaded to `files/` in the data repository ----
const MIME: Record<string, string> = {
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg',
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
}
const typed = (b: Blob, path: string) => {
  const t = MIME[path.split('.').pop() ?? '']
  return t && b.type !== t ? new Blob([b], { type: t }) : b
}
const blobB64 = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader()
  r.onload = () => res(String(r.result).split(',')[1] ?? '')
  r.onerror = () => rej(r.error)
  r.readAsDataURL(b)
})
/** GitHub's own limit for one file. */
export const MAX_FILE = 100 * 1024 * 1024
/** GitHub's web API refuses uploads much above 25 MB (measured: 25 MB passes, 30 MB fails), so a larger file
 *  is stored as several parts of this size: `files/<id>.p<count><ext>.0`, `.1`, … and put together again when read. */
export const PART = 20 * 1024 * 1024
/** How many parts a path stands for (1 = stored as one file). */
const partCount = (path: string) => Number(/^files\/[0-9a-f]+\.p(\d+)(?:\.[a-z0-9]+)?$/.exec(path)?.[1] ?? 1)
const partPaths = (path: string) => (partCount(path) > 1 ? Array.from({ length: partCount(path) }, (_, i) => `${path}.${i}`) : [path])

export async function storeFile(file: File, sp: Space = '') {
  if (file.size >= MAX_FILE) throw new Error('100MB 이상인 파일은 올릴 수 없어요 (GitHub 한도)')
  const ext = (/\.[A-Za-z0-9]{1,8}$/.exec(file.name)?.[0] ?? '').toLowerCase()
  const n = Math.ceil(file.size / PART)
  const path = `files/${uid()}${n > 1 ? `.p${n}` : ''}${ext}`
  await set(`file:${path}`, file)
  queue(sp, partPaths(path))
  notifyEdit()
  return { src: `gh:${path}`, name: file.name, size: file.size }
}

async function fileBlob(path: string, sp: Space = ''): Promise<Blob> {
  const local = (await get(`file:${path}`)) as Blob | undefined
  if (local) return local
  let cfg = cfgOf(sp)
  if (!cfg) throw new Error('GitHub에 연결하면 볼 수 있어요')
  const got: Blob[] = []
  for (const part of partPaths(path)) {
    const ask = (c: Config) => gh(c.token, `/repos/${c.owner}/${c.repo}/contents/${c.dir ?? ''}${part}?ref=${c.branch}`, { headers: { Accept: 'application/vnd.github.raw+json' } })
    let r = await ask(cfg)
    // A page that has just moved between the two repositories can still have its file in the other one.
    const other = cfgOf(sp ? '' : 'shared')
    if (r.status === 404 && !got.length && other) { const o = await ask(other); if (o.ok) { r = o; cfg = other } }
    if (!r.ok) await fail(r, '파일 받기')
    got.push(await r.blob())
  }
  const b = got.length > 1 ? new Blob(got) : got[0]
  await set(`file:${path}`, b)
  return b
}

const urls = new Map<string, string>()
/** A local address for a `gh:files/…` attachment. */
export async function fileUrl(src: string, sp: Space = '') {
  const path = src.slice(3)
  let u = urls.get(path)
  if (!u) { u = URL.createObjectURL(typed(await fileBlob(path, sp), path)); urls.set(path, u) }
  return u
}
export const sharedFileUrl = (src: string) => fileUrl(src, 'shared')
/** The same for a published page, read from the public repository without signing in. */
export const publicFileUrl = (owner: string, repo: string) => async (src: string) => {
  const path = src.slice(3)
  let u = urls.get(`public:${path}`)
  if (!u) {
    const got: Blob[] = []
    for (const part of partPaths(path)) {
      const r = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/HEAD/${part}`)
      if (!r.ok) throw new Error('파일을 찾을 수 없어요')
      got.push(await r.blob())
    }
    u = URL.createObjectURL(typed(new Blob(got), path))
    urls.set(`public:${path}`, u)
  }
  return u
}

let running = false
let again = false
/** What is remembered about each of the two repositories between checks. */
const newEng = () => ({ etag: '', last: {} as Record<string, string>, relaySha: '', relayTried: false })
const eng: Record<Space, ReturnType<typeof newEng>> = { '': newEng(), shared: newEng() }
const cfgOf = (sp: Space) => (sp ? getState().shared ?? null : getState().cfg)
const pendingOf = (sp: Space) => (sp ? getState().pendingShared : getState().pendingFiles)
const setPending = (sp: Space, list: string[]) => setState(sp ? { pendingShared: list } : { pendingFiles: list })
const queue = (sp: Space, paths: string[]) => setPending(sp, [...new Set([...pendingOf(sp), ...paths])])

/** Shares a page with the other person, changes how, or takes it back; its attachments go along. */
export async function share(id: string, access: 'none' | 'view' | 'edit') {
  const root = getState().pages[id]
  if (!root) return id
  const to: Space = access === 'none' ? '' : 'shared'
  if (to && !getState().shared) throw new Error('공유 페이지는 로그인을 켠 뒤에 쓸 수 있어요.')
  const from = spaceOf(root)
  if (from !== to) {
    for (const p of treeOf(id)) for (const b of p.blocks) {
      if (!b.src?.startsWith('gh:')) continue
      await fileBlob(b.src.slice(3), from) // now also kept on this device, from where it is uploaded again
      queue(to, partPaths(b.src.slice(3)))
    }
  }
  return sharePage(id, access)
}

/** `true` skips looking at GitHub first: used right after an edit, so the upload starts at once. `'poll'` is the regular check. */
export async function syncNow(pushOnly: unknown = false) {
  const auth = getState().auth
  if (!getState().cfg || auth === 'out' || auth === 'recover' || auth === '') return // nothing moves while nobody is signed in
  if (running) { again = true; return }
  if (Date.now() < pauseUntil) {
    const at = new Date(pauseUntil).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })
    if (getState().sync.status !== 'error') setState({ sync: { status: 'error', message: `GitHub 요청 한도에 걸렸어요. ${at}쯤 다시 시도해요. 내용은 이 기기에 저장돼 있어요.`, at: Date.now() } })
    return
  }
  running = true
  // The badge only changes when something is really sent or received, not on every quiet check.
  const busy = () => { if (getState().sync.status !== 'syncing') setState({ sync: { status: 'syncing', message: '동기화 중', at: Date.now() } }) }
  try {
   for (const sp of ['', 'shared'] as Space[]) {
    const cfg = cfgOf(sp)
    if (!cfg) continue
    const e = eng[sp]
    const base = `/repos/${cfg.owner}/${cfg.repo}`
    const dir = cfg.dir ?? ''
    if (pushOnly !== true || (!sp && Object.values(getState().pages).some((p) => p.seed))) {
    // A 304 answer (nothing changed) doesn't count against GitHub's hourly request limit.
    const t = await gh(cfg.token, `${base}/git/trees/${cfg.branch}?recursive=1`, e.etag ? { headers: { 'If-None-Match': e.etag } } : {})
    let remote: Record<string, string> = {}
    if (t.status === 304) remote = e.last
    else if (t.ok) {
      e.etag = t.headers.get('etag') ?? ''
      let found = ''
      for (const e of (await t.json()).tree as { path: string; sha: string; type: string }[]) {
        if (!e.path.startsWith(dir)) continue // someone else's folder: never looked at
        const rest = e.path.slice(dir.length)
        const m = /^pages\/([0-9a-f]+)\.json$/.exec(rest)
        if (m && e.type === 'blob') remote[m[1]] = e.sha
        if (rest === 'relay.json') found = e.sha
      }
      // The live relay's settings travel with the workspace, so they are entered on one device only.
      if (found !== e.relaySha) {
        const r = found ? await gh(cfg.token, `${base}/contents/${dir}relay.json?ref=${cfg.branch}`, { headers: { Accept: 'application/vnd.github.raw+json' } }) : null
        const relay = r?.ok ? ((await r.json()) as Relay) : null
        if (!found || (relay?.url && relay.key && relay.secret)) { e.relaySha = found; setState(sp ? { sharedRelay: found ? relay : null } : { relay: found ? relay : null }) }
      }
      // With sign-in on, the same service passes changes on live: set up once per repository, by whoever gets there first.
      const svc = getState().authCfg
      if (!found && svc && !e.relayTried) {
        e.relayTried = true
        const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
        try { await saveRelay({ url: svc.url, key: svc.key, secret: key }, sp) } catch { /* the other device was first; picked up on the next check */ }
      }
    } else if (t.status !== 404 && t.status !== 409) await fail(t, '목록 받기')
    e.last = remote

    // Download what changed on GitHub, all at once.
    const changed = Object.entries(remote).filter(([id, sha]) => getState().shas[id] !== sha && !replaced[id]?.has(sha))
    if (changed.length) busy()
    for (let i = 0; i < changed.length; i += 6) await Promise.all(changed.slice(i, i + 6).map(async ([id, sha]) => {
      const r = await gh(cfg.token, `${base}/contents/${dir}pages/${id}.json?ref=${cfg.branch}`, {
        headers: { Accept: 'application/vnd.github.raw+json' },
      })
      if (!r.ok) await fail(r, '내려받기')
      const theirs = normalizePage({ removed: {}, ...(await r.json()), space: sp || undefined } as Page)
      const s = getState()
      const mine = s.pages[id]
      const isDirty = s.dirty.includes(id)
      // A copy that arrived over the live relay can be newer than what GitHub has so far.
      const page = mine && (isDirty || mine.updatedAt > theirs.updatedAt) ? mergePages(mine, theirs) : theirs
      setState({ pages: { ...s.pages, [id]: page }, shas: { ...s.shas, [id]: sha } })
    }))

    // The welcome page of a new device: dropped when the workspace already has pages, uploaded when it is empty.
    const seeds = sp ? [] : Object.values(getState().pages).filter((p) => p.seed)
    if (seeds.length) {
      const s = getState()
      const pages = { ...s.pages }
      const hasRemote = Object.keys(remote).length > 0
      for (const p of seeds) hasRemote ? delete pages[p.id] : (pages[p.id] = { ...p, seed: undefined })
      setState({ pages, dirty: hasRemote ? s.dirty : [...new Set([...s.dirty, ...seeds.map((p) => p.id)])] })
    }
    }

    // Attachments go first, so a page never points at a file that isn't there yet.
    const hold = pushOnly === 'poll' && typing
    if (!hold) {
    const here = (id: string) => spaceOf(getState().pages[id]) === sp
    if (pendingOf(sp).length || getState().dirty.some(here)) busy()
    // One upload per round, so that pages keep syncing between the parts of a large file.
    for (const path of pendingOf(sp).slice(0, 1)) {
      const part = /^(.+\.p\d+(?:\.[a-z0-9]+)?)\.(\d+)$/.exec(path)
      const whole = (await get(`file:${part ? part[1] : path}`)) as Blob | undefined
      const blob = whole && part ? whole.slice(Number(part[2]) * PART, (Number(part[2]) + 1) * PART) : whole
      if (blob) {
        const r = await gh(cfg.token, `${base}/contents/${dir}${path}`, {
          method: 'PUT',
          body: JSON.stringify({ message: `add ${path}`, content: await blobB64(blob), branch: cfg.branch }),
        })
        if (!r.ok && r.status !== 422) await fail(r, '파일 올리기') // 422: already there
      }
      setPending(sp, pendingOf(sp).filter((p) => p !== path))
      if (pendingOf(sp).length) again = true
    }

    // Upload what changed here, one file at a time.
    for (const id of getState().dirty.filter(here)) {
      const page = getState().pages[id]
      if (!page) continue
      // A page waits for its attachments, so no other device is pointed at a file that is not all there yet.
      const text = JSON.stringify(page, null, 1)
      if (pendingOf(sp).some((f) => text.includes(f.replace(/(\.p\d+(?:\.[a-z0-9]+)?)\.\d+$/, '$1')))) { again = true; continue }
      const before = page.updatedAt
      const old = getState().shas[id]
      const sha = await putFile(cfg, cfg.owner, cfg.repo, cfg.branch, `${dir}pages/${id}.json`, text, getState().shas[id])
      pushes.push(Date.now())
      if (!sha) { again = true; continue }
      if (old && old !== sha) (replaced[id] ??= new Set()).add(old)
      const s = getState()
      const still = s.pages[id]?.updatedAt !== before // edited again while uploading
      setState({ shas: { ...s.shas, [id]: sha }, dirty: still ? s.dirty : s.dirty.filter((d) => d !== id) })
    }
    }
   }
    if (getState().sync.status !== 'idle') setState({ sync: { status: 'idle', message: '동기화됨', at: Date.now() } })
  } catch (e) {
    setState({ sync: { status: 'error', message: e instanceof Error ? e.message : String(e), at: Date.now() } })
  } finally {
    running = false
    if (again) { again = false; setTimeout(syncNow, 150) }
  }
}

/** Starts background sync.
 *  Sending: about 0.8 s after typing stops, and at least every 4 s while typing goes on.
 *  Receiving: a check every 2 s while the window is visible. A check that finds nothing new (304) is free;
 *  GitHub does not count it against the hourly limit. */
export function startSync() {
  let timer: number | undefined
  let first = 0
  onEdit(() => {
    const now = Date.now()
    first ||= now
    typing = true
    pushes = pushes.filter((t) => now - t < 3600000)
    // Many uploads this hour: slow down so the limit on writes is never reached.
    // With the live relay on, the other devices already have the change; GitHub only needs it for safekeeping.
    const [pause, most] = pushes.length > 350 ? [8000, 15000] : pushes.length > 200 || getState().live ? [2500, 8000] : [800, 4000]
    clearTimeout(timer)
    timer = window.setTimeout(() => { first = 0; typing = false; syncNow(true) }, Math.max(0, Math.min(pause, first + most - now)))
  })
  setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) syncNow('poll') }, 2000)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow('poll') })
  window.addEventListener('focus', () => syncNow('poll'))
  window.addEventListener('online', () => syncNow())
  // Leaving the page with something unsent: try once more straight away.
  window.addEventListener('pagehide', () => { if (getState().dirty.length) syncNow(true) })
  syncNow()
}

/** Adds a GitHub user as a collaborator on the data repository. */
export async function invite(username: string, canEdit: boolean) {
  const cfg = getState().cfg
  if (!cfg) throw new Error('먼저 GitHub를 연결하세요')
  const r = await gh(cfg.token, `/repos/${cfg.owner}/${cfg.repo}/collaborators/${encodeURIComponent(username.trim())}`, {
    method: 'PUT',
    body: JSON.stringify({ permission: canEdit ? 'push' : 'pull' }),
  })
  if (!r.ok) await fail(r, '초대')
}

export const shareUrl = (cfg: Config, shareId: string) =>
  `${appBase()}#/s/${cfg.login}/${cfg.publicRepo}/${shareId}`

/** Writes a read-only copy of the page to the public repository and returns its link. */
export async function publish(page: Page): Promise<{ url: string; shareId: string }> {
  const cfg = getState().cfg
  if (!cfg) throw new Error('먼저 GitHub를 연결하세요')
  await ensureRepo(cfg.token, cfg.login, cfg.publicRepo, false, true)
  const shareId = page.shareId ?? uid()
  const path = `shared/${shareId}.json`
  const cur = await gh(cfg.token, `/repos/${cfg.login}/${cfg.publicRepo}/contents/${path}`)
  const sha = cur.ok ? ((await cur.json()).sha as string) : undefined
  // Comments stay private; attachments are copied next to the page.
  const blocks = page.blocks.map((b) => ({ ...b, comments: undefined }))
  // (page comments are left out too: only the fields listed below are copied)
  for (const b of blocks) {
    if (!b.src?.startsWith('gh:')) continue
    const whole = await fileBlob(b.src.slice(3), spaceOf(page))
    const parts = partPaths(b.src.slice(3))
    for (let i = 0; i < parts.length; i++) {
      const r = await gh(cfg.token, `/repos/${cfg.login}/${cfg.publicRepo}/contents/${parts[i]}`, {
        method: 'PUT',
        body: JSON.stringify({ message: `add ${parts[i]}`, content: await blobB64(parts.length > 1 ? whole.slice(i * PART, (i + 1) * PART) : whole) }),
      })
      if (!r.ok && r.status !== 422) await fail(r, '첨부 파일 공개')
    }
  }
  const copy = { title: page.title, icon: page.icon, cover: page.cover, v: page.v, blocks, updatedAt: page.updatedAt }
  const ok = await putFile(cfg, cfg.login, cfg.publicRepo, undefined, path, JSON.stringify(copy), sha)
  if (!ok) throw new Error('공개 사본을 올리지 못했어요. 다시 시도해 주세요')
  return { url: shareUrl(cfg, shareId), shareId }
}

export async function unpublish(shareId: string) {
  const cfg = getState().cfg
  if (!cfg) return
  const path = `/repos/${cfg.login}/${cfg.publicRepo}/contents/shared/${shareId}.json`
  const cur = await gh(cfg.token, path)
  if (!cur.ok) return
  const sha = (await cur.json()).sha
  const r = await gh(cfg.token, path, { method: 'DELETE', body: JSON.stringify({ message: 'unpublish', sha }) })
  if (!r.ok) await fail(r, '공유 끄기')
}

/** Reads a published page without signing in. */
export async function fetchShared(owner: string, repo: string, shareId: string) {
  const r = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/HEAD/shared/${shareId}.json`)
  if (!r.ok) throw new Error('공유된 페이지를 찾을 수 없어요')
  return normalizePage({ removed: {}, ...(await r.json()) } as Page)
}
