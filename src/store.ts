import { get, set } from 'idb-keyval'
import { useSyncExternalStore } from 'react'

export type BlockType =
  | 'text' | 'h1' | 'h2' | 'h3' | 'todo' | 'bullet' | 'number' | 'toggle' | 'quote' | 'callout' | 'code'
  | 'divider' | 'page' | 'image' | 'bookmark'
  | 'h4' | 'table' | 'database' | 'video' | 'audio' | 'file' | 'embed' | 'toc' | 'link'

export interface Comment { id: string; text: string; by: string; at: number }
export interface DbOption { id: string; name: string; color: string }
export interface DbProp { id: string; name: string; type: 'text' | 'number' | 'select' | 'date' | 'checkbox'; options?: DbOption[] }
export interface DbRow { id: string; title: string; values: Record<string, string | number | boolean>; note?: string }
/** A small database kept inside its block: rows, their properties, and how they are shown. */
export interface Database {
  title: string
  view: 'table' | 'board'
  props: DbProp[]
  rows: DbRow[]
  /** The select property whose options are the board's columns. */
  groupBy?: string
  sort?: { prop: string; dir: 1 | -1 }
}

export interface Block {
  id: string
  type: BlockType
  /** Inline HTML limited to bold, italic, underline, strike, code, links and colours. */
  text: string
  checked?: boolean
  /** A toggle whose children (the more indented blocks after it) are hidden. */
  collapsed?: boolean
  /** Colour names from the palette in styles.css. */
  color?: string
  bg?: string
  /** An address, image data, or `gh:files/…` for a file kept in the data repository. */
  src?: string
  /** File name and size in bytes of an attachment. */
  name?: string
  size?: number
  /** Cells of a simple table, as inline HTML. */
  rows?: string[][]
  header?: boolean
  db?: Database
  comments?: Comment[]
  indent?: number
  /** For a `page` block: the id of the child page. */
  ref?: string
  updatedAt: number
}

export interface Page {
  id: string
  title: string
  icon: string
  parentId: string | null
  /** Creation time; siblings are listed in this order. */
  order?: number
  blocks: Block[]
  /** Block id -> time it was removed, so a merge doesn't bring it back. */
  removed: Record<string, number>
  updatedAt: number
  deleted?: boolean
  shareId?: string
  cover?: string
  favorite?: boolean
  locked?: boolean
  wide?: boolean
  /** 2: block text is HTML. Older pages hold plain text and are converted when read. */
  v?: number
  /** The untouched welcome page made on a new device; never uploaded while a workspace already has pages. */
  seed?: boolean
}

export interface Config {
  token: string
  login: string
  owner: string
  repo: string
  branch: string
  publicRepo: string
}

export interface SyncState {
  status: 'idle' | 'syncing' | 'error'
  message: string
  at: number
}

export interface State {
  loaded: boolean
  pages: Record<string, Page>
  dirty: string[]
  /** Paths of attachments saved on this device but not uploaded yet. */
  pendingFiles: string[]
  shas: Record<string, string>
  cfg: Config | null
  sync: SyncState
}

const KEY = 'workspace-v1'
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export function normalizePage(p: Page): Page {
  if (p.v === 2) return p
  return { ...p, removed: p.removed ?? {}, v: 2, blocks: p.blocks.map((b) => ({ ...b, text: esc(b.text) })) }
}
export const uid = () => crypto.randomUUID().replace(/-/g, '')
export const newDatabase = (view: 'table' | 'board'): Database => ({
  title: '', view, groupBy: 'status', rows: [],
  props: [{ id: 'status', name: '상태', type: 'select', options: [
    { id: 'todo', name: '시작 전', color: 'gray' }, { id: 'doing', name: '진행 중', color: 'blue' }, { id: 'done', name: '완료', color: 'green' },
  ] }],
})
export const newBlock = (type: BlockType = 'text', text = ''): Block => ({ id: uid(), type, text, updatedAt: Date.now() })

let state: State = { loaded: false, pages: {}, dirty: [], pendingFiles: [], shas: {}, cfg: null, sync: { status: 'idle', message: '', at: 0 } }
const listeners = new Set<() => void>()
const editListeners = new Set<() => void>()
let saveTimer: number | undefined

export const getState = () => state
export function setState(patch: Partial<State>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
  if (!state.loaded) return
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    const { pages, dirty, shas, cfg, pendingFiles } = state
    set(KEY, { pages, dirty, shas, cfg, pendingFiles })
  }, 300)
}
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => sel(state))
}
/** Called after every local edit; the sync engine uses it to schedule an upload. */
export const onEdit = (l: () => void) => { editListeners.add(l) }
export const notifyEdit = () => editListeners.forEach((l) => l())

