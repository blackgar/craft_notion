// Sign-in for the two people who use this workspace.
//
// Passwords are checked by the sign-in service (Supabase Auth), never by this app, and are not kept anywhere on
// the device. What a signed-in person needs to reach their notes (the GitHub token and the names of their own and
// the shared repository) is kept by the service in one row only they can read, and encrypted before it leaves the
// device with a key made from their password, so the service itself holds nothing it could use.
//
// Without `auth.json` (the service's address and its public key) the app has no sign-in and works as before.
import type { SupabaseClient } from '@supabase/supabase-js'
import { clear, del, get, set } from 'idb-keyval'
import { connect, disconnect, repoName, syncNow } from './github'
import { User, getState, setState } from './store'

export interface Vault { token: string; repo: string; dir: string; name: string }

let client: SupabaseClient | null = null
const KEY = 'vault-key'
const b64 = (a: ArrayBuffer | Uint8Array) => { let s = ''; new Uint8Array(a as ArrayBuffer).forEach((b) => (s += String.fromCharCode(b))); return btoa(s) }
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

/** The key the vault is encrypted with. It cannot be read back out of the browser, only used. */
async function deriveKey(password: string, userId: string) {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(`blocknotes-vault:${userId}`), iterations: 600_000 },
    raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  )
  await set(KEY, key)
  return key
}
const vaultKey = async () => (await get(KEY)) as CryptoKey | undefined

async function readVault(): Promise<Vault | null> {
  const key = await vaultKey()
  const user = getState().user
  if (!client || !key || !user) return null
  const { data, error } = await client.from('vaults').select('data').eq('user_id', user.id).maybeSingle()
  if (error) throw new Error(`연결 정보를 받지 못했어요 (${error.message})`)
  if (!data?.data) return null
  try {
    const box = JSON.parse(data.data) as { iv: string; data: string }
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(box.iv) }, key, bytes(box.data))
    const v = JSON.parse(new TextDecoder().decode(plain)) as Vault
    return typeof v.token === 'string' && typeof v.repo === 'string' && typeof v.dir === 'string' ? v : null
  } catch { return null } // written with an earlier password: has to be entered again
}

async function writeVault(v: Vault) {
  const key = await vaultKey()
  const user = getState().user
  if (!client || !key || !user) throw new Error('다시 로그인해 주세요.')
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(v)))
  const { error } = await client.from('vaults').upsert({ user_id: user.id, data: JSON.stringify({ iv: b64(iv), data: b64(data) }), updated_at: new Date().toISOString() })
  if (error) throw new Error(`연결 정보를 저장하지 못했어요 (${error.message})`)
}

const who = (u: { id: string; email?: string | null }, name = ''): User => ({ id: u.id, email: u.email ?? '', name: name || (u.email ?? '').split('@')[0] })

/** Notes of someone else must never show up: everything kept on this device is dropped first. */
async function wipe(keepKey = true) {
  const key = keepKey ? await vaultKey() : undefined
  disconnect()
  await clear()
  if (key) await set(KEY, key)
  setState({ pages: {}, dirty: [], pendingFiles: [], pendingShared: [], shas: {} })
}

/** After sign-in: fetch the connection and open the notes with it. */
async function open(u: { id: string; email?: string | null }) {
  const before = getState().user
  if (before && before.id !== u.id) { setState({ auth: 'opening' }); await wipe() }
  setState({ user: who(u, before?.id === u.id ? before.name : '') })
  let v: Vault | null = null
  try { v = await readVault() } catch (e) {
    // Offline or the service is down: carry on with what this device already has.
    if (getState().cfg && before?.id === u.id) return setState({ auth: 'in' })
    throw e
  }
  if (!v || !(await vaultKey())) return setState({ auth: 'setup' })
  setState({ user: who(u, v.name) })
  const s = getState()
  const here = !!s.cfg && repoName(s.cfg) === v.repo && (s.cfg.dir ?? '') === v.dir
  const same = here && s.cfg!.token === v.token && !!s.shared
  if (!same) {
    // This device held another workspace (or none): start from what the repositories have.
    setState({ auth: 'opening' }) // the notes are fetched before anything is shown
    if (s.cfg && !here) await wipe()
    try { await connect(v.token, v.repo, { id: u.id, name: v.name, dir: v.dir }) } catch (e) {
      // The stored token no longer works (revoked or expired): ask for a new one.
      setState({ auth: 'setup' })
      throw e
    }
  }
  setState({ auth: 'in' })
}

