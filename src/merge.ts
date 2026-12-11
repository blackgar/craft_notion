// Merging of two versions of the same text that were changed at the same time on two devices.
// Each side's change is treated as one edit (replace a stretch of the common starting text).
// Edits in different places are both kept; edits that overlap cannot be combined here (null).

interface Edit { start: number; end: number; ins: string }

function edit(base: string, next: string): Edit {
  const max = Math.min(base.length, next.length)
  let p = 0
  while (p < max && base[p] === next[p]) p++
  let s = 0
  while (s < max - p && base[base.length - 1 - s] === next[next.length - 1 - s]) s++
  return { start: p, end: base.length - s, ins: next.slice(p, next.length - s) }
}

/** True when cutting `html` at `pos` would split a tag or an entity such as &amp; */
function unsafe(html: string, pos: number) {
  if (html.lastIndexOf('<', pos - 1) > html.lastIndexOf('>', pos - 1)) return true
  const amp = html.lastIndexOf('&', pos - 1)
  return amp >= 0 && pos - amp < 8 && !html.slice(amp, pos).includes(';') && /^&[#\w]*$/.test(html.slice(amp, pos)) && /^[#\w]*;/.test(html.slice(pos))
}

/** Both devices must get the same answer whichever is "mine", so every choice here is symmetric. */
export function merge3(base: string, mine: string, theirs: string): string | null {
  if (mine === theirs) return mine
  if (mine === base) return theirs
  if (theirs === base) return mine
  let a = edit(base, mine)
  let b = edit(base, theirs)
  // Same spot: order the two by content so both devices agree.
  if (a.start > b.start || (a.start === b.start && (a.end > b.end || (a.end === b.end && a.ins > b.ins)))) [a, b] = [b, a]
  if (a.end > b.start) return null // the edits overlap
  if ([a.start, a.end, b.start, b.end].some((p) => unsafe(base, p))) return null
  return base.slice(0, a.start) + a.ins + base.slice(a.end, b.start) + b.ins + base.slice(b.end)
}

/** Where a caret at `caret` (in plain text `before`) belongs after the text became `after` through someone else's edit. */
export function shiftCaret(before: string, after: string, caret: number) {
  const e = edit(before, after)
  if (caret <= e.start) return caret
  if (caret >= e.end) return caret + e.ins.length - (e.end - e.start)
  return e.start + e.ins.length
}
