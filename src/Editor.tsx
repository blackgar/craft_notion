import { DragEvent, KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Block, BlockType, Page, createPage, esc, newBlock, uid, updatePage, useStore } from './store'

export const TYPES: { type: BlockType; label: string; hint: string; icon: string }[] = [
  { type: 'text', label: '텍스트', hint: '', icon: 'T' },
  { type: 'h1', label: '제목 1', hint: '#', icon: 'H1' },
  { type: 'h2', label: '제목 2', hint: '##', icon: 'H2' },
  { type: 'h3', label: '제목 3', hint: '###', icon: 'H3' },
  { type: 'bullet', label: '글머리 기호 목록', hint: '-', icon: '•' },
  { type: 'number', label: '번호 매기기 목록', hint: '1.', icon: '1.' },
  { type: 'todo', label: '할 일 목록', hint: '[]', icon: '☑' },
  { type: 'toggle', label: '토글 목록', hint: '>', icon: '▸' },
  { type: 'page', label: '페이지', hint: '', icon: '📄' },
  { type: 'callout', label: '콜아웃', hint: '', icon: '💡' },
  { type: 'quote', label: '인용', hint: '"', icon: '❝' },
  { type: 'divider', label: '구분선', hint: '---', icon: '—' },
  { type: 'image', label: '이미지', hint: '', icon: '🖼' },
  { type: 'code', label: '코드', hint: '```', icon: '</>' },
  { type: 'bookmark', label: '웹 북마크', hint: '', icon: '🔗' },
]
const TURN_INTO: BlockType[] = ['text', 'h1', 'h2', 'h3', 'bullet', 'number', 'todo', 'toggle', 'callout', 'quote', 'code']
const SHORTCUTS: [string, BlockType][] = [
  ['# ', 'h1'], ['## ', 'h2'], ['### ', 'h3'], ['- ', 'bullet'], ['* ', 'bullet'], ['1. ', 'number'],
  ['[] ', 'todo'], ['> ', 'toggle'], ['" ', 'quote'], ['```', 'code'], ['---', 'divider'],
]
const KEEPS_TYPE: BlockType[] = ['todo', 'bullet', 'number']
/** Blocks with no editable text. */
const VOID: BlockType[] = ['divider', 'page', 'image', 'bookmark']
const PLACEHOLDER: Partial<Record<BlockType, string>> = {
  text: "'/'를 눌러 블록을 삽입하세요", h1: '제목 1', h2: '제목 2', h3: '제목 3', todo: '할 일', toggle: '토글', quote: '인용', callout: '내용을 입력하세요', code: '코드',
}
export const COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red']
const COLOR_LABEL: Record<string, string> = { default: '기본', gray: '회색', brown: '갈색', orange: '주황', yellow: '노랑', green: '초록', blue: '파랑', purple: '보라', pink: '분홍', red: '빨강' }
const EMOJI = '📄 📝 📌 📚 📅 ✅ 💡 🔥 ⭐ ❤️ 🚀 🎯 🏠 💼 🧠 🎨 🎵 🍀 ☕ 🛒 ✈️ 🏃 💰 🔧 🔒 📷 🎁 🌙 ☀️ 🌈 🐱 🐶'.split(' ')
export const COVERS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8']

