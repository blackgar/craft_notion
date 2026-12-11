// How the app looks on this device: theme, the fonts notes are written in, text size, spell check.
// Kept in this device's storage (like a browser setting). Fonts added from a file are kept in IndexedDB.
import { del, get, set } from 'idb-keyval'
import { useSyncExternalStore } from 'react'

export type Theme = 'system' | 'light' | 'dark'
export type FontKind = 'bundled' | 'system' | 'google' | 'file' | 'local'
export interface Font { id: string; name: string; group: string; kind: FontKind; family: string; stack?: string; weights?: string; sample?: string }
export interface Prefs { theme: Theme; body: string; heading: string; code: string; size: 's' | 'm' | 'l'; spell: boolean; fonts: Font[] }

const SANS = '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Segoe UI", sans-serif'
const SERIF = '"AppleMyungjo", "Nanum Myeongjo", serif'
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace'

/** Fonts everyone can pick. Pretendard and Hahmlet ship with the app; the Google ones are loaded when first used. */
export const BUILT_IN: Font[] = [
  { id: 'pretendard', name: '프리텐다드 (기본)', group: '고딕', kind: 'bundled', family: 'Pretendard Variable', stack: SANS },
  { id: 'system', name: '기기 기본 글꼴', group: '고딕', kind: 'system', family: 'system-ui', stack: SANS },
  { id: 'noto-sans-kr', name: '본고딕 (Noto Sans KR)', group: '고딕', kind: 'google', family: 'Noto Sans KR', weights: '400;600;700', stack: SANS },
  { id: 'nanum-gothic', name: '나눔고딕', group: '고딕', kind: 'google', family: 'Nanum Gothic', weights: '400;700', stack: SANS },
  { id: 'ibm-plex-sans-kr', name: 'IBM Plex Sans KR', group: '고딕', kind: 'google', family: 'IBM Plex Sans KR', weights: '400;600;700', stack: SANS },
  { id: 'gowun-dodum', name: '고운돋움', group: '고딕', kind: 'google', family: 'Gowun Dodum', stack: SANS },
  { id: 'hahmlet', name: '함렛 (기본 제목)', group: '명조', kind: 'bundled', family: 'Hahmlet Variable', stack: SERIF },
  { id: 'noto-serif-kr', name: '본명조 (Noto Serif KR)', group: '명조', kind: 'google', family: 'Noto Serif KR', weights: '400;600;700', stack: SERIF },
  { id: 'nanum-myeongjo', name: '나눔명조', group: '명조', kind: 'google', family: 'Nanum Myeongjo', weights: '400;700', stack: SERIF },
  { id: 'gowun-batang', name: '고운바탕', group: '명조', kind: 'google', family: 'Gowun Batang', weights: '400;700', stack: SERIF },
  { id: 'nanum-pen', name: '나눔손글씨 펜', group: '손글씨·개성', kind: 'google', family: 'Nanum Pen Script', stack: SANS },
  { id: 'gaegu', name: '개구', group: '손글씨·개성', kind: 'google', family: 'Gaegu', weights: '400;700', stack: SANS },
  { id: 'jua', name: '주아', group: '손글씨·개성', kind: 'google', family: 'Jua', stack: SANS },
  { id: 'do-hyeon', name: '도현', group: '손글씨·개성', kind: 'google', family: 'Do Hyeon', stack: SANS },
  { id: 'mono', name: '기기 고정폭', group: '고정폭', kind: 'system', family: 'ui-monospace', stack: MONO },
  { id: 'nanum-gothic-coding', name: '나눔고딕코딩', group: '고정폭', kind: 'google', family: 'Nanum Gothic Coding', weights: '400;700', stack: MONO },
  { id: 'jetbrains-mono', name: 'JetBrains Mono', group: '고정폭', kind: 'google', family: 'JetBrains Mono', weights: '400;700', stack: MONO },
]