export async function initAuth() {
  let cfg: { url?: string; key?: string } = {}
  try { cfg = await (await fetch('./auth.json', { cache: 'no-store' })).json() } catch { /* no sign-in in this copy */ }
  if (!cfg.url || !cfg.key || /secret|service_role/i.test(cfg.key)) return setState({ auth: 'off' })
  const { createClient } = await import('@supabase/supabase-js')
  // A link from a "reset password" mail lands here with the proof in the address.
  const recovering = /[#&]type=recovery/.test(location.hash)
  const confirmed = /[#&]type=(signup|invite|email)/.test(location.hash)
  client = createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'blocknotes-auth' } })
  setState({ authCfg: { url: cfg.url, key: cfg.key } })
  client.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') setState({ auth: 'recover', user: session ? who(session.user) : null })
    if (event === 'SIGNED_OUT' && getState().auth !== 'out') setState({ auth: 'out' })
  })
  const { data } = await client.auth.getSession()
  if (recovering) { if (location.hash.includes('access_token')) history.replaceState(null, '', location.pathname); return setState({ auth: 'recover', user: data.session ? who(data.session.user) : null }) }
  if (confirmed && location.hash.includes('access_token')) history.replaceState(null, '', location.pathname)
  // Coming back from the "confirm your address" mail: the address is proven, but the key that locks the
  // connection is made from the password, so the person signs in once with it.
  if (data.session && !(await vaultKey())) {
    await client.auth.signOut({ scope: 'local' }).catch(() => {})
    if (confirmed) sessionStorage.setItem('auth-note', '이메일 확인이 끝났어요. 이제 로그인해 주세요.')
    return setState({ auth: 'out' })
  }
  if (!data.session) return setState({ auth: 'out' })
  try { await open(data.session.user) } catch { if (getState().auth !== 'setup') setState({ auth: getState().cfg ? 'in' : 'setup' }) }
}

/** The same answer whether the address or the password was wrong, so neither can be probed. */
export async function signIn(email: string, password: string) {
  if (!client) throw new Error('로그인을 쓸 수 없는 상태예요.')
  const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password })
  if (error || !data.user) {
    if (error?.status === 429) throw new Error('시도가 너무 많았어요. 잠시 뒤에 다시 해 주세요.')
    if (error && !error.status) throw new Error('인터넷 연결을 확인해 주세요.')
    if (error?.code === 'email_not_confirmed') throw new Error('아직 이메일 확인이 안 됐어요. 받은 메일의 링크를 눌러 주세요.')
    throw new Error('이메일 또는 비밀번호가 맞지 않아요.')
  }
  await deriveKey(password, data.user.id)
  await open(data.user)
}

/** Stores how to reach the notes, after checking that it works. */
export async function saveConnection(token: string, repo: string, name: string, root = false) {
  const me = getState().user
  if (!me) throw new Error('다시 로그인해 주세요.')
  const shown = name.trim() || me.name
  const cfg = await connect(token.trim(), repo, { id: me.id, name: shown, root })
  const v: Vault = { token: token.trim(), repo: repoName(cfg), dir: cfg.dir ?? '', name: shown }
  await writeVault(v)
  const u = getState().user
  if (u) setState({ user: { ...u, name: v.name || u.name }, auth: 'in' })
}
/** The connection this device already has, for someone who used the app before sign-in existed. */
export const deviceConnection = () => { const s = getState(); return s.cfg ? { token: s.cfg.token, repo: repoName(s.cfg), dir: s.cfg.dir ?? '' } : null }

/** Asks for an account. Only invited addresses get one (the service checks the list), and the address has to be
 *  confirmed from the mail before the first sign-in. */
export async function signUp(email: string, password: string, name: string) {
  if (!client) throw new Error('가입을 쓸 수 없는 상태예요.')
  const bad = passwordProblem(password)
  if (bad) throw new Error(bad)
  const { error } = await client.auth.signUp({ email: email.trim().toLowerCase(), password, options: { emailRedirectTo: location.origin + location.pathname, data: { name: name.trim() } } })
  if (!error) return
  if (!error.status) throw new Error('인터넷 연결을 확인해 주세요.')
  if (error.status === 429) throw new Error('요청이 너무 많았어요. 잠시 뒤에 다시 해 주세요.')
  if (error.status === 403 || /not_invited/.test(error.message)) throw new Error('초대받은 이메일만 가입할 수 있어요. 초대한 사람에게 이 주소를 알려 주세요.')
  if (error.code === 'weak_password') throw new Error('더 어려운 비밀번호로 정해 주세요.')
  if (error.code === 'signup_disabled') throw new Error('지금은 가입을 받지 않아요.')
  throw new Error(`가입하지 못했어요 (${error.message})`)
}
export async function resendConfirm(email: string) {
  if (!client) return
  const { error } = await client.auth.resend({ type: 'signup', email: email.trim().toLowerCase(), options: { emailRedirectTo: location.origin + location.pathname } })
  if (error?.status === 429) throw new Error('방금 보냈어요. 잠시 뒤에 다시 해 주세요.')
}