const INLINE = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'CODE', 'A', 'SPAN', 'BR'])
/** Keeps only the inline formatting the editor produces; everything else becomes plain text. */
export function sanitize(html: string): string {
  const t = document.createElement('template')
  t.innerHTML = html
  const walk = (parent: ParentNode) => {
    for (const n of [...parent.childNodes]) {
      if (n.nodeType === Node.TEXT_NODE) continue
      if (n.nodeType !== Node.ELEMENT_NODE) { n.remove(); continue }
      const el = n as HTMLElement
      walk(el)
      if (el.tagName === 'FONT' && el.getAttribute('color')) {
        const span = document.createElement('span')
        span.style.color = el.getAttribute('color')!
        span.append(...el.childNodes)
        el.replaceWith(span)
        continue
      }
      if (!INLINE.has(el.tagName)) { el.replaceWith(...el.childNodes); continue }
      const href = el.getAttribute('href')
      const color = el.style.color
      const bg = el.style.backgroundColor
      for (const a of [...el.attributes]) el.removeAttribute(a.name)
      if (el.tagName === 'A') {
        if (href && /^(https?:|mailto:)/i.test(href)) { el.setAttribute('href', href); el.setAttribute('target', '_blank'); el.setAttribute('rel', 'noopener noreferrer') }
        else el.replaceWith(...el.childNodes)
      } else if (el.tagName === 'SPAN') {
        if (color) el.style.color = color
        if (bg) el.style.backgroundColor = bg
        if (!color && !bg) el.replaceWith(...el.childNodes)
      }
    }
  }
  walk(t.content)
  if (!t.content.textContent) return '' // only empty wrappers or the <br> a browser leaves in an empty line
  return t.innerHTML.replace(/<br>$/, '')
}
const plain = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent ?? '' }

function caretOffset(el: HTMLElement) {
  const s = getSelection()
  if (!s || !s.rangeCount) return 0
  const r = s.getRangeAt(0)
  const pre = r.cloneRange()
  pre.selectNodeContents(el)
  pre.setEnd(r.startContainer, r.startOffset)
  return pre.toString().length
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
    const prev = blocks[i - 1]
    out.push(b.type === 'number' ? (prev?.type === 'number' && (prev.indent ?? 0) === (b.indent ?? 0) ? out[i - 1] + 1 : 1) : 0)
  })
  return out
}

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
  if (b.type === 'todo') return <input type="checkbox" checked={!!b.checked} disabled={!onCheck} onChange={(e) => onCheck?.(e.target.checked)} />
  if (b.type === 'bullet') return <span className="marker">•</span>
  if (b.type === 'number') return <span className="marker">{number}.</span>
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
        if (b.type === 'image') return b.src ? <img key={b.id} className="image" src={b.src} alt="" /> : null
        if (b.type === 'bookmark') return b.src ? <a key={b.id} className="bookmark" href={b.src} target="_blank" rel="noopener noreferrer">🔗 {b.src}</a> : null
        if (b.type === 'page') return <div key={b.id} className="block page">📄 하위 페이지</div>
        return (
          <div key={b.id} className={blockClass(b)} style={{ marginLeft: (b.indent ?? 0) * 24 }}>
            <Prefix b={b} number={numbers[i]} onToggle={() => setFlipped({ ...flipped, [b.id]: !flipped[b.id] })} />
            <div className={`content${b.checked ? ' done' : ''}`} dangerouslySetInnerHTML={{ __html: sanitize(b.text) }} />
          </div>
        )
      })}
    </>
  )
}

type Menu =
  | { kind: 'slash'; id: string; query: string; index: number }
  | { kind: 'block'; id: string; sub?: 'turn' | 'color' }
  | null

