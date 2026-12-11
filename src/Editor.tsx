import { DragEvent, KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Columns, Comments, DatabaseView, Equation, Media, PageLink, Table, Toc, shrinkImage } from './Blocks'
import { IconPicker, PageIcon } from './Icon'
import { pageFontStack, usePrefs } from './prefs'
import { isImageIcon } from './emoji'
import { storeFile } from './github'
import { plain, sanitize } from './inline'
import { useLayer, usePlace } from './layers'
import { shiftCaret } from './merge'
import { Block, BlockType, Page, appBase, createPage, esc, newBlock, newDatabase, redo, toast, typingState, uid, undo, updatePage, useStore } from './store'

export const TYPES: { type: BlockType; label: string; hint: string; icon: string; variant?: string }[] = [
  { type: 'text', label: '텍스트', hint: '', icon: 'T' },
  { type: 'h1', label: '제목 1', hint: '#', icon: 'H1' },
  { type: 'h2', label: '제목 2', hint: '##', icon: 'H2' },
  { type: 'h3', label: '제목 3', hint: '###', icon: 'H3' },
  { type: 'h4', label: '제목 4', hint: '####', icon: 'H4' },
  { type: 'bullet', label: '글머리 기호 목록', hint: '-', icon: '•' },
  { type: 'number', label: '번호 매기기 목록', hint: '1.', icon: '1.' },
  { type: 'todo', label: '할 일 목록', hint: '[]', icon: '☑' },
  { type: 'toggle', label: '토글 목록', hint: '>', icon: '▸' },
  { type: 'page', label: '페이지', hint: '', icon: '📄' },
  { type: 'callout', label: '콜아웃', hint: '', icon: '💡' },
  { type: 'quote', label: '인용', hint: '"', icon: '❝' },
  { type: 'table', label: '표', hint: '', icon: '▦' },
  { type: 'divider', label: '구분선', hint: '---', icon: '—' },
  { type: 'link', label: '페이지 링크', hint: '', icon: '↗' },
  { type: 'image', label: '이미지', hint: '', icon: '🖼' },
  { type: 'code', label: '코드', hint: '```', icon: '</>' },
  { type: 'video', label: '동영상', hint: '', icon: '▶' },
  { type: 'audio', label: '오디오', hint: '', icon: '♪' },
  { type: 'file', label: '파일', hint: '', icon: '📎' },
  { type: 'bookmark', label: '웹 북마크', hint: '', icon: '🔗' },
  { type: 'embed', label: '임베드', hint: '', icon: '⧉' },
  { type: 'toc', label: '목차', hint: '', icon: '☰' },
  { type: 'columns', label: '열 (단 나누기)', hint: '', icon: '▯▯' },
  { type: 'equation', label: '수식 블록', hint: '', icon: '∑' },
  { type: 'database', label: '표 보기 (데이터베이스)', hint: '', icon: '▤', variant: 'table' },
  { type: 'database', label: '보드 보기 (데이터베이스)', hint: '', icon: '▥', variant: 'board' },
  { type: 'database', label: '리스트 보기 (데이터베이스)', hint: '', icon: '☰', variant: 'list' },
  { type: 'database', label: '갤러리 보기 (데이터베이스)', hint: '', icon: '▣', variant: 'gallery' },
  { type: 'database', label: '캘린더 보기 (데이터베이스)', hint: '', icon: '🗓', variant: 'calendar' },
]
const TURN_INTO: BlockType[] = ['text', 'h1', 'h2', 'h3', 'h4', 'bullet', 'number', 'todo', 'toggle', 'callout', 'quote', 'code']
const SHORTCUTS: [string, BlockType][] = [
  ['# ', 'h1'], ['## ', 'h2'], ['### ', 'h3'], ['#### ', 'h4'], ['- ', 'bullet'], ['* ', 'bullet'], ['1. ', 'number'],
  ['[] ', 'todo'], ['> ', 'toggle'], ['" ', 'quote'], ['```', 'code'], ['---', 'divider'],
]
const KEEPS_TYPE: BlockType[] = ['todo', 'bullet', 'number']
/** Blocks with no editable text. */
const MEDIA: BlockType[] = ['image', 'bookmark', 'video', 'audio', 'file', 'embed']
const VOID: BlockType[] = ['divider', 'page', 'link', 'table', 'database', 'toc', 'columns', 'equation', ...MEDIA]
/** Clipboard format that keeps block types when copying inside the app. */
const CLIP = 'application/x-craftnotion'
const noop = () => {}
const PLACEHOLDER: Partial<Record<BlockType, string>> = {
  text: "'/'를 눌러 블록을 삽입하세요", h1: '제목 1', h2: '제목 2', h3: '제목 3', h4: '제목 4', todo: '할 일', toggle: '토글', quote: '인용', callout: '내용을 입력하세요', code: '코드',
}
export const COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red']
const COLOR_LABEL: Record<string, string> = { default: '기본', gray: '회색', brown: '갈색', orange: '주황', yellow: '노랑', green: '초록', blue: '파랑', purple: '보라', pink: '분홍', red: '빨강' }
export const COVERS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8']

function caretOffset(el: HTMLElement) {
  const s = getSelection()
  if (!s || !s.rangeCount) return 0
  const r = s.getRangeAt(0)
  const pre = r.cloneRange()
  pre.selectNodeContents(el)
  pre.setEnd(r.startContainer, r.startOffset)
  return pre.toString().length
}

/** Offset of the end of the selection, in characters from the start of the block. */
function caretEnd(el: HTMLElement) {
  const s = getSelection()
  if (!s || !s.rangeCount) return 0
  const r = s.getRangeAt(0)
  const pre = r.cloneRange()
  pre.selectNodeContents(el)
  pre.setEnd(r.endContainer, r.endOffset)
  return pre.toString().length
}