/** Who may sign up: a list only the people in `admins` can see and change. */
export async function isAdmin() {
  const u = getState().user
  if (!client || !u) return false
  const { data } = await client.from('admins').select('user_id').eq('user_id', u.id).maybeSingle()
  return !!data
}
export async function listInvites(): Promise<string[]> {
  if (!client) return []
  const { data, error } = await client.from('invites').select('email').order('created_at')
  if (error) throw new Error(`초대 명단을 받지 못했어요 (${error.message})`)
  return (data ?? []).map((r) => r.email as string)
}
export async function addInvite(email: string) {
  const e = email.trim().toLowerCase()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error('이메일 주소를 확인해 주세요.')
  const { error } = await client!.from('invites').upsert({ email: e })
  if (error) throw new Error(`초대하지 못했어요 (${error.message})`)
}
export async function removeInvite(email: string) {
  const { error } = await client!.from('invites').delete().eq('email', email)
  if (error) throw new Error(`지우지 못했어요 (${error.message})`)
}

export async function sendReset(email: string) {
  if (!client) return
  await client.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + location.pathname })
}

export const passwordProblem = (p: string) =>
  p.length < 12 ? '12자 이상으로 정해 주세요.' : /^(.)\1+$/.test(p) || /^(?:0123456789|123456789012|password|qwerty)/i.test(p) ? '너무 쉬운 비밀번호예요.' : ''

/** Sets a new password. The vault is written again with the new key; after a reset by mail the old one cannot be
 *  read any more, so the connection has to be entered once more. */
export async function setPassword(password: string, current?: string) {
  const u = getState().user
  if (!client || !u) throw new Error('다시 로그인해 주세요.')
  const bad = passwordProblem(password)
  if (bad) throw new Error(bad)
  if (current !== undefined) {
    const { error } = await client.auth.signInWithPassword({ email: u.email, password: current })
    if (error) throw new Error('지금 비밀번호가 맞지 않아요.')
  }
  const old = current !== undefined ? await readVault().catch(() => null) : null
  const { error } = await client.auth.updateUser({ password })
  if (error) throw new Error(`비밀번호를 바꾸지 못했어요 (${error.message})`)
  await deriveKey(password, u.id)
  const mine: Vault | null = old ?? (() => { const d = deviceConnection(); return d && getState().shared ? { ...d, name: u.name } : null })()
  if (mine) { await writeVault(mine); setState({ auth: 'in' }) } else setState({ auth: 'setup' })
  // Other devices that are still signed in stop being so.
  await client.auth.signOut({ scope: 'others' }).catch(() => {})
}

/** The name shown to the others (comments, shared pages). Kept with the connection, so every device gets it. */
export async function setDisplayName(name: string) {
  const u = getState().user
  const shown = name.trim()
  if (!u) throw new Error('다시 로그인해 주세요.')
  if (!shown) throw new Error('이름을 넣어 주세요.')
  if (shown.length > 40) throw new Error('이름은 40자까지 쓸 수 있어요.')
  const v = await readVault()
  if (!v) throw new Error('연결 정보를 읽지 못했어요. 저장소를 다시 연결한 뒤 해 주세요.')
  await writeVault({ ...v, name: shown })
  setState({ user: { ...u, name: shown } })
}

/** True when something written here has not reached GitHub yet. */
export const unsent = () => { const s = getState(); return s.dirty.length + s.pendingFiles.length + s.pendingShared.length > 0 }

export async function signOut() {
  if (unsent()) await syncNow().catch(() => {})
  await client?.auth.signOut({ scope: 'local' }).catch(() => {})
  await wipe(false)
  await del(KEY)
  setState({ user: null, auth: 'out' })
  location.hash = ''
  location.reload()
}
