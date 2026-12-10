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
        if (href && /^#\/p\/[0-9a-f]+/.test(href)) el.setAttribute('href', href) // a mention of another page
        else if (href && /^(https?:|mailto:)/i.test(href)) { el.setAttribute('href', href); el.setAttribute('target', '_blank'); el.setAttribute('rel', 'noopener noreferrer') }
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
export const plain = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent ?? '' }

