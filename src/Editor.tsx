import { KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Block, BlockType, Page, createPage, newBlock, updatePage, useStore } from './store'

export const TYPES: { type: BlockType; label: string; hint: string }[] = [
  { type: 'text', label: '텍스트', hint: '일반 문단' },
  { type: 'h1', label: '제목 1', hint: '#' },
  { type: 'h2', label: '제목 2', hint: '##' },
  { type: 'h3', label: '제목 3', hint: '###' },
  { type: 'todo', label: '할 일', hint: '[]' },
  { type: 'bullet', label: '글머리 기호', hint: '-' },
  { type: 'number', label: '번호 목록', hint: '1.' },
  { type: 'quote', label: '인용', hint: '>' },
  { type: 'code', label: '코드', hint: '```' },
  { type: 'divider', label: '구분선', hint: '---' },
  { type: 'page', label: '하위 페이지', hint: '새 페이지' },
]

const SHORTCUTS: [string, BlockType][] = [
  ['# ', 'h1'], ['## ', 'h2'], ['### ', 'h3'], ['- ', 'bullet'], ['* ', 'bullet'],
  ['1. ', 'number'], ['[] ', 'todo'], ['> ', 'quote'], ['```', 'code'], ['---', 'divider'],
]
const KEEPS_TYPE: BlockType[] = ['todo', 'bullet', 'number']
const PLACEHOLDER: Partial<Record<BlockType, string>> = {
  text: "내용을 입력하거나 '/'로 블록 선택", h1: '제목 1', h2: '제목 2', h3: '제목 3', todo: '할 일', quote: '인용', code: '코드',
}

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

/** Read-only rendering, also used for shared pages. */
export function BlockView({ b, number }: { b: Block; number: number }) {
  if (b.type === 'divider') return <hr className="divider" />
  return (
    <div className={`block ${b.type}`} style={{ marginLeft: (b.indent ?? 0) * 24 }}>
      {b.type === 'todo' && <input type="checkbox" checked={!!b.checked} readOnly disabled />}
      {b.type === 'bullet' && <span className="marker">•</span>}
      {b.type === 'number' && <span className="marker">{number}.</span>}
      <div className={`content${b.checked ? ' done' : ''}`}>{b.type === 'page' ? `📄 ${b.text || '제목 없음'}` : b.text}</div>
    </div>
  )
}

export function numbering(blocks: Block[]) {
  const out: number[] = []
  blocks.forEach((b, i) => {
    const prev = blocks[i - 1]
    out.push(b.type === 'number' ? (prev?.type === 'number' && (prev.indent ?? 0) === (b.indent ?? 0) ? out[i - 1] + 1 : 1) : 0)
  })
  return out
}