export function Editor({ page }: { page: Page }) {
  const els = useRef(new Map<string, HTMLDivElement>())
  const root = useRef<HTMLDivElement | null>(null)
  const titleEl = useRef<HTMLInputElement | null>(null)
  const focusNext = useRef<{ id: string; offset: number } | null>(null)
  const [menu, setMenu] = useState<Menu>(null)
  const [drag, setDrag] = useState<{ id: string; over?: string; after?: boolean } | null>(null)
  const [bar, setBar] = useState<{ x: number; y: number } | null>(null)
  const [picker, setPicker] = useState<'icon' | 'cover' | null>(null)
  const pages = useStore((s) => s.pages)
  const blocks = page.blocks
  const numbers = numbering(blocks)
  const hidden = hiddenSet(blocks)

  // A new page opens with the caret in its title (after the previous page's block lets go of focus).
  useEffect(() => { if (!page.title) setTimeout(() => titleEl.current?.focus(), 0) }, [])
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
      const s = getSelection()
      const inText = s?.anchorNode && root.current?.contains(s.anchorNode) && (s.anchorNode instanceof Element ? s.anchorNode : s.anchorNode.parentElement)?.closest('.content')
      if (!s || s.isCollapsed || !s.rangeCount || !inText) return setBar(null)
      const r = s.getRangeAt(0).getBoundingClientRect()
      setBar({ x: Math.max(8, Math.min(r.left, innerWidth - 340)), y: Math.max(8, r.top - 44) })
    }
    document.addEventListener('selectionchange', f)
    return () => document.removeEventListener('selectionchange', f)
  }, [])

  const change = (fn: (blocks: Block[], removed: Record<string, number>) => Block[]) =>
    updatePage(page.id, (p) => {
      const removed = { ...p.removed }
      return { ...p, blocks: fn(p.blocks, removed), removed }
    })
  const patch = (id: string, part: Partial<Block>) =>
    change((bs) => bs.map((b) => (b.id === id ? { ...b, ...part, updatedAt: Date.now() } : b)))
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
  /** Moves a block and its children to just before or after another block. */
  const move = (id: string, targetId: string, after: boolean) => change((bs) => {
    const i = bs.findIndex((x) => x.id === id)
    const end = subtreeEnd(bs, i)
    const moving = bs.slice(i, end)
    if (moving.some((x) => x.id === targetId)) return bs
    const rest = [...bs.slice(0, i), ...bs.slice(end)]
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

  function applyType(b: Block, type: BlockType, rest = '') {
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
      change((bs) => bs.flatMap((x) => (x.id === b.id ? [{ ...x, type, text: '', src: undefined, updatedAt: Date.now() }, next] : [x])))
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
    patch(b.id, { text: sanitize(el.innerHTML) })
    setMenu(b.type === 'text' && text.startsWith('/') ? { kind: 'slash', id: b.id, query: text.slice(1).toLowerCase(), index: 0 } : null)
  }
  /** Saves a block's DOM after a formatting command changed it. */
  const syncFromDom = () => {
    const n = getSelection()?.anchorNode
    const el = (n instanceof Element ? n : n?.parentElement)?.closest('.content') as HTMLDivElement | null
    const id = el?.dataset.id
    if (el && id) patch(id, { text: sanitize(el.innerHTML) })
  }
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
      const url = prompt('링크 주소를 입력하세요', 'https://')
      if (url) document.execCommand('createLink', false, url)
    } else document.execCommand(cmd, false, value)
    syncFromDom()
  }

  const slashItems = menu?.kind === 'slash' ? TYPES.filter((t) => (t.label + t.type + t.hint).toLowerCase().includes(menu.query)) : []

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>, b: Block, i: number) {
    if (e.nativeEvent.isComposing) return // Korean IME: leave keys alone while a syllable is being composed
    const el = e.currentTarget
    const text = el.textContent ?? ''
    const at = caretOffset(el)
    const collapsed = getSelection()?.isCollapsed ?? true
    const mod = e.metaKey || e.ctrlKey
    const key = e.key.toLowerCase()

    if (menu?.kind === 'slash' && slashItems.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const d = e.key === 'ArrowDown' ? 1 : -1
        return setMenu({ ...menu, index: (menu.index + d + slashItems.length) % slashItems.length })
      }
      if (e.key === 'Enter') { e.preventDefault(); return applyType(b, slashItems[menu.index].type) }
      if (e.key === 'Escape') return setMenu(null)
    }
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
      if ((KEEPS_TYPE.includes(b.type) || b.type === 'toggle') && text === '') return patch(b.id, { type: 'text', indent: 0 })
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
      if (VOID.includes(prev.type)) return remove(prev)
      const offset = els.current.get(prev.id)?.textContent?.length ?? 0
      const html = prev.text + sanitize(el.innerHTML)
      setDom(prev.id, html)
      change((bs, removed) => {
        removed[b.id] = Date.now()
        return bs.filter((x) => x.id !== b.id).map((x) => (x.id === prev.id ? { ...x, text: html, updatedAt: Date.now() } : x))
      })
      focusNext.current = { id: prev.id, offset }
    } else if (e.key === 'Tab') {
      e.preventDefault()
      if (b.type === 'code') { document.execCommand('insertText', false, '  '); return }
      patch(b.id, { indent: Math.max(0, Math.min(6, (b.indent ?? 0) + (e.shiftKey ? -1 : 1))) })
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
    const lines = e.clipboardData.getData('text/plain').replace(/\r/g, '').split('\n')
    document.execCommand('insertText', false, lines[0])
    if (lines.length > 1) {
      const el = e.currentTarget
      const more = lines.slice(1).map((l) => ({ ...newBlock('text', esc(l)), indent: b.indent }))
      change((bs) => bs.flatMap((x) => (x.id === b.id ? [{ ...x, text: sanitize(el.innerHTML), updatedAt: Date.now() }, ...more] : [x])))
      focusNext.current = { id: more[more.length - 1].id, offset: lines[lines.length - 1].length }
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
    <div className={`editor${page.wide ? ' wide' : ''}`} ref={root}>
      {page.cover && <div className={`cover ${page.cover}`} />}
      <div className="doc">
      <div className="page-head">
        {page.icon && <button className="page-icon" disabled={locked} onClick={() => setPicker(picker === 'icon' ? null : 'icon')}>{page.icon}</button>}
        {!locked && (
          <div className="head-actions">
            {!page.icon && <button onClick={() => setPicker('icon')}>☺ 아이콘 추가</button>}
            <button onClick={() => setPicker(picker === 'cover' ? null : 'cover')}>▣ {page.cover ? '커버 변경' : '커버 추가'}</button>
          </div>
        )}
        {picker === 'icon' && (
          <div className="menu picker">
            {EMOJI.map((em) => <button key={em} onClick={() => { updatePage(page.id, (p) => ({ ...p, icon: em })); setPicker(null) }}>{em}</button>)}
            <button className="wide-btn" onClick={() => { updatePage(page.id, (p) => ({ ...p, icon: '' })); setPicker(null) }}>아이콘 제거</button>
          </div>
        )}
        {picker === 'cover' && (
          <div className="menu picker">
            {COVERS.map((c) => <button key={c} className={`swatch ${c}`} aria-label={`커버 ${c}`} onClick={() => { updatePage(page.id, (p) => ({ ...p, cover: c })); setPicker(null) }} />)}
            <button className="wide-btn" onClick={() => { updatePage(page.id, (p) => ({ ...p, cover: undefined })); setPicker(null) }}>커버 제거</button>
          </div>
        )}
      </div>
      <input
        className="title"
        ref={titleEl}
        value={page.title}
        readOnly={locked}
        placeholder="새 페이지"
        onChange={(e) => updatePage(page.id, (p) => ({ ...p, title: e.target.value }))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            const first = blocks.find((x) => !VOID.includes(x.type))
            if (first) els.current.get(first.id)?.focus()
          }
        }}
      />
      {locked ? <ReadOnlyBlocks blocks={blocks} /> : blocks.map((b, i) => {
        if (hidden.has(i)) return null
        const dropClass = drag?.over === b.id && drag.id !== b.id ? (drag.after ? ' drop-after' : ' drop-before') : ''
        return (
          <div
            key={b.id}
            className={`row-wrap${dropClass}${drag?.id === b.id ? ' dragging' : ''}`}
            style={{ marginLeft: (b.indent ?? 0) * 24 }}
            onDragOver={(e) => onDragOver(e, b)}
            onDrop={(e) => { e.preventDefault(); if (drag?.over && drag.id !== drag.over) move(drag.id, drag.over, !!drag.after); setDrag(null) }}
          >
            <div className="gutter">
              <button className="plus" title="아래에 블록 추가" tabIndex={-1} onClick={() => insertAfter(b, { ...newBlock(), indent: b.indent })}>＋</button>
              <button
                className="grip"
                title="끌어서 옮기기, 눌러서 메뉴 열기"
                tabIndex={-1}
                draggable
                onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', b.id); setDrag({ id: b.id }); setMenu(null) }}
                onDragEnd={() => setDrag(null)}
                onClick={() => setMenu(menu?.kind === 'block' && menu.id === b.id ? null : { kind: 'block', id: b.id })}
              >⋮⋮</button>
            </div>
            <BlockBody
              b={b}
              number={numbers[i]}
              child={b.ref ? pages[b.ref] : undefined}
              patch={(part) => patch(b.id, part)}
              editable={
                <EditableText
                  block={b}
                  register={(el) => (el ? els.current.set(b.id, el) : els.current.delete(b.id))}
                  onInput={(el) => onInput(b, el)}
                  onKeyDown={(e) => onKeyDown(e, b, i)}
                  onPaste={(e) => onPaste(e, b)}
                  onBlur={() => setTimeout(() => setMenu((m) => (m?.kind === 'slash' && m.id === b.id ? null : m)), 150)}
                />
              }
            />
            {menu?.kind === 'slash' && menu.id === b.id && slashItems.length > 0 && (
              <div className="menu">
                <div className="menu-label">기본 블록</div>
                {slashItems.map((t, k) => (
                  <button key={t.type} className={k === menu.index ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); applyType(b, t.type) }}>
                    <span><i className="ico">{t.icon}</i>{t.label}</span>
                    <small>{t.hint}</small>
                  </button>
                ))}
              </div>
            )}
            {menu?.kind === 'block' && menu.id === b.id && (
              <div className="menu block-menu">
                {!menu.sub && (
                  <>
                    {!VOID.includes(b.type) && <button onClick={() => setMenu({ ...menu, sub: 'turn' })}><span>⇄ 전환</span><small>›</small></button>}
                    {!VOID.includes(b.type) && <button onClick={() => setMenu({ ...menu, sub: 'color' })}><span>🎨 색</span><small>›</small></button>}
                    <button onClick={() => { duplicate(b); setMenu(null) }}><span>⧉ 복제</span><small>⌘D</small></button>
                    <button onClick={() => { nudge(b, -1); setMenu(null) }}><span>↑ 위로 옮기기</span><small>⌘⇧↑</small></button>
                    <button onClick={() => { nudge(b, 1); setMenu(null) }}><span>↓ 아래로 옮기기</span><small>⌘⇧↓</small></button>
                    <button className="danger" onClick={() => { remove(b); setMenu(null) }}><span>🗑 삭제</span></button>
                  </>
                )}
                {menu.sub === 'turn' && TURN_INTO.map((t) => {
                  const info = TYPES.find((x) => x.type === t)!
                  return <button key={t} className={b.type === t ? 'on' : ''} onClick={() => { patch(b.id, { type: t }); setMenu(null) }}><span><i className="ico">{info.icon}</i>{info.label}</span></button>
                })}
                {menu.sub === 'color' && (
                  <>
                    <div className="menu-label">글자 색</div>
                    <div className="swatches">{COLORS.map((c) => <button key={c} title={COLOR_LABEL[c]} className={`dot fg-${c}`} onClick={() => { patch(b.id, { color: c }); setMenu(null) }}>A</button>)}</div>
                    <div className="menu-label">배경 색</div>
                    <div className="swatches">{COLORS.map((c) => <button key={c} title={COLOR_LABEL[c]} className={`dot bg-${c}`} onClick={() => { patch(b.id, { bg: c }); setMenu(null) }}>&nbsp;</button>)}</div>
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
            const last = blocks[blocks.length - 1]
            if (last && last.type === 'text' && plain(last.text) === '') return els.current.get(last.id)?.focus()
            const b = newBlock()
            change((bs) => [...bs, b])
            focusNext.current = { id: b.id, offset: 0 }
          }}
        />
      )}
      </div>
      {menu?.kind === 'block' && <div className="click-away" onClick={() => setMenu(null)} />}
      {picker && <div className="click-away" onClick={() => setPicker(null)} />}
      {bar && !locked && (
        <div className="format-bar" style={{ left: bar.x, top: bar.y }} onMouseDown={(e) => e.preventDefault()}>
          <button title="굵게 ⌘B" onClick={() => format('bold')}><b>B</b></button>
          <button title="기울임 ⌘I" onClick={() => format('italic')}><i>I</i></button>
          <button title="밑줄 ⌘U" onClick={() => format('underline')}><u>U</u></button>
          <button title="취소선 ⌘⇧S" onClick={() => format('strikeThrough')}><s>S</s></button>
          <button title="코드 ⌘E" onClick={() => format('code')}>{'</>'}</button>
          <button title="링크 ⌘K" onClick={() => format('link')}>🔗</button>
          <button title="글자 색: 빨강" className="fg-red" onClick={() => format('foreColor', '#d44c47')}>A</button>
          <button title="글자 색: 파랑" className="fg-blue" onClick={() => format('foreColor', '#337ea9')}>A</button>
          <button title="형광펜" onClick={() => format('hiliteColor', 'rgba(255, 212, 0, 0.35)')}>🖍</button>
          <button title="서식 지우기" onClick={() => format('removeFormat')}>T×</button>
        </div>
      )}
    </div>
  )
}