export async function load() {
  const saved = (await get(KEY)) as Partial<State> | undefined
  state = { ...state, ...saved, loaded: true }
  state.pages = Object.fromEntries(Object.entries(state.pages).map(([k, p]) => [k, normalizePage(p)]))
  if (Object.keys(state.pages).length === 0) {
    const p = makePage(null, '시작하기')
    p.blocks = [
      newBlock('text', '빈 줄에서 / 를 입력하면 블록 종류를 고를 수 있어요.'),
      newBlock('todo', '왼쪽 아래 설정에서 GitHub를 연결하기'),
      newBlock('todo', '다른 기기에서 같은 저장소를 연결해 동기화 확인하기'),
    ]
    p.seed = true
    state = { ...state, pages: { [p.id]: p }, dirty: [] }
  }
  listeners.forEach((l) => l())
}

function makePage(parentId: string | null, title = ''): Page {
  return { id: uid(), title, icon: '', parentId, order: Date.now(), v: 2, blocks: [newBlock()], removed: {}, updatedAt: Date.now() }
}

function touch(id: string, pages: Record<string, Page>) {
  setState({ pages, dirty: state.dirty.includes(id) ? state.dirty : [...state.dirty, id] })
  editListeners.forEach((l) => l())
}

export function createPage(parentId: string | null): string {
  const p = makePage(parentId)
  touch(p.id, { ...state.pages, [p.id]: p })
  return p.id
}

export function updatePage(id: string, fn: (p: Page) => Page) {
  const cur = state.pages[id]
  if (!cur) return
  touch(id, { ...state.pages, [id]: { ...fn(cur), seed: undefined, updatedAt: Date.now() } })
}

/** Moves a page and everything under it to the trash (kept in the file as `deleted`). */
export function deletePage(id: string) {
  const ids = [id]
  for (let i = 0; i < ids.length; i++) {
    for (const p of Object.values(state.pages)) if (p.parentId === ids[i] && !ids.includes(p.id)) ids.push(p.id)
  }
  const pages = { ...state.pages }
  for (const pid of ids) pages[pid] = { ...pages[pid], seed: undefined, deleted: true, updatedAt: Date.now() }
  setState({ pages, dirty: [...new Set([...state.dirty, ...ids])] })
  editListeners.forEach((l) => l())
}

export function restorePage(id: string) {
  updatePage(id, (p) => ({ ...p, deleted: false, parentId: p.parentId && !getState().pages[p.parentId]?.deleted ? p.parentId : null }))
}

export function duplicatePage(id: string): string | undefined {
  const src = state.pages[id]
  if (!src) return
  const now = Date.now()
  const copy: Page = {
    ...src, id: uid(), title: `${src.title || '제목 없음'} 복사본`, order: now, updatedAt: now, shareId: undefined, seed: undefined, removed: {},
    blocks: src.blocks.filter((b) => b.type !== 'page').map((b) => ({ ...b, id: uid(), updatedAt: now })),
  }
  touch(copy.id, { ...state.pages, [copy.id]: copy })
  return copy.id
}

export const childrenOf = (pages: Record<string, Page>, parentId: string | null) =>
  Object.values(pages)
    .filter((p) => !p.deleted && p.parentId === parentId)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id))

/** Block-level merge of two copies of the same page: the newer block wins, removals stick. */
export function mergePages(local: Page, remote: Page): Page {
  const removed: Record<string, number> = { ...remote.removed }
  for (const [k, v] of Object.entries(local.removed ?? {})) removed[k] = Math.max(v, removed[k] ?? 0)
  const newer = local.updatedAt >= remote.updatedAt ? local : remote
  const older = newer === local ? remote : local
  const byId = new Map<string, Block>()
  for (const b of older.blocks) byId.set(b.id, b)
  for (const b of newer.blocks) {
    const o = byId.get(b.id)
    byId.set(b.id, !o || b.updatedAt >= o.updatedAt ? b : o)
  }
  const alive = (b: Block) => !(removed[b.id] && removed[b.id] >= b.updatedAt)
  const blocks = newer.blocks.map((b) => byId.get(b.id)!).filter(alive)
  // Blocks only the older copy has are placed after the block they followed there.
  older.blocks.forEach((b, i) => {
    if (!alive(b) || blocks.some((x) => x.id === b.id)) return
    const prev = older.blocks[i - 1]
    const at = prev ? blocks.findIndex((x) => x.id === prev.id) : -1
    blocks.splice(at + 1, 0, b)
  })
  return { ...newer, blocks, removed, deleted: newer.deleted, shareId: local.shareId ?? remote.shareId, updatedAt: Date.now() }
}
