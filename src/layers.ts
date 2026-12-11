// One rule for everything that opens on top of the page (menus, pickers, popovers, windows):
//  - Esc closes the one opened last, and only that one.
//  - Pressing or touching outside closes it. A layer below stays open when the press was inside it.
// Every such element registers here with `useLayer`, so they all behave the same on desktop and on a phone.
import { useEffect, useRef } from 'react'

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