/** Turns **bold**, *italic*, ~~strike~~ and `code` into formatting as the closing mark is typed. */
function inlineMarkdown() {
  const s = getSelection()
  const n = s?.anchorNode
  if (!s || !s.isCollapsed || !n || n.nodeType !== Node.TEXT_NODE || n.parentElement?.closest('code')) return
  const before = (n as Text).data.slice(0, s.anchorOffset)
  const rules: [RegExp, string, string][] = [
    [/\*\*([^*]+)\*\*$/, 'b', 'bold'], [/~~([^~]+)~~$/, 's', 'strikeThrough'], [/`([^`]+)`$/, 'code', ''],
    [/(?<![*\w])\*([^*\s][^*]*)\*$/, 'i', 'italic'], [/(?<![_\w])_([^_\s][^_]*)_$/, 'i', 'italic'],
  ]
  for (const [re, tag, cmd] of rules) {
    const m = re.exec(before)
    if (!m) continue
    const r = document.createRange()
    r.setStart(n, m.index)
    r.setEnd(n, s.anchorOffset)
    r.deleteContents()
    const el = document.createElement(tag)
    el.textContent = m[1]
    r.insertNode(el)
    const after = document.createRange()
    if (cmd) {
      after.selectNodeContents(el)
      after.collapse(false)
      s.removeAllRanges()
      s.addRange(after)
      document.execCommand('styleWithCSS', false, 'false')
      if (document.queryCommandState(cmd)) document.execCommand(cmd) // what is typed next is plain again
    } else {
      const gap = document.createTextNode(' ')
      el.after(gap)
      after.setStart(gap, 1)
      after.collapse(true)
      s.removeAllRanges()
      s.addRange(after)
    }
    return
  }
}

/** A pasted line becomes the block its Markdown mark asks for. */
function lineBlock(line: string): Block {
  const todo = /^\s*[-*]?\s*\[( |x|X)?\]\s+(.*)$/.exec(line)
  if (todo) return { ...newBlock('todo', esc(todo[2])), checked: /x/i.test(todo[1] ?? '') }
  const marks: [RegExp, BlockType][] = [[/^#### /, 'h4'], [/^### /, 'h3'], [/^## /, 'h2'], [/^# /, 'h1'], [/^\s*[-*•] /, 'bullet'], [/^\s*\d+[.)] /, 'number'], [/^> /, 'quote']]
  for (const [re, type] of marks) if (re.test(line)) return newBlock(type, esc(line.replace(re, '')))
  return /^(---|\*\*\*)\s*$/.test(line) ? newBlock('divider') : newBlock('text', esc(line))
}

function placeCaret(el: HTMLElement, offset: number) {
  el.focus()
  const s = getSelection()
  if (!s) return
  const r = document.createRange()
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let left = offset
  let node = w.nextNode() as Text | null
  let last: Text | null = null
  while (node) {
    if (left <= node.length) { r.setStart(node, left); break }
    left -= node.length
    last = node
    node = w.nextNode() as Text | null
  }
  if (!node) last ? r.setStart(last, last.length) : r.setStart(el, 0)
  r.collapse(true)
  s.removeAllRanges()
  s.addRange(r)
}

export function numbering(blocks: Block[]) {
  const out: number[] = []
  blocks.forEach((b, i) => {
    if (b.type !== 'number') return out.push(0)
    // The item before this one on the same level; deeper items in between belong to that item and don't break the count.
    const level = b.indent ?? 0
    let j = i - 1
    while (j >= 0 && (blocks[j].indent ?? 0) > level) j--
    out.push(j >= 0 && blocks[j].type === 'number' && (blocks[j].indent ?? 0) === level ? out[j] + 1 : 1)
  })
  return out
}

const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
/** 1. 2. 3. on the first level, a. b. c. one level in, i. ii. iii. the next, then round again. */
export function numberLabel(n: number, indent = 0) {
  const kind = indent % 3
  if (kind === 0) return `${n}.`
  let out = ''
  if (kind === 1) for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) out = String.fromCharCode(97 + ((k - 1) % 26)) + out
  else for (const [v, r] of ROMAN) while (n >= v) { out += r; n -= v }
  return `${out}.`
}
/** Drawn shapes, not characters: a character's size and weight differ from font to font. */
const BULLETS = ['full', 'ring', 'square']

/** Indexes of blocks hidden inside a collapsed toggle. */
function hiddenSet(blocks: Block[]) {
  const hidden = new Set<number>()
  let under = -1
  blocks.forEach((b, i) => {
    const ind = b.indent ?? 0
    if (under >= 0 && ind > under) { hidden.add(i); return }
    under = b.type === 'toggle' && b.collapsed ? ind : -1
  })
  return hidden
}
/** End index of a block together with the more indented blocks after it. */
function subtreeEnd(blocks: Block[], i: number) {
  const ind = blocks[i].indent ?? 0
  let j = i + 1
  while (j < blocks.length && (blocks[j].indent ?? 0) > ind) j++
  return j
}

function Prefix({ b, number, onCheck, onToggle }: { b: Block; number: number; onCheck?: (v: boolean) => void; onToggle?: () => void }) {
  if (b.type === 'todo') return <input type="checkbox" aria-label={b.checked ? '완료 취소' : '완료로 표시'} checked={!!b.checked} disabled={!onCheck} onChange={(e) => onCheck?.(e.target.checked)} />
  if (b.type === 'bullet') return <span className="marker"><i className={`dot-mark ${BULLETS[(b.indent ?? 0) % 3]}`} /></span>
  if (b.type === 'number') return <span className="marker">{numberLabel(number, b.indent)}</span>
  if (b.type === 'toggle') return <button className="marker arrow" tabIndex={-1} aria-label="토글 열기/닫기" onClick={onToggle}>{b.collapsed ? '▸' : '▾'}</button>
  if (b.type === 'callout') return <span className="marker">💡</span>
  return null
}
const blockClass = (b: Block) => `block ${b.type}${b.color && b.color !== 'default' ? ` fg-${b.color}` : ''}${b.bg && b.bg !== 'default' ? ` bg-${b.bg}` : ''}`

/** Read-only rendering, used for shared and locked pages. */
export function ReadOnlyBlocks({ blocks }: { blocks: Block[] }) {
  const [flipped, setFlipped] = useState<Record<string, boolean>>({})
  const shown = blocks.map((b) => (b.type === 'toggle' && flipped[b.id] ? { ...b, collapsed: !b.collapsed } : b))
  const hidden = hiddenSet(shown)
  const numbers = numbering(blocks)
  return (
    <>
      {shown.map((b, i) => {
        if (hidden.has(i)) return null
        if (b.type === 'divider') return <hr key={b.id} className="divider" />
        if (b.type === 'page') return <div key={b.id} className="block page">📄 하위 페이지</div>
        if (b.type === 'link') return <PageLink key={b.id} b={b} patch={noop} pages={{}} readOnly />
        if (b.type === 'toc') return <Toc key={b.id} blocks={blocks} />
        if (b.type === 'table') return <Table key={b.id} b={b} patch={noop} readOnly />
        if (b.type === 'columns') return <Columns key={b.id} b={b} patch={noop} readOnly />
        if (b.type === 'equation') return <Equation key={b.id} b={b} patch={noop} readOnly />
        if (b.type === 'database') return <FrozenDb key={b.id} b={b} />
        if (MEDIA.includes(b.type)) return <Media key={b.id} b={b} patch={noop} readOnly />
        return (
          <div key={b.id} data-block={b.id} className={blockClass(b)} style={{ marginLeft: (b.indent ?? 0) * 24 }}>
            <Prefix b={b} number={numbers[i]} onToggle={() => setFlipped({ ...flipped, [b.id]: !flipped[b.id] })} />
            <div className={`content${b.checked ? ' done' : ''}`} dangerouslySetInnerHTML={{ __html: sanitize(b.text) }} />
          </div>
        )
      })}
    </>
  )
}

/** A read-only database that still lets the reader switch view, sort and search. */
function FrozenDb({ b }: { b: Block }) {
  const [local, setLocal] = useState(b)
  return <DatabaseView b={local} patch={(part) => setLocal({ ...local, ...part })} readOnly />
}

type Menu =
  | { kind: 'slash'; id: string; query: string; index: number }
  | { kind: 'mention'; id: string; query: string; index: number }
  | { kind: 'block'; id: string; sub?: 'turn' | 'color' }
  | null

export function Editor({ page, focusBlock }: { page: Page; focusBlock?: string }) {
  const els = useRef(new Map<string, HTMLDivElement>())
  const root = useRef<HTMLDivElement | null>(null)
  const titleEl = useRef<HTMLTextAreaElement | null>(null)
  const focusNext = useRef<{ id: string; offset: number } | null>(null)
  const [menu, setMenu] = useState<Menu>(null)
  const [drag, setDrag] = useState<{ id: string; over?: string; after?: boolean } | null>(null)
  const [bar, setBar] = useState<{ x: number; y: number } | null>(null)
  const [picker, setPicker] = useState<'icon' | 'cover' | null>(null)
  const prefs = usePrefs()
  /** Whole blocks picked with ⌘A, Shift+click, the handle or a drag in the margin. */
  const [sel, setSel] = useState<string[]>([])
  const [commenting, setCommenting] = useState<string | null>(null)
  const [link, setLink] = useState<{ range: Range; url: string } | null>(null)
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const dragged = useRef(false)
  const pages = useStore((s) => s.pages)
  const author = useStore((s) => s.user?.name || s.cfg?.login) ?? '나'
  const live = useRef({ sel, blocks: page.blocks, locked: !!page.locked, link: false })
  live.current = { sel, blocks: page.blocks, locked: !!page.locked, link: !!link }
  const blocks = page.blocks
  const numbers = numbering(blocks)
  const hidden = hiddenSet(blocks)

  // A new page opens with the caret in its title (after the previous page's block lets go of focus).
  useEffect(() => { if (!page.title) setTimeout(() => titleEl.current?.focus(), 0) }, [])
  // The title grows to as many lines as it needs.
  useLayoutEffect(() => {
    const el = titleEl.current
    if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px` }
  }, [page.title, page.wide])
  // Opened from a block link: bring that block into view and mark it.
  useEffect(() => {
    if (!focusBlock) return
    const t = setTimeout(() => {
      root.current?.querySelector(`[data-block="${focusBlock}"]`)?.scrollIntoView({ block: 'center' })
      setSel([focusBlock])
    }, 100)
    return () => clearTimeout(t)
  }, [focusBlock])
  const barBlock = useRef('')
  // On a phone: a row of buttons that sits on top of the keyboard while a block is being edited.
  const [touchBar, setTouchBar] = useState<{ id: string; bottom: number; keys: boolean } | null>(null)
  useEffect(() => {
    // The tallest view seen is the screen without a keyboard. A view much shorter than it means the keyboard is up,
    // whether the browser slides the page (bottom > 0) or the app shrinks the whole window (bottom = 0).
    let tall = 0
    const isTouch = () => matchMedia('(pointer: coarse)').matches || innerWidth <= 720
    const place = () => {
      const a = document.activeElement as HTMLElement | null
      const id = a && root.current?.contains(a) && a.classList.contains('content') ? a.dataset.id : undefined
      const vv = window.visualViewport
      const h = vv ? vv.height : innerHeight
      tall = Math.max(tall, innerHeight, h)
      const bottom = vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0
      setTouchBar(id && isTouch() ? { id, bottom, keys: bottom > 0 || h < tall - 120 } : null)
    }
    const later = () => setTimeout(place, 0)
    document.addEventListener('focusin', place)
    document.addEventListener('focusout', later)
    window.visualViewport?.addEventListener('resize', place)
    window.visualViewport?.addEventListener('scroll', place)
    return () => {
      document.removeEventListener('focusin', place)
      document.removeEventListener('focusout', later)
      window.visualViewport?.removeEventListener('resize', place)
      window.visualViewport?.removeEventListener('scroll', place)
    }
  }, [])
  const [pageTalk, setPageTalk] = useState(false)
  // Everything that opens over the page closes the same way: Esc, or a press outside (layers.ts).
  const q = (sel: string) => () => root.current?.querySelector(sel)
  useLayer(picker === 'cover', () => setPicker(null), q('.menu.picker'), { keep: '.page-icon, .head-actions' })
  useLayer(picker === 'icon', () => setPicker(null), q('.menu.icon-picker'), { keep: '.page-icon, .head-actions' })
  useLayer(pageTalk && !page.comments?.length, () => setPageTalk(false), q('.comments.inline'), { outside: false })
  useLayer(!!commenting, () => setCommenting(null), q('.comments:not(.inline)'), { keep: '.cbadge' })
  useLayer(menu?.kind === 'block', () => setMenu(null), q('.menu.block-menu'), { keep: '.grip, .touch-bar' })
  useLayer(menu?.kind === 'slash' || menu?.kind === 'mention', () => setMenu(null), q('.menu.type-menu'), { keep: '.content' })
  useLayer(!!link, () => setLink(null), q('.format-bar'))
  // …and opens right under what it belongs to, inside the window.
  const qm = (sel: string) => () => root.current?.querySelector<HTMLElement>(sel)
  const rowOf = (id?: string | null) => (id ? root.current?.querySelector(`[data-block="${id}"]`) : null)
  const caretRect = () => {
    const s = getSelection()
    const r = s?.rangeCount ? s.getRangeAt(0) : null
    const c = r && (r.getClientRects()[0] ?? r.getBoundingClientRect())
    const el = menu && 'id' in menu ? els.current.get(menu.id) : null
    return c && c.height ? c : el?.getBoundingClientRect()
  }
  usePlace(!!picker, qm('.menu.picker, .menu.icon-picker'), () => root.current?.querySelector(`[data-anchor="${picker}"]`)?.getBoundingClientRect(), 'start', [picker])
  usePlace(menu?.kind === 'block', qm('.menu.block-menu'), () => {
    const row = rowOf(menu && 'id' in menu ? menu.id : null)
    const g = row?.querySelector('.grip')?.getBoundingClientRect()
    return g && g.width ? g : row?.getBoundingClientRect()
  }, 'start', [menu])
  usePlace(menu?.kind === 'slash' || menu?.kind === 'mention', qm('.menu.type-menu'), caretRect, 'start', [menu])
  usePlace(!!commenting, qm('.comments:not(.inline)'), () => {
    const row = rowOf(commenting)
    return (row?.querySelector('.cbadge') ?? row?.querySelector('.content') ?? row)?.getBoundingClientRect()
  }, 'end', [commenting])
  useLayoutEffect(() => {
    const f = focusNext.current
    if (!f) return
    const el = els.current.get(f.id)
    if (el) placeCaret(el, f.offset)
    focusNext.current = null
  })
  // The formatting bar follows the text selection.
  useEffect(() => {
    const f = () => {
      if (live.current.link) return // the link box has the focus; keep the bar where it is
      const s = getSelection()
      const inText = s?.anchorNode && root.current?.contains(s.anchorNode) && (s.anchorNode instanceof Element ? s.anchorNode : s.anchorNode.parentElement)?.closest('.content')
      if (!s || s.isCollapsed || !s.rangeCount || !inText) return setBar(null)
      barBlock.current = (inText as HTMLElement).dataset.id ?? ''
      const r = s.getRangeAt(0).getBoundingClientRect()
      // On a phone the system's own copy/paste bubble sits above the selection, so ours goes below it.
      const below = matchMedia('(pointer: coarse)').matches
      setBar({ x: Math.max(8, Math.min(r.left, innerWidth - 340)), y: below ? r.bottom + 10 : Math.max(8, r.top - 44) })
    }
    document.addEventListener('selectionchange', f)
    return () => document.removeEventListener('selectionchange', f)
  }, [])

  const change = (fn: (blocks: Block[], removed: Record<string, number>) => Block[], tag = '') =>
    updatePage(page.id, (p) => {
      const removed = { ...p.removed }
      return { ...p, blocks: fn(p.blocks, removed), removed }
    }, tag)
  const patch = (id: string, part: Partial<Block>, tag = '') =>
    change((bs) => bs.map((b) => (b.id === id ? { ...b, ...part, updatedAt: Date.now() } : b)), tag)
  /** Undo or redo for the whole page. The focused block lets go first so its text can be replaced, then gets the caret back. */
  const timeTravel = (forward: boolean) => {
    const a = document.activeElement as HTMLElement | null
    const id = a?.dataset?.id
    const offset = id && a ? caretOffset(a) : 0
    if (a && a !== document.body) a.blur()
    if (!(forward ? redo : undo)(page.id)) { if (id && a) placeCaret(a, offset); return }
    setSel([])
    setMenu(null)
    if (id) focusNext.current = { id, offset }
  }
  const addFiles = async (files: File[], afterId?: string) => {
    const made: Block[] = []
    for (const f of files) {
      try {
        if (f.type.startsWith('image/')) made.push({ ...newBlock('image'), src: await shrinkImage(f) })
        else made.push({ ...newBlock(f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : 'file'), ...(await storeFile(f, page.space ?? '')) })
      } catch (err) { toast(`${f.name}: ${err instanceof Error ? err.message : '추가하지 못했어요'}`) }
    }
    if (made.length) change((bs) => { const i = afterId ? bs.findIndex((x) => x.id === afterId) : bs.length - 1; return [...bs.slice(0, i + 1), ...made, ...bs.slice(i + 1)] })
  }
  const setDom = (id: string, html: string) => { const el = els.current.get(id); if (el) el.innerHTML = html }
  const remove = (b: Block) => change((bs, removed) => {
    const i = bs.findIndex((x) => x.id === b.id)
    if (i < 0) return bs
    const end = b.type === 'toggle' ? subtreeEnd(bs, i) : i + 1
    bs.slice(i, end).forEach((x) => (removed[x.id] = Date.now()))
    const rest = [...bs.slice(0, i), ...bs.slice(end)]
    return rest.length ? rest : [newBlock()]
  })
  const insertAfter = (b: Block, nb: Block) => {
    change((bs) => bs.flatMap((x) => (x.id === b.id ? [x, nb] : [x])))
    focusNext.current = { id: nb.id, offset: 0 }
  }
  const duplicate = (b: Block) => change((bs) => {
    const i = bs.findIndex((x) => x.id === b.id)
    const end = subtreeEnd(bs, i)
    const copies = bs.slice(i, end).filter((x) => x.type !== 'page').map((x) => ({ ...x, id: uid(), updatedAt: Date.now() }))
    return [...bs.slice(0, end), ...copies, ...bs.slice(end)]
  })
  const clone = (x: Block): Block => ({ ...x, id: uid(), updatedAt: Date.now(), comments: undefined })
  const removeMany = (ids: string[]) => change((bs, removed) => {
    ids.forEach((id) => (removed[id] = Date.now()))
    const rest = bs.filter((x) => !ids.includes(x.id))
    return rest.length ? rest : [newBlock()]
  })
  const duplicateMany = (ids: string[]) => change((bs) => {
    const last = Math.max(...ids.map((id) => bs.findIndex((x) => x.id === id)))
    const copies = bs.filter((x) => ids.includes(x.id) && x.type !== 'page').map(clone)
    return [...bs.slice(0, last + 1), ...copies, ...bs.slice(last + 1)]
  })
  const patchMany = (ids: string[], part: Partial<Block>) =>
    change((bs) => bs.map((x) => (ids.includes(x.id) && !VOID.includes(x.type) ? { ...x, ...part, updatedAt: Date.now() } : x)))
  const selectAll = () => {
    ;(document.activeElement as HTMLElement | null)?.blur()
    getSelection()?.removeAllRanges()
    setSel(live.current.blocks.map((x) => x.id))
  }

  // Keys and clipboard while whole blocks are selected (no caret anywhere).
  useEffect(() => {
    const key = (e: WindowEventMap['keydown']) => {
      const { sel, blocks, locked } = live.current
      const t = e.target as HTMLElement
      const mod = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      // Undo and redo cover the whole page; small boxes (comment, link, search, address) keep the browser's own.
      if (mod && (k === 'z' || k === 'y') && !e.altKey && !t.closest('.comments, .format-bar, .embed-form, .menu, .modal:not(.row-modal)')) {
        e.preventDefault()
        if (!locked) timeTravel(k === 'y' || e.shiftKey)
        return
      }
      if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || document.querySelector('.overlay')) return
      if (mod && k === 'a') { e.preventDefault(); return selectAll() }
      if (!sel.length) return
      if (e.key === 'Escape') return setSel([])
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        const idx = sel.map((id) => blocks.findIndex((x) => x.id === id)).sort((a, z) => a - z)
        const d = e.key === 'ArrowUp' ? -1 : 1
        const next = blocks[(d < 0 ? idx[0] : idx[idx.length - 1]) + d]
        if (next) setSel(e.shiftKey ? [...sel, next.id] : [next.id])
        return
      }
      if (locked) return
      if (e.key === 'Tab') {
        e.preventDefault()
        const d = e.shiftKey ? -1 : 1
        return change((bs) => bs.map((x) => (sel.includes(x.id) ? { ...x, indent: Math.max(0, Math.min(6, (x.indent ?? 0) + d)), updatedAt: Date.now() } : x)))
      }
      if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); removeMany(sel); setSel([]) }
      else if (mod && k === 'd') { e.preventDefault(); duplicateMany(sel) }
      else if (e.key === 'Enter') { e.preventDefault(); const el = els.current.get(sel[0]); setSel([]); el?.focus() }
    }
    const copy = (e: ClipboardEvent) => {
      const { sel, blocks, locked } = live.current
      if (!sel.length) return
      const picked = blocks.filter((x) => sel.includes(x.id))
      e.clipboardData?.setData('text/plain', picked.map((x) => plain(x.text)).join('\n'))
      e.clipboardData?.setData(CLIP, JSON.stringify(picked))
      e.preventDefault()
      if (e.type === 'cut' && !locked) { removeMany(sel); setSel([]) }
    }
    // Undo chosen from the browser's Edit menu or a phone's shake gesture.
    const before = (e: InputEvent) => {
      if ((e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') || !root.current?.contains(e.target as Node)) return
      if ((e.target as HTMLElement).closest?.('.comments, .format-bar, .embed-form, .menu')) return
      e.preventDefault()
      timeTravel(e.inputType === 'historyRedo')
    }
    document.addEventListener('beforeinput', before)
    window.addEventListener('keydown', key)
    document.addEventListener('copy', copy)
    document.addEventListener('cut', copy)
    return () => { document.removeEventListener('beforeinput', before); window.removeEventListener('keydown', key); document.removeEventListener('copy', copy); document.removeEventListener('cut', copy) }
  }, [])

  const onRootDown = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement
    if (t.closest('.gutter, .menu, .format-bar, .comments')) return
    const row = t.closest('.row-wrap') as HTMLElement | null
    if (e.shiftKey && row) {
      const anchor = sel[0] ?? (document.activeElement as HTMLElement | null)?.dataset?.id
      const to = row.dataset.block
      if (anchor && to && anchor !== to) {
        e.preventDefault()
        const a = blocks.findIndex((x) => x.id === anchor)
        const z = blocks.findIndex((x) => x.id === to)
        ;(document.activeElement as HTMLElement | null)?.blur()
        getSelection()?.removeAllRanges()
        setSel(blocks.slice(Math.min(a, z), Math.max(a, z) + 1).map((x) => x.id))
      }
      return
    }
    if (sel.length) setSel([])
    if (e.button !== 0 || t.closest('.page-head, .title, input, textarea, select, button, a, .tbl-box, .db, .embed-form, audio, video, iframe')) return
    const startRow = row?.dataset.block
    const x0 = e.clientX
    const y0 = e.clientY
    dragged.current = false
    let cross = false
    const moved = (m: MouseEvent) => {
      if (startRow) {
        // A text selection that leaves its block turns into a selection of whole blocks.
        const to = ((document.elementFromPoint(m.clientX, m.clientY) as HTMLElement | null)?.closest('.row-wrap') as HTMLElement | null)?.dataset.block
        if (!cross && (!to || to === startRow)) return
        cross = true
        if (!to) return
        const bs = live.current.blocks
        const a = bs.findIndex((x) => x.id === startRow)
        const z = bs.findIndex((x) => x.id === to)
        ;(document.activeElement as HTMLElement | null)?.blur()
        getSelection()?.removeAllRanges()
        return setSel(bs.slice(Math.min(a, z), Math.max(a, z) + 1).map((x) => x.id))
      }
      // Dragging in the empty margin draws a box and selects the blocks it touches.
      if (!dragged.current && Math.abs(m.clientY - y0) < 6) return
      dragged.current = true
      const top = Math.min(y0, m.clientY)
      const bottom = Math.max(y0, m.clientY)
      setRect({ x: Math.min(x0, m.clientX), y: top, w: Math.abs(m.clientX - x0), h: bottom - top })
      const ids: string[] = []
      root.current?.querySelectorAll<HTMLElement>('.row-wrap').forEach((el) => {
        const r = el.getBoundingClientRect()
        if (r.bottom > top && r.top < bottom && el.dataset.block) ids.push(el.dataset.block)
      })
      getSelection()?.removeAllRanges()
      setSel(ids)
    }
    const up = () => { window.removeEventListener('mousemove', moved); window.removeEventListener('mouseup', up); setRect(null) }
    window.addEventListener('mousemove', moved)
    window.addEventListener('mouseup', up)
  }

  /** Moves a block and its children to just before or after another block. */
  const move = (id: string | string[], targetId: string, after: boolean) => change((bs) => {
    const ids = new Set<string>()
    for (const one of Array.isArray(id) ? id : [id]) {
      const i = bs.findIndex((x) => x.id === one)
      if (i >= 0) for (let j = i; j < subtreeEnd(bs, i); j++) ids.add(bs[j].id)
    }
    if (ids.has(targetId)) return bs
    const moving = bs.filter((x) => ids.has(x.id))
    const rest = bs.filter((x) => !ids.has(x.id))
    let t = rest.findIndex((x) => x.id === targetId)
    if (t < 0) return bs
    if (after) t = subtreeEnd(rest, t)
    const now = Date.now()
    return [...rest.slice(0, t), ...moving.map((x) => ({ ...x, updatedAt: now })), ...rest.slice(t)]
  })
  const nudge = (b: Block, dir: -1 | 1) => {
    const visible = blocks.filter((_, i) => !hidden.has(i))
    const i = visible.findIndex((x) => x.id === b.id)
    const target = dir < 0 ? visible[i - 1] : blocks[subtreeEnd(blocks, blocks.findIndex((x) => x.id === b.id))]
    if (target) move(b.id, target.id, dir > 0)
  }

  function applyType(b: Block, type: BlockType, rest = '', variant?: string) {
    setMenu(null)
    if (type === 'page') {
      const child = createPage(page.id)
      setDom(b.id, '')
      patch(b.id, { type, text: '', ref: child })
      location.hash = `#/p/${child}`
      return
    }
    if (VOID.includes(type)) {
      const next = newBlock()
      setDom(b.id, '')
      const extra: Partial<Block> =
        type === 'table' ? { rows: [['', '', ''], ['', '', ''], ['', '', '']] }
        : type === 'columns' ? { rows: [['', '']] }
        : type === 'database' ? { db: newDatabase((variant ?? 'table') as 'table') }
        : {}
      change((bs) => bs.flatMap((x) => (x.id === b.id ? [{ ...x, type, text: '', src: undefined, ref: undefined, ...extra, updatedAt: Date.now() }, next] : [x])))
      if (type === 'divider') focusNext.current = { id: next.id, offset: 0 }
      return
    }
    setDom(b.id, rest)
    patch(b.id, { type, text: rest })
    focusNext.current = { id: b.id, offset: plain(rest).length }
  }

  function onInput(b: Block, el: HTMLDivElement) {
    const text = (el.textContent ?? '').replace(/ /g, ' ')
    if (b.type === 'text') {
      // Also matches when several characters arrive at once (paste, IME, fast typing).
      const hit = SHORTCUTS.find(([p]) => (p.endsWith(' ') ? text.startsWith(p) && !plain(b.text).startsWith(p) : text === p))
      if (hit) return applyType(b, hit[1], esc(text.slice(hit[0].length)))
    }
    if (b.type !== 'code') inlineMarkdown()
    patch(b.id, { text: sanitize(el.innerHTML) }, `type${b.id}`)
    const s = getSelection()
    const node = s?.anchorNode
    const typed = node && node.nodeType === Node.TEXT_NODE ? (node as Text).data.slice(0, s!.anchorOffset) : ''
    const at = b.type !== 'code' ? /(?:^|\s)@([^\s@]{0,20})$/.exec(typed) : null
    setMenu(
      b.type === 'text' && text.startsWith('/') ? { kind: 'slash', id: b.id, query: text.slice(1).toLowerCase(), index: 0 }
      : at ? { kind: 'mention', id: b.id, query: at[1].toLowerCase(), index: 0 }
      : null,
    )
  }
  /** Saves a block's DOM after a formatting command changed it. */
  const syncFromDom = () => {
    const n = getSelection()?.anchorNode
    const el = (n instanceof Element ? n : n?.parentElement)?.closest('.content') as HTMLDivElement | null
    const id = el?.dataset.id
    if (el && id) patch(id, { text: sanitize(el.innerHTML) })
  }
  /** Replaces the `@…` being typed with a link to a page, or with today's date. */
  const insertMention = (b: Block, html: string) => {
    const s = getSelection()
    const n = s?.anchorNode
    const el = els.current.get(b.id)
    setMenu(null)
    if (!s || !n || n.nodeType !== Node.TEXT_NODE || !el) return
    const i = (n as Text).data.slice(0, s.anchorOffset).lastIndexOf('@')
    if (i < 0) return
    const r = document.createRange()
    r.setStart(n, i)
    r.setEnd(n, s.anchorOffset)
    r.deleteContents()
    const t = document.createElement('template')
    t.innerHTML = html
    const made = t.content.firstChild as ChildNode
    r.insertNode(made)
    const gap = document.createTextNode(' ')
    made.after(gap)
    const after = document.createRange()
    after.setStart(gap, 1)
    after.collapse(true)
    s.removeAllRanges()
    s.addRange(after)
    patch(b.id, { text: sanitize(el.innerHTML) })
  }
  const mentionItems = menu?.kind === 'mention'
    ? [
        ...('오늘 today'.includes(menu.query) ? [{ label: `🗓 오늘 — ${new Date().toLocaleDateString('ko-KR')}`, html: `<span style="color: rgb(138, 134, 125);">@${new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' })}</span>` }] : []),
        ...Object.values(pages).filter((p) => !p.deleted && p.kind !== 'section' && p.id !== page.id && p.title.toLowerCase().includes(menu.query)).slice(0, 8)
          .map((p) => { const ic = p.icon && !isImageIcon(p.icon) ? p.icon : '📄'; return { label: `${ic} ${p.title || '새 페이지'}`, html: `<a href="#/p/${p.id}">${ic} ${esc(p.title || '새 페이지')}</a>` } }),
      ]
    : []
  const format = (cmd: string, value?: string) => {
    document.execCommand('styleWithCSS', false, 'true')
    if (cmd === 'code') {
      const s = getSelection()
      if (s && s.rangeCount && !s.isCollapsed) {
        const r = s.getRangeAt(0)
        const inside = s.anchorNode?.parentElement?.closest('code')
        if (inside) inside.replaceWith(...inside.childNodes)
        else { const c = document.createElement('code'); c.append(r.extractContents()); r.insertNode(c); s.selectAllChildren(c) }
      }
    } else if (cmd === 'link') {
      const s = getSelection()
      if (s && s.rangeCount && !s.isCollapsed) {
        const r = s.getRangeAt(0).getBoundingClientRect()
        setBar({ x: Math.max(8, Math.min(r.left, innerWidth - 340)), y: Math.max(8, r.top - 44) })
        setLink({ range: s.getRangeAt(0).cloneRange(), url: 'https://' })
      }
      return
    } else document.execCommand(cmd, false, value)
    syncFromDom()
  }
  const applyLink = () => {
    if (!link) return
    const n = link.range.commonAncestorContainer
    const host = (n instanceof Element ? n : n.parentElement)?.closest('.content') as HTMLElement | null
    host?.focus()
    const s = getSelection()
    s?.removeAllRanges()
    s?.addRange(link.range)
    const url = link.url.trim()
    if (/^(https?:|mailto:)/i.test(url) && url.length > 8) document.execCommand('createLink', false, url)
    setLink(null)
    syncFromDom()
  }

  // Keeps the highlighted menu item in view while moving with the arrow keys.
  useEffect(() => { root.current?.querySelector('.menu button.on')?.scrollIntoView({ block: 'nearest' }) }, [menu?.kind === 'slash' ? menu.index : -1])
  const slashItems = menu?.kind === 'slash' ? TYPES.filter((t) => (t.label + t.type + t.hint + (t.variant ?? '')).toLowerCase().includes(menu.query)) : []

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>, b: Block, i: number) {
    if (e.nativeEvent.isComposing) return // Korean IME: leave keys alone while a syllable is being composed
    const el = e.currentTarget
    const text = el.textContent ?? ''
    const at = caretOffset(el)
    const collapsed = getSelection()?.isCollapsed ?? true
    const mod = e.metaKey || e.ctrlKey
    const key = e.key.toLowerCase()

    if (e.key === 'Escape' && menu?.kind !== 'slash' && menu?.kind !== 'mention') { el.blur(); getSelection()?.removeAllRanges(); return setSel([b.id]) }
    // ⌘⌥0–8 (Ctrl+Alt on Windows) change the block's type.
    const quick: BlockType[] = ['text', 'h1', 'h2', 'h3', 'todo', 'bullet', 'number', 'toggle', 'code']
    if (mod && e.altKey && /^Digit[0-8]$/.test(e.code)) { e.preventDefault(); return patch(b.id, { type: quick[Number(e.code.slice(5))] }) }
    if (e.shiftKey && !mod && ((e.key === 'ArrowUp' && at === 0) || (e.key === 'ArrowDown' && caretEnd(el) === text.length))) {
      // Shift+arrow past the edge of a block goes on selecting whole blocks.
      e.preventDefault()
      const next = blocks[i + (e.key === 'ArrowUp' ? -1 : 1)]
      el.blur()
      getSelection()?.removeAllRanges()
      return setSel(next ? [b.id, next.id] : [b.id])
    }
    if (menu?.kind === 'mention' && mentionItems.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        return setMenu({ ...menu, index: (menu.index + (e.key === 'ArrowDown' ? 1 : -1) + mentionItems.length) % mentionItems.length })
      }
      if (e.key === 'Enter') { e.preventDefault(); return insertMention(b, mentionItems[menu.index].html) }
      if (e.key === 'Escape') return setMenu(null)
    }
    if (menu?.kind === 'slash' && slashItems.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const d = e.key === 'ArrowDown' ? 1 : -1
        return setMenu({ ...menu, index: (menu.index + d + slashItems.length) % slashItems.length })
      }
      if (e.key === 'Enter') { e.preventDefault(); return applyType(b, slashItems[menu.index].type, '', slashItems[menu.index].variant) }
      if (e.key === 'Escape') return setMenu(null)
    }
    if (mod && key === 'a') {
      // First press selects this block's text; the next one selects every block.
      e.preventDefault()
      const s = getSelection()
      if (!text || (s?.toString().length ?? 0) >= text.length) return selectAll()
      const r = document.createRange()
      r.selectNodeContents(el)
      s?.removeAllRanges()
      s?.addRange(r)
      return
    }
    if (mod && e.shiftKey && key === 'm') { e.preventDefault(); return setCommenting(b.id) }
    if (mod && key === 'e') { e.preventDefault(); return format('code') }
    if (mod && e.shiftKey && key === 's') { e.preventDefault(); return format('strikeThrough') }
    if (mod && key === 'k' && !collapsed) { e.preventDefault(); e.stopPropagation(); return format('link') }
    if (mod && key === 'd') { e.preventDefault(); return duplicate(b) }
    if (mod && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      focusNext.current = { id: b.id, offset: at }
      return nudge(b, e.key === 'ArrowUp' ? -1 : 1)
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (b.type === 'code' && !mod) { document.execCommand('insertLineBreak'); return onInput(b, el) }
      // Enter on an empty list item steps one level out; on the first level it ends the list.
      if ((KEEPS_TYPE.includes(b.type) || b.type === 'toggle') && text === '') return patch(b.id, (b.indent ?? 0) > 0 ? { indent: (b.indent ?? 0) - 1 } : { type: 'text' })
      let tailHtml = ''
      if (b.type !== 'code') {
        const r = getSelection()!.getRangeAt(0)
        r.deleteContents()
        const tail = document.createRange()
        tail.selectNodeContents(el)
        tail.setStart(r.endContainer, r.endOffset)
        const box = document.createElement('div')
        box.append(tail.extractContents())
        tailHtml = sanitize(box.innerHTML)
      }
      const headHtml = sanitize(el.innerHTML)
      const child = b.type === 'toggle'
      const next: Block = { ...newBlock(KEEPS_TYPE.includes(b.type) ? b.type : 'text', tailHtml), indent: (b.indent ?? 0) + (child ? 1 : 0) || undefined }
      change((bs) => bs.flatMap((x) => (x.id === b.id ? [{ ...x, text: headHtml, collapsed: child ? false : x.collapsed, updatedAt: Date.now() }, next] : [x])))
      focusNext.current = { id: next.id, offset: 0 }
    } else if (e.key === 'Backspace' && collapsed && at === 0) {
      if (b.type !== 'text') { e.preventDefault(); return patch(b.id, { type: 'text' }) }
      if ((b.indent ?? 0) > 0) { e.preventDefault(); return patch(b.id, { indent: (b.indent ?? 0) - 1 }) }
      let j = i - 1
      while (j >= 0 && hidden.has(j)) j--
      const prev = blocks[j]
      if (!prev) return
      e.preventDefault()
      if (VOID.includes(prev.type)) { el.blur(); return setSel([prev.id]) } // select it first; the next Backspace deletes it
      const offset = els.current.get(prev.id)?.textContent?.length ?? 0
      const html = prev.text + sanitize(el.innerHTML)
      setDom(prev.id, html)
      change((bs, removed) => {
        removed[b.id] = Date.now()
        return bs.filter((x) => x.id !== b.id).map((x) => (x.id === prev.id ? { ...x, text: html, updatedAt: Date.now() } : x))
      })
      focusNext.current = { id: prev.id, offset }
    } else if (e.key === 'Delete' && collapsed && at === text.length) {
      let j = i + 1
      while (blocks[j] && hidden.has(j)) j++
      const next = blocks[j]
      if (!next) return
      e.preventDefault()
      if (VOID.includes(next.type)) { el.blur(); return setSel([next.id]) }
      const html = sanitize(el.innerHTML) + next.text
      setDom(b.id, html)
      change((bs, removed) => {
        removed[next.id] = Date.now()
        return bs.filter((x) => x.id !== next.id).map((x) => (x.id === b.id ? { ...x, text: html, updatedAt: Date.now() } : x))
      })
      focusNext.current = { id: b.id, offset: at }
    } else if (e.key === 'Tab') {
      e.preventDefault()
      if (b.type === 'code') { document.execCommand('insertText', false, '  '); return }
      // A block can sit at most one level deeper than the block above it.
      const most = i > 0 ? Math.min(6, (blocks[i - 1].indent ?? 0) + 1) : 0
      const next = e.shiftKey ? Math.max(0, (b.indent ?? 0) - 1) : Math.min(most, (b.indent ?? 0) + 1)
      if (next !== (b.indent ?? 0)) patch(b.id, { indent: next })
    } else if ((e.key === 'ArrowUp' && at === 0) || (e.key === 'ArrowDown' && at === text.length)) {
      const dir = e.key === 'ArrowUp' ? -1 : 1
      let j = i + dir
      while (blocks[j] && (VOID.includes(blocks[j].type) || hidden.has(j))) j += dir
      const target = blocks[j] && els.current.get(blocks[j].id)
      if (target) { e.preventDefault(); placeCaret(target, dir < 0 ? target.textContent?.length ?? 0 : 0) }
    }
  }

  function onPaste(e: React.ClipboardEvent<HTMLDivElement>, b: Block) {
    e.preventDefault()
    const raw = e.clipboardData.getData(CLIP)
    if (raw) {
      try {
        const items = (JSON.parse(raw) as Block[]).filter((x) => x.type !== 'page').map(clone)
        if (items.length) return change((bs) => bs.flatMap((x) => (x.id === b.id ? [x, ...items] : [x])))
      } catch { /* not ours; paste as text */ }
    }
    const files = [...e.clipboardData.files]
    if (files.length) return void addFiles(files, b.id)
    const pasted = e.clipboardData.getData('text/plain').replace(/\r/g, '')
    // An address pasted over selected text makes that text a link.
    if (/^https?:\/\/\S+$/.test(pasted.trim()) && !getSelection()?.isCollapsed) {
      document.execCommand('createLink', false, pasted.trim())
      return patch(b.id, { text: sanitize(e.currentTarget.innerHTML) })
    }
    const lines = pasted.split('\n')
    document.execCommand('insertText', false, lines[0])
    if (lines.length > 1) {
      const el = e.currentTarget
      const more = lines.slice(1).filter((l) => l.trim() !== '').map((l) => ({ ...lineBlock(l), indent: b.indent }))
      if (!more.length) return
      change((bs) => bs.flatMap((x) => (x.id === b.id ? [{ ...x, text: sanitize(el.innerHTML), updatedAt: Date.now() }, ...more] : [x])))
      focusNext.current = { id: more[more.length - 1].id, offset: plain(more[more.length - 1].text).length }
    }
  }

  const onDragOver = (e: DragEvent<HTMLDivElement>, b: Block) => {
    if (!drag) return
    e.preventDefault()
    const r = e.currentTarget.getBoundingClientRect()
    const after = e.clientY > r.top + r.height / 2
    if (drag.over !== b.id || drag.after !== after) setDrag({ ...drag, over: b.id, after })
  }

  const locked = !!page.locked
  return (
    <div className={`editor${page.wide ? ' wide' : ''}`} ref={root} onMouseDown={onRootDown} spellCheck={prefs.spell}
      style={page.font ? ({ '--page-font': pageFontStack(page.font) } as React.CSSProperties) : undefined}
      onClick={(e) => {
        // Links inside editable text don't open by themselves.
        const a = (e.target as HTMLElement).closest('.content a, .cell a') as HTMLAnchorElement | null
        const href = a?.getAttribute('href')
        if (!href) return
        e.preventDefault()
        href.startsWith('#') ? (location.hash = href) : window.open(href, '_blank', 'noopener')
      }}
      onDragOver={(e) => { if (!drag && e.dataTransfer.types.includes('Files')) e.preventDefault() }}
      onDrop={(e) => {
        const files = [...e.dataTransfer.files]
        if (drag || !files.length || locked) return
        e.preventDefault()
        addFiles(files, ((e.target as HTMLElement).closest('.row-wrap') as HTMLElement | null)?.dataset.block)
      }}
    >
      {page.cover && <div className={`cover ${page.cover}`} />}
      <div className="doc">
      <div className="page-head">
        {page.icon && <button className="page-icon" data-anchor="icon" disabled={locked} aria-label="아이콘 바꾸기" onClick={() => setPicker(picker === 'icon' ? null : 'icon')}><PageIcon icon={page.icon} /></button>}
        {!locked && (
          <div className="head-actions">
            {!page.icon && <button data-anchor="icon" onClick={() => setPicker('icon')}>☺ 아이콘 추가</button>}
            <button data-anchor="cover" onClick={() => setPicker(picker === 'cover' ? null : 'cover')}>▣ {page.cover ? '커버 변경' : '커버 추가'}</button>
            {!page.comments?.length && <button onClick={() => setPageTalk(!pageTalk)}>💬 댓글 추가</button>}
          </div>
        )}
        {picker === 'icon' && (
          <IconPicker value={page.icon} onPick={(icon) => { updatePage(page.id, (p) => ({ ...p, icon })); setPicker(null) }} />
        )}
        {picker === 'cover' && (
          <div className="menu picker">
            {COVERS.map((c) => <button key={c} className={`swatch ${c}`} aria-label={`커버 ${c}`} onClick={() => { updatePage(page.id, (p) => ({ ...p, cover: c })); setPicker(null) }} />)}
            <button className="wide-btn" onClick={() => { updatePage(page.id, (p) => ({ ...p, cover: undefined })); setPicker(null) }}>커버 제거</button>
          </div>
        )}
      </div>
      <textarea
        className="title"
        rows={1}
        ref={titleEl}
        value={page.title}
        readOnly={locked}
        placeholder="새 페이지"
        onChange={(e) => updatePage(page.id, (p) => ({ ...p, title: e.target.value.replace(/\n/g, ' ') }), 'title')}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            const first = blocks.find((x) => !VOID.includes(x.type))
            if (first) els.current.get(first.id)?.focus()
          }
        }}
      />
      {(pageTalk || !!page.comments?.length) && (
        <Comments inline list={page.comments ?? []} author={author} onChange={(fn) => updatePage(page.id, (p) => { const list = fn(p.comments ?? []); return { ...p, comments: list.length ? list : undefined } })} onClose={() => setPageTalk(false)} />
      )}
      {locked ? <ReadOnlyBlocks blocks={blocks} /> : blocks.map((b, i) => {
        if (hidden.has(i)) return null
        const targets = sel.includes(b.id) ? sel : [b.id]
        // Menus open upwards when the block is near the bottom of the window.
        const up = menu && 'id' in menu && menu.id === b.id && (root.current?.querySelector(`[data-block="${b.id}"]`)?.getBoundingClientRect().bottom ?? 0) > innerHeight - 330 ? ' up' : ''
        const dropClass = drag?.over === b.id && drag.id !== b.id ? (drag.after ? ' drop-after' : ' drop-before') : ''
        return (
          <div
            key={b.id}
            data-block={b.id}
            className={`row-wrap${dropClass}${drag && (drag.id === b.id || (sel.includes(drag.id) && sel.includes(b.id))) ? ' dragging' : ''}${sel.includes(b.id) ? ' selected' : ''}${b.comments?.length ? ' has-comments' : ''}`}
            style={{ marginLeft: (b.indent ?? 0) * 24 }}
            onDragOver={(e) => onDragOver(e, b)}
            onDrop={(e) => { e.preventDefault(); if (drag?.over && drag.id !== drag.over) move(sel.includes(drag.id) ? sel : drag.id, drag.over, !!drag.after); setDrag(null) }}
          >
            <div className="gutter">
              <button className="plus" title="아래에 블록 추가" tabIndex={-1} onClick={() => insertAfter(b, { ...newBlock(), indent: b.indent })}>＋</button>
              <button
                className="grip"
                title="끌어서 옮기기, 눌러서 메뉴 열기"
                tabIndex={-1}
                draggable
                onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', b.id); const rowEl = e.currentTarget.closest('.row-wrap'); if (rowEl) e.dataTransfer.setDragImage(rowEl, 60, 12); setDrag({ id: b.id }); setMenu(null) }}
                onDragEnd={() => setDrag(null)}
                onClick={() => { if (!sel.includes(b.id)) setSel([b.id]); setMenu(menu?.kind === 'block' && menu.id === b.id ? null : { kind: 'block', id: b.id }) }}
              ><svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">{[3, 8, 13].map((y) => [2.5, 7.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" fill="currentColor" />))}</svg></button>
            </div>
            <BlockBody
              b={b}
              number={numbers[i]}
              pages={pages}
              blocks={blocks}
              patch={(part, tag) => patch(b.id, part, tag)}
              editable={
                <EditableText
                  block={b}
                  register={(el) => (el ? els.current.set(b.id, el) : els.current.delete(b.id))}
                  onInput={(el) => onInput(b, el)}
                  onKeyDown={(e) => onKeyDown(e, b, i)}
                  onPaste={(e) => onPaste(e, b)}
                  onBlur={() => setTimeout(() => setMenu((m) => ((m?.kind === 'slash' || m?.kind === 'mention') && m.id === b.id ? null : m)), 150)}
                />
              }
            />
            {menu?.kind === 'slash' && menu.id === b.id && slashItems.length > 0 && (
              <div className={`menu type-menu${up}`}>
                <div className="menu-label">기본 블록</div>
                {slashItems.map((t, k) => (
                  <button key={t.label} className={k === menu.index ? 'on' : ''} onMouseEnter={() => { if (k !== menu.index) setMenu({ ...menu, index: k }) }} onMouseDown={(e) => { e.preventDefault(); applyType(b, t.type, '', t.variant) }}>
                    <span><i className="ico">{t.icon}</i>{t.label}</span>
                    <small>{t.hint}</small>
                  </button>
                ))}
              </div>
            )}
            {menu?.kind === 'mention' && menu.id === b.id && mentionItems.length > 0 && (
              <div className={`menu type-menu${up}`}>
                <div className="menu-label">멘션</div>
                {mentionItems.map((t, k) => (
                  <button key={t.html} className={k === menu.index ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); insertMention(b, t.html) }}><span>{t.label}</span></button>
                ))}
              </div>
            )}
            {b.comments?.length ? <button className="cbadge" title="댓글 보기" onClick={() => setCommenting(b.id)}>💬 {b.comments.length}</button> : null}
            {commenting === b.id && (
              <>
                <Comments list={b.comments ?? []} author={author} onChange={(fn) => change((bs) => bs.map((x) => { if (x.id !== b.id) return x; const list = fn(x.comments ?? []); return { ...x, comments: list.length ? list : undefined, updatedAt: Date.now() } }))} onClose={() => setCommenting(null)} />
              </>
            )}
            {menu?.kind === 'block' && menu.id === b.id && (
              <div className={`menu block-menu${up}`}>
                {!menu.sub && (
                  <>
                    {!VOID.includes(b.type) && <button onClick={() => setMenu({ ...menu, sub: 'turn' })}><span>⇄ 전환</span><small>›</small></button>}
                    {!VOID.includes(b.type) && <button onClick={() => setMenu({ ...menu, sub: 'color' })}><span>🎨 색</span><small>›</small></button>}
                    <button onClick={() => { setCommenting(b.id); setMenu(null); setSel([]) }}><span>💬 댓글</span><small>⌘⇧M</small></button>
                    <button onClick={() => { navigator.clipboard.writeText(`${appBase()}#/p/${page.id}?b=${b.id}`); toast('블록 링크를 복사했어요'); setMenu(null) }}><span>🔗 블록 링크 복사</span></button>
                    <button onClick={() => { targets.length > 1 ? duplicateMany(targets) : duplicate(b); setMenu(null) }}><span>⧉ 복제</span><small>⌘D</small></button>
                    <button onClick={() => { nudge(b, -1); setMenu(null) }}><span>↑ 위로 옮기기</span><small>⌘⇧↑</small></button>
                    <button onClick={() => { nudge(b, 1); setMenu(null) }}><span>↓ 아래로 옮기기</span><small>⌘⇧↓</small></button>
                    <button className="danger" onClick={() => { targets.length > 1 ? removeMany(targets) : remove(b); setMenu(null); setSel([]) }}><span>🗑 삭제{targets.length > 1 ? ` (${targets.length}개)` : ''}</span><small>Del</small></button>
                  </>
                )}
                {menu.sub === 'turn' && TURN_INTO.map((t) => {
                  const info = TYPES.find((x) => x.type === t)!
                  return <button key={t} className={b.type === t ? 'on' : ''} onClick={() => { patchMany(targets, { type: t }); setMenu(null) }}><span><i className="ico">{info.icon}</i>{info.label}</span></button>
                })}
                {menu.sub === 'color' && (
                  <>
                    <div className="menu-label">글자 색</div>
                    <div className="swatches">{COLORS.map((c) => <button key={c} title={COLOR_LABEL[c]} className={`dot fg-${c}`} onClick={() => { patchMany(targets, { color: c }); setMenu(null) }}>A</button>)}</div>
                    <div className="menu-label">배경 색</div>
                    <div className="swatches">{COLORS.map((c) => <button key={c} title={COLOR_LABEL[c]} className={`dot bg-${c}`} onClick={() => { patchMany(targets, { bg: c }); setMenu(null) }}>&nbsp;</button>)}</div>
                  </>
                )}
              </div>
            )}
          </div>
        )
      })}
      {!locked && (
        <div
          className="tail"
          onClick={() => {
            if (dragged.current) { dragged.current = false; return }
            const last = blocks[blocks.length - 1]
            if (last && last.type === 'text' && plain(last.text) === '') return els.current.get(last.id)?.focus()
            const b = newBlock()
            change((bs) => [...bs, b])
            focusNext.current = { id: b.id, offset: 0 }
          }}
        />
      )}
      </div>
      {touchBar && !locked && (() => {
        const tb = blocks.find((x) => x.id === touchBar.id)
        if (!tb) return null
        const keep = (fn: () => void) => ({ onMouseDown: (e: React.MouseEvent) => e.preventDefault(), onClick: fn })
        const stay = () => { focusNext.current = { id: tb.id, offset: caretOffset(els.current.get(tb.id)!) } }
        return (
          // Above the keyboard the bar needs no room for the home indicator: that space is only kept when it sits on the screen edge.
          <div className={`touch-bar${touchBar.keys ? ' over-keys' : ''}`} style={{ bottom: touchBar.bottom }}>
            <button aria-label="아래에 블록 추가" {...keep(() => insertAfter(tb, { ...newBlock(), indent: tb.indent }))}>＋</button>
            <button aria-label="블록 종류 바꾸기" {...keep(() => setMenu({ kind: 'block', id: tb.id, sub: 'turn' }))}>⇄</button>
            <button aria-label="내어쓰기" {...keep(() => patch(tb.id, { indent: Math.max(0, (tb.indent ?? 0) - 1) }))}>⇤</button>
            <button aria-label="들여쓰기" {...keep(() => { const k = blocks.findIndex((x) => x.id === tb.id); patch(tb.id, { indent: Math.min(k > 0 ? (blocks[k - 1].indent ?? 0) + 1 : 0, 6, (tb.indent ?? 0) + 1) }) })}>⇥</button>
            <button aria-label="굵게" {...keep(() => format('bold'))}><b>B</b></button>
            <button aria-label="기울임" {...keep(() => format('italic'))}><i>I</i></button>
            <button aria-label="위로 옮기기" {...keep(() => { stay(); nudge(tb, -1) })}>↑</button>
            <button aria-label="아래로 옮기기" {...keep(() => { stay(); nudge(tb, 1) })}>↓</button>
            <button aria-label="실행 취소" {...keep(() => timeTravel(false))}>↶</button>
            <button aria-label="다시 실행" {...keep(() => timeTravel(true))}>↷</button>
            <button aria-label="블록 메뉴" {...keep(() => setMenu({ kind: 'block', id: tb.id }))}>⋯</button>
            <button aria-label="키보드 닫기" {...keep(() => (document.activeElement as HTMLElement | null)?.blur())}>⌄</button>
          </div>
        )
      })()}
      {rect && <div className="sel-rect" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }} />}
      {bar && !locked && (
        <div className="format-bar" style={{ left: bar.x, top: bar.y }} onMouseDown={(e) => { if (!/^(INPUT|SELECT|OPTION)$/.test((e.target as HTMLElement).tagName)) e.preventDefault() }}>
          {link && (
            <>
              <input autoFocus value={link.url} placeholder="https://…" onFocus={(e) => e.currentTarget.select()} onBlur={() => setTimeout(() => setLink((l) => (l === link ? null : l)), 200)} onChange={(e) => setLink({ ...link, url: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyLink() } if (e.key === 'Escape') setLink(null) }} />
              <button onClick={applyLink}>적용</button>
            </>
          )}
          {!link && <>
          <select title="블록 종류 바꾸기" value="" onChange={(e) => { if (barBlock.current) patch(barBlock.current, { type: e.target.value as BlockType }) }}>
            <option value="" disabled>전환</option>
            {TURN_INTO.map((t) => <option key={t} value={t}>{TYPES.find((x) => x.type === t)!.label}</option>)}
          </select>
          <button title="굵게 ⌘B" aria-label="굵게" onClick={() => format('bold')}><b>B</b></button>
          <button title="기울임 ⌘I" aria-label="기울임" onClick={() => format('italic')}><i>I</i></button>
          <button title="밑줄 ⌘U" aria-label="밑줄" onClick={() => format('underline')}><u>U</u></button>
          <button title="취소선 ⌘⇧S" aria-label="취소선" onClick={() => format('strikeThrough')}><s>S</s></button>
          <button title="코드 ⌘E" aria-label="코드" onClick={() => format('code')}>{'</>'}</button>
          <button title="링크 ⌘K" aria-label="링크" onClick={() => format('link')}>🔗</button>
          <button title="글자 색: 빨강" aria-label="글자 색: 빨강" className="fg-red" onClick={() => format('foreColor', '#d44c47')}>A</button>
          <button title="글자 색: 파랑" aria-label="글자 색: 파랑" className="fg-blue" onClick={() => format('foreColor', '#337ea9')}>A</button>
          <button title="형광펜" aria-label="형광펜" onClick={() => format('hiliteColor', 'rgba(255, 212, 0, 0.35)')}>🖍</button>
          <button title="서식 지우기" aria-label="서식 지우기" onClick={() => format('removeFormat')}>T×</button>
          <button title="댓글 ⌘⇧M" aria-label="댓글" onClick={() => {
            const n = getSelection()?.anchorNode
            const id = ((n instanceof Element ? n : n?.parentElement)?.closest('.content') as HTMLElement | null)?.dataset.id
            if (id) setCommenting(id)
          }}>💬</button>
          </>}
        </div>
      )}
    </div>
  )
}

