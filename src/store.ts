import { get, set } from 'idb-keyval'
import { useSyncExternalStore } from 'react'

export type BlockType =
  | 'text' | 'h1' | 'h2' | 'h3' | 'todo' | 'bullet' | 'number' | 'quote' | 'code' | 'divider' | 'page'

export interface Block {
  id: string
  type: BlockType
  text: string
  checked?: boolean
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
  shas: Record<string, string>
  cfg: Config | null
  sync: SyncState
}

const KEY = 'workspace-v1'
export const uid = () => crypto.randomUUID().replace(/-/g, '')
export const newBlock = (type: BlockType = 'text', text = ''): Block => ({ id: uid(), type, text, updatedAt: Date.now() })

let state: State = { loaded: false, pages: {}, dirty: [], shas: {}, cfg: null, sync: { status: 'idle', message: '', at: 0 } }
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
    const { pages, dirty, shas, cfg } = state
    set(KEY, { pages, dirty, shas, cfg })
  }, 300)
}
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => sel(state))
}
/** Called after every local edit; the sync engine uses it to schedule an upload. */
export const onEdit = (l: () => void) => { editListeners.add(l) }

export async function load() {
  const saved = (await get(KEY)) as Partial<State> | undefined
  state = { ...state, ...saved, loaded: true }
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
  return { id: uid(), title, icon: '', parentId, order: Date.now(), blocks: [newBlock()], removed: {}, updatedAt: Date.now() }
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