export function Editor({ page }: { page: Page }) {
  const els = useRef(new Map<string, HTMLDivElement>())
  const focusNext = useRef<{ id: string; offset: number } | null>(null)
  const [menu, setMenu] = useState<{ id: string; query: string; index: number } | null>(null)
  const titles = useStore((s) => s.pages)
  const numbers = numbering(page.blocks)
  const titleEl = useRef<HTMLInputElement | null>(null)
  // A new page opens with the caret in its title (after the previous page's block lets go of focus).
  useEffect(() => { if (!page.title) setTimeout(() => titleEl.current?.focus(), 0) }, [])

  useLayoutEffect(() => {
    const f = focusNext.current
    if (!f) return
    const el = els.current.get(f.id)
    if (el) placeCaret(el, f.offset)
    focusNext.current = null
  })

  const change = (fn: (blocks: Block[], removed: Record<string, number>) => Block[]) =>
    updatePage(page.id, (p) => {
      const removed = { ...p.removed }
      return { ...p, blocks: fn(p.blocks, removed), removed }
    })
  const patch = (id: string, part: Partial<Block>) =>
    change((bs) => bs.map((b) => (b.id === id ? { ...b, ...part, updatedAt: Date.now() } : b)))
  const setDom = (id: string, text: string) => { const el = els.current.get(id); if (el) el.textContent = text }

  function applyType(b: Block, type: BlockType, rest = '') {
    setMenu(null)
    setDom(b.id, rest)
    if (type === 'page') {
      const child = createPage(page.id)
      patch(b.id, { type, text: '', ref: child })
      location.hash = `#/p/${child}`
      return
    }
    if (type === 'divider') {
      const next = newBlock()
      change((bs) => bs.flatMap((x) => (x.id === b.id ? [{ ...x, type, text: '', updatedAt: Date.now() }, next] : [x])))
      focusNext.current = { id: next.id, offset: 0 }
      return
    }
    patch(b.id, { type, text: rest })
    focusNext.current = { id: b.id, offset: rest.length }
  }

  function onInput(b: Block, el: HTMLDivElement) {
    const text = el.textContent ?? ''
    if (b.type === 'text') {
      // Also matches when several characters arrive at once (paste, IME, fast typing).
      const plain = text.replace(/\u00a0/g, ' ')
      const hit = SHORTCUTS.find(([p]) => (p.endsWith(' ') ? plain.startsWith(p) && !b.text.startsWith(p) : plain === p))
      if (hit) return applyType(b, hit[1], plain.slice(hit[0].length))
    }
    patch(b.id, { text })
    setMenu(b.type === 'text' && text.startsWith('/') ? { id: b.id, query: text.slice(1).toLowerCase(), index: 0 } : null)
  }

  const menuItems = menu ? TYPES.filter((t) => (t.label + t.type + t.hint).toLowerCase().includes(menu.query)) : []

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>, b: Block, i: number) {
    if (e.nativeEvent.isComposing) return // Korean IME: leave keys alone while a syllable is being composed
    const el = e.currentTarget
    const text = el.textContent ?? ''
    const at = caretOffset(el)
    const collapsed = getSelection()?.isCollapsed ?? true
    const blocks = page.blocks

    if (menu && menuItems.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const d = e.key === 'ArrowDown' ? 1 : -1
        return setMenu({ ...menu, index: (menu.index + d + menuItems.length) % menuItems.length })
      }
      if (e.key === 'Enter') { e.preventDefault(); return applyType(b, menuItems[menu.index].type) }
      if (e.key === 'Escape') return setMenu(null)
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      if (b.type === 'code' && !(e.metaKey || e.ctrlKey)) return // new line inside code
      e.preventDefault()
      if (KEEPS_TYPE.includes(b.type) && text === '') return patch(b.id, { type: 'text', indent: 0 })
      const head = text.slice(0, at)
      const next = { ...newBlock(KEEPS_TYPE.includes(b.type) ? b.type : 'text', b.type === 'code' ? '' : text.slice(at)), indent: b.indent }
      if (b.type !== 'code') setDom(b.id, head)
      change((bs) => bs.flatMap((x) => (x.id === b.id ? [b.type === 'code' ? x : { ...x, text: head, updatedAt: Date.now() }, next] : [x])))
      focusNext.current = { id: next.id, offset: 0 }
    } else if (e.key === 'Backspace' && collapsed && at === 0) {
      if (b.type !== 'text') { e.preventDefault(); return patch(b.id, { type: 'text' }) }
      if ((b.indent ?? 0) > 0) { e.preventDefault(); return patch(b.id, { indent: (b.indent ?? 0) - 1 }) }
      const prev = blocks[i - 1]
      if (!prev) return
      e.preventDefault()
      if (prev.type === 'divider' || prev.type === 'page') {
        change((bs, removed) => { removed[prev.id] = Date.now(); return bs.filter((x) => x.id !== prev.id) })
        return
      }
      setDom(prev.id, prev.text + text)
      change((bs, removed) => {
        removed[b.id] = Date.now()
        return bs.filter((x) => x.id !== b.id).map((x) => (x.id === prev.id ? { ...x, text: prev.text + text, updatedAt: Date.now() } : x))
      })
      focusNext.current = { id: prev.id, offset: prev.text.length }
    } else if (e.key === 'Tab') {
      e.preventDefault()
      const indent = Math.max(0, Math.min(4, (b.indent ?? 0) + (e.shiftKey ? -1 : 1)))
      patch(b.id, { indent })
    } else if ((e.key === 'ArrowUp' && at === 0) || (e.key === 'ArrowDown' && at === text.length)) {
      const dir = e.key === 'ArrowUp' ? -1 : 1
      let j = i + dir
      while (blocks[j] && (blocks[j].type === 'divider' || blocks[j].type === 'page')) j += dir
      const target = blocks[j] && els.current.get(blocks[j].id)
      if (target) { e.preventDefault(); placeCaret(target, dir < 0 ? blocks[j].text.length : 0) }
    }
  }

  return (
    <div className="editor">
      <input
        className="title"
        value={page.title}
        placeholder="제목 없음"
        ref={(el) => { titleEl.current = el }}
        onChange={(e) => updatePage(page.id, (p) => ({ ...p, title: e.target.value }))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            const first = page.blocks[0]
            if (first) els.current.get(first.id)?.focus()
          }
        }}
      />
      {page.blocks.map((b, i) => {
        if (b.type === 'divider') return <hr key={b.id} className="divider" />
        if (b.type === 'page') {
          const child = b.ref ? titles[b.ref] : undefined
          return (
            <a key={b.id} className="block page" href={`#/p/${b.ref}`}>
              📄 {child?.title || '제목 없음'}{child?.deleted ? ' (삭제됨)' : ''}
            </a>
          )
        }
        return (
          <div key={b.id} className={`block ${b.type}`} style={{ marginLeft: (b.indent ?? 0) * 24 }}>
            {b.type === 'todo' && <input type="checkbox" checked={!!b.checked} onChange={(e) => patch(b.id, { checked: e.target.checked })} />}
            {b.type === 'bullet' && <span className="marker">•</span>}
            {b.type === 'number' && <span className="marker">{numbers[i]}.</span>}
            <EditableText
              block={b}
              register={(el) => (el ? els.current.set(b.id, el) : els.current.delete(b.id))}
              onInput={(el) => onInput(b, el)}
              onKeyDown={(e) => onKeyDown(e, b, i)}
              onBlur={() => setTimeout(() => setMenu((m) => (m?.id === b.id ? null : m)), 150)}
            />
            {menu?.id === b.id && menuItems.length > 0 && (
              <div className="menu">
                {menuItems.map((t, k) => (
                  <button key={t.type} className={k === menu.index ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); applyType(b, t.type) }}>
                    <span>{t.label}</span>
                    <small>{t.hint}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
        )
      })}
      <div
        className="tail"
        onClick={() => {
          const last = page.blocks[page.blocks.length - 1]
          if (last && last.type === 'text' && last.text === '') return els.current.get(last.id)?.focus()
          const b = newBlock()
          change((bs) => [...bs, b])
          focusNext.current = { id: b.id, offset: 0 }
        }}
      />
    </div>
  )
}

function EditableText(props: {
  block: Block
  register: (el: HTMLDivElement | null) => void
  onInput: (el: HTMLDivElement) => void
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void
  onBlur: () => void
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const { block } = props
  // Runs before the editor's own layout effect places the caret in a new block.
  useLayoutEffect(() => { if (ref.current) ref.current.textContent = block.text }, [])
  // The DOM owns the text while this block has focus; outside changes (sync) are applied otherwise.
  useEffect(() => {
    const el = ref.current
    if (el && el.textContent !== block.text && document.activeElement !== el) el.textContent = block.text
  }, [block.text])
  return (
    <div
      ref={(el) => { ref.current = el; props.register(el) }}
      className={`content${block.checked ? ' done' : ''}`}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      data-placeholder={PLACEHOLDER[block.type] ?? ''}
      onInput={(e) => props.onInput(e.currentTarget)}
      onKeyDown={props.onKeyDown}
      onBlur={props.onBlur}
    />
  )
}