function BlockBody(props: { b: Block; number: number; pages: Record<string, Page>; blocks: Block[]; patch: (part: Partial<Block>, tag?: string) => void; editable: React.ReactNode }) {
  const { b, patch } = props
  if (b.type === 'divider') return <hr className="divider" />
  if (b.type === 'page') {
    const child = b.ref ? props.pages[b.ref] : undefined
    return <a className="block page" href={`#/p/${b.ref}`}><PageIcon icon={child?.icon} /> {child?.title || '새 페이지'}{child?.deleted ? ' (휴지통)' : ''}</a>
  }
  if (b.type === 'link') return <PageLink b={b} patch={patch} pages={props.pages} />
  if (b.type === 'toc') return <Toc blocks={props.blocks} />
  if (b.type === 'table') return <Table b={b} patch={patch} />
  if (b.type === 'columns') return <Columns b={b} patch={patch} />
  if (b.type === 'equation') return <Equation b={b} patch={patch} />
  if (b.type === 'database') return <DatabaseView b={b} patch={patch} />
  if (MEDIA.includes(b.type)) return <Media b={b} patch={patch} />
  return (
    <div className={blockClass(b)}>
      <Prefix b={b} number={props.number} onCheck={(v) => patch({ checked: v })} onToggle={() => patch({ collapsed: !b.collapsed })} />
      {props.editable}
    </div>
  )
}