function BlockBody(props: { b: Block; number: number; child?: Page; patch: (part: Partial<Block>) => void; editable: React.ReactNode }) {
  const { b, patch } = props
  const [url, setUrl] = useState('')
  if (b.type === 'divider') return <hr className="divider" />
  if (b.type === 'page') {
    return <a className="block page" href={`#/p/${b.ref}`}>{props.child?.icon || '📄'} {props.child?.title || '새 페이지'}{props.child?.deleted ? ' (휴지통)' : ''}</a>
  }
  if (b.type === 'image' || b.type === 'bookmark') {
    if (b.src) {
      return b.type === 'image'
        ? <img className="image" src={b.src} alt="" />
        : <a className="bookmark" href={b.src} target="_blank" rel="noopener noreferrer">🔗 {b.src}</a>
    }
    const ok = /^https?:\/\//i.test(url.trim())
    return (
      <div className="embed-form">
        <input
          placeholder={b.type === 'image' ? '이미지 주소 붙여넣기 (https://…)' : '링크 붙여넣기 (https://…)'}
          value={url}
          autoFocus
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && ok) patch({ src: url.trim() }) }}
        />
        <button className="primary" disabled={!ok} onClick={() => patch({ src: url.trim() })}>추가</button>
        {b.type === 'image' && (
          <label className="file-btn">
            파일 선택
            <input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) patch({ src: await shrinkImage(f) }) }} />
          </label>
        )}
      </div>
    )
  }
  return (
    <div className={blockClass(b)}>
      <Prefix b={b} number={props.number} onCheck={(v) => patch({ checked: v })} onToggle={() => patch({ collapsed: !b.collapsed })} />
      {props.editable}
    </div>
  )
}

/** Images are stored inside the page file, so they are scaled down to at most 1400 px first. */
async function shrinkImage(file: File): Promise<string> {
  const img = await createImageBitmap(file)
  const k = Math.min(1, 1400 / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k)
  c.height = Math.round(img.height * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.82)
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
  useEffect(() => {
    const el = ref.current
    if (el && document.activeElement !== el && sanitize(el.innerHTML) !== block.text) el.innerHTML = block.text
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
      onKeyDown={props.onKeyDown}
      onPaste={props.onPaste}
      onBlur={props.onBlur}
    />
  )
}