const KEY = 'prefs'
const DEFAULT: Prefs = { theme: 'system', body: 'pretendard', heading: 'hahmlet', code: 'mono', size: 'm', spell: true, fonts: [] }
let now: Prefs = (() => {
  try { return { ...DEFAULT, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) } } catch { return DEFAULT }
})()
const subs = new Set<() => void>()

export const getPrefs = () => now
export function setPrefs(part: Partial<Prefs>) {
  now = { ...now, ...part }
  try { localStorage.setItem(KEY, JSON.stringify(now)) } catch { /* storage full: keep it for this visit */ }
  apply()
  subs.forEach((f) => f())
}
export const usePrefs = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, getPrefs)

export const allFonts = (p = now) => [...BUILT_IN, ...p.fonts]
export const fontById = (id?: string, p = now) => allFonts(p).find((f) => f.id === id)
/** The CSS font-family for a font, with fallbacks so text shows while it loads (or when it is missing on this device). */
export const fontStack = (f?: Font) => (!f ? 'inherit' : f.kind === 'system' ? f.stack ?? SANS : `"${f.family}", ${f.stack ?? SANS}`)

/** Page styles a page can pick for itself (page menu): they override the body font on that page only. */
export const PAGE_FONTS: { id: string; label: string; font?: string }[] = [
  { id: '', label: '기본' },
  { id: 'serif', label: '명조', font: 'noto-serif-kr' },
  { id: 'hand', label: '손글씨', font: 'nanum-pen' },
  { id: 'mono', label: '고정폭', font: 'nanum-gothic-coding' },
]
export function pageFontStack(style?: string) {
  const f = fontById(PAGE_FONTS.find((x) => x.id === style)?.font)
  if (!f) return undefined
  loadFont(f)
  return fontStack(f)
}

const loaded = new Set<string>()
/** Makes a font available: Google fonts by their stylesheet, file fonts from this device's storage. */
export async function loadFont(f?: Font) {
  if (!f || loaded.has(f.id) || f.kind === 'bundled' || f.kind === 'system' || f.kind === 'local') return
  loaded.add(f.id)
  if (f.kind === 'google') {
    const l = document.createElement('link')
    l.rel = 'stylesheet'
    l.href = googleCss(f.family, f.weights)
    document.head.appendChild(l)
  } else if (f.kind === 'file') {
    const data = (await get(`font:${f.id}`)) as ArrayBuffer | undefined
    if (!data) { loaded.delete(f.id); return }
    try { const face = new FontFace(f.family, data); await face.load(); document.fonts.add(face) } catch { loaded.delete(f.id) }
  }
}
const googleCss = (family: string, weights?: string) =>
  `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}${weights ? `:wght@${weights}` : ''}&display=swap`

/** Adds a Google font by its name, after checking that Google has it. */
export async function addGoogleFont(name: string) {
  const family = name.trim().replace(/\s+/g, ' ')
  if (!/^[A-Za-z0-9 ]{2,60}$/.test(family)) throw new Error('Google Fonts에 나오는 영어 이름을 그대로 넣어 주세요 (예: Gamja Flower).')
  if (!navigator.onLine) throw new Error('인터넷에 연결된 뒤에 넣어 주세요.')
  // A stylesheet link loads for a known family and fails for an unknown one (Google answers 400 without CORS,
  // so fetch cannot tell "not found" from "offline").
  const ok = await new Promise<boolean>((done) => {
    const l = document.createElement('link')
    l.rel = 'stylesheet'
    l.href = googleCss(family)
    const t = setTimeout(() => done(false), 10000)
    l.onload = () => { clearTimeout(t); done(true) }
    l.onerror = () => { clearTimeout(t); l.remove(); done(false) }
    document.head.appendChild(l)
  })
  if (!ok) throw new Error(`'${family}' 글꼴을 Google Fonts에서 찾지 못했어요. 이름의 띄어쓰기와 대소문자를 확인해 주세요.`)
  return addFont({ id: `g-${family.toLowerCase().replace(/ /g, '-')}`, name: family, group: '추가한 글꼴', kind: 'google', family })
}