function EditableText(props: {
  block: Block
  register: (el: HTMLDivElement | null) => void
  onInput: (el: HTMLDivElement) => void
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void
  onPaste: (e: React.ClipboardEvent<HTMLDivElement>) => void
  onBlur: () => void
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const { block } = props
  // Runs before the editor's own layout effect places the caret in a new block.
  useLayoutEffect(() => { if (ref.current) ref.current.innerHTML = block.text }, [])
  // The DOM owns the text while this block has focus; outside changes (sync) are applied otherwise.
  // A layout effect, so that after undo the text is back before the editor returns the caret.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const remote = typingState.remote.delete(block.id)
    if (sanitize(el.innerHTML) === block.text) return
    if (document.activeElement !== el) { el.innerHTML = block.text; return }
    if (!remote) return
    // Another device changed this block while it is being typed in: show it, and keep the caret where it belongs.
    const before = el.textContent ?? ''
    const caret = caretOffset(el)
    el.innerHTML = block.text
    placeCaret(el, shiftCaret(before, el.textContent ?? '', caret))
  }, [block.text])
  return (
    <div
      ref={(el) => { ref.current = el; props.register(el) }}
      data-id={block.id}
      className={`content${block.checked ? ' done' : ''}`}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      data-placeholder={PLACEHOLDER[block.type] ?? ''}
      onInput={(e) => props.onInput(e.currentTarget)}
      onCompositionStart={() => { typingState.composing = block.id }}
      onCompositionEnd={() => setTimeout(() => { typingState.composing = ''; typingState.onComposed?.() }, 0)}
      onKeyDown={props.onKeyDown}
      onPaste={props.onPaste}
      onBlur={props.onBlur}
    />
  )
}
