// One rule for everything that opens on top of the page (menus, pickers, popovers, windows):
//  - Esc closes the one opened last, and only that one.
//  - Pressing or touching outside closes it. A layer below stays open when the press was inside it.
// Every such element registers here with `useLayer`, so they all behave the same on desktop and on a phone.
import { useEffect, useLayoutEffect, useRef } from 'react'

interface Layer { close: () => void; has: (t: Element) => boolean; outside: boolean }
const stack: Layer[] = []
let installed = false

function install() {
  if (installed) return
  installed = true
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing || !stack.length) return
    e.preventDefault()
    e.stopPropagation()
    stack[stack.length - 1].close()
  }, true)
  // pointerdown, not click: a phone does not send a click for a touch on plain page background.
  document.addEventListener('pointerdown', (e) => {
    const t = e.target as Element
    for (const l of [...stack].reverse()) {
      if (l.has(t)) break
      if (l.outside) l.close()
    }
  }, true)
}

/** Closes what was opened last, as Esc does. False when nothing is open. (The Android back button uses it.) */
export function closeTop(): boolean {
  const l = stack[stack.length - 1]
  if (!l) return false
  l.close()
  return true
}

/** `el` is the layer's element. `keep` is a selector for what else counts as inside (usually the button that opens it,
 *  so that pressing it again toggles instead of closing and reopening). `outside: false` leaves only Esc. */
export function useLayer(open: boolean, close: () => void, el: () => Element | null | undefined, opts: { keep?: string; outside?: boolean } = {}) {
  const now = useRef({ close, el, opts })
  now.current = { close, el, opts }
  useEffect(() => {
    if (!open) return
    install()
    const l: Layer = {
      close: () => now.current.close(),
      has: (t) => !!now.current.el()?.contains(t) || (!!now.current.opts.keep && !!t.closest?.(now.current.opts.keep)),
      outside: now.current.opts.outside !== false,
    }
    stack.push(l)
    return () => { const i = stack.indexOf(l); if (i >= 0) stack.splice(i, 1) }
  }, [open])
}

/** Puts a menu right under what opened it (or above, when there is no room below), lined up with its left edge
 *  (`'end'`: right edge), and always inside the window. Follows scrolling and resizing while open. */
export function usePlace(open: boolean, menu: () => HTMLElement | null | undefined, anchor: () => DOMRect | null | undefined, align: 'start' | 'end' = 'start', deps: unknown[] = []) {
  const now = useRef({ menu, anchor })
  now.current = { menu, anchor }
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const m = now.current.menu()
      if (!m) return
      // Out of the page's flow first: a menu that sticks out can add a scrollbar and shift what it is lined up with.
      m.style.position = 'fixed'
      const a = now.current.anchor()
      if (!a) return
      const gap = 4, pad = 8
      const vv = window.visualViewport
      const top0 = vv?.offsetTop ?? 0
      const bottom0 = top0 + (vv?.height ?? innerHeight)
      Object.assign(m.style, { position: 'fixed', right: 'auto', bottom: 'auto', maxHeight: '', maxWidth: `${innerWidth - pad * 2}px` })
      const w = m.offsetWidth
      let h = m.offsetHeight
      const below = bottom0 - a.bottom - gap - pad
      const above = a.top - top0 - gap - pad
      const up = h > below && above > below
      const room = Math.max(120, up ? above : below)
      if (h > room) { m.style.maxHeight = `${room}px`; h = room }
      const left = Math.max(pad, Math.min(align === 'end' ? a.right - w : a.left, innerWidth - w - pad))
      m.style.left = `${Math.round(left)}px`
      m.style.top = `${Math.round(up ? a.top - gap - h : a.bottom + gap)}px`
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    window.visualViewport?.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
      window.visualViewport?.removeEventListener('resize', place)
    }
  }, [open, ...deps])
}