/** Adds a font from a file (.woff2, .woff, .ttf, .otf). It stays on this device. */
export async function addFileFont(file: File) {
  if (!/\.(woff2?|ttf|otf)$/i.test(file.name)) throw new Error('.woff2, .woff, .ttf, .otf 글꼴 파일만 넣을 수 있어요.')
  if (file.size > 40 * 1048576) throw new Error('40MB보다 작은 글꼴 파일을 골라 주세요.')
  const data = await file.arrayBuffer()
  const name = file.name.replace(/\.(woff2?|ttf|otf)$/i, '')
  const id = `f-${Date.now().toString(36)}`
  const family = `CN ${name}`.slice(0, 60)
  try { const face = new FontFace(family, data); await face.load(); document.fonts.add(face) } catch { throw new Error('이 파일을 글꼴로 읽지 못했어요. 다른 파일을 골라 주세요.') }
  await set(`font:${id}`, data)
  loaded.add(id)
  return addFont({ id, name, group: '추가한 글꼴', kind: 'file', family })
}

/** Adds a font already installed on this computer or phone, by its name. */
export function addLocalFont(name: string) {
  const family = name.trim()
  if (!family || /["\\;{}]/.test(family)) throw new Error('글꼴 이름을 확인해 주세요.')
  if (!installed(family)) throw new Error(`이 기기에서 '${family}' 글꼴을 찾지 못했어요. 글꼴 앱에 나오는 이름 그대로 넣어 주세요.`)
  return addFont({ id: `l-${family.toLowerCase().replace(/\s+/g, '-')}`, name: family, group: '추가한 글꼴', kind: 'local', family, stack: SANS })
}
/** A font is installed when text in it is not the same width as in both generic fallbacks. */
function installed(family: string) {
  const g = document.createElement('canvas').getContext('2d')!
  const text = '가나다 abcXYZ 0123 Wiggle'
  const w = (font: string) => { g.font = `40px ${font}`; return g.measureText(text).width }
  return ['monospace', 'serif'].some((base) => w(`"${family}", ${base}`) !== w(base))
}

function addFont(f: Font) {
  if (allFonts().some((x) => x.id === f.id)) throw new Error(`'${f.name}'은(는) 이미 목록에 있어요.`)
  setPrefs({ fonts: [...now.fonts, f] })
  loadFont(f)
  return f
}
export async function removeFont(id: string) {
  const f = now.fonts.find((x) => x.id === id)
  if (!f) return
  if (f.kind === 'file') await del(`font:${id}`)
  const back = (v: string, d: string) => (v === id ? d : v)
  setPrefs({ fonts: now.fonts.filter((x) => x.id !== id), body: back(now.body, DEFAULT.body), heading: back(now.heading, DEFAULT.heading), code: back(now.code, DEFAULT.code) })
}

const SIZES = { s: '15px', m: '16px', l: '18px' }
/** Puts the settings on the page: colours, fonts and text size as CSS variables on <html>. */
export function apply() {
  const r = document.documentElement
  if (now.theme === 'system') r.removeAttribute('data-theme')
  else r.setAttribute('data-theme', now.theme)
  const dark = now.theme === 'dark' || (now.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]').forEach((m) => {
    if (now.theme === 'system') m.content = m.media.includes('dark') ? '#16181c' : '#ffffff'
    else m.content = dark ? '#16181c' : '#ffffff'
  })
  const body = fontById(now.body), heading = fontById(now.heading), code = fontById(now.code)
  ;[body, heading, code].forEach((f) => loadFont(f))
  r.style.setProperty('--doc-font', fontStack(body))
  r.style.setProperty('--doc-heading', fontStack(heading))
  r.style.setProperty('--doc-code', fontStack(code))
  r.style.setProperty('--doc-size', SIZES[now.size] ?? '16px')
}
