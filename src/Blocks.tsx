import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { fileUrl, storeFile } from './github'
import { PageIcon } from './Icon'
import type { Space } from './store'
import { useLayer, usePlace } from './layers'
import { sanitize } from './inline'
import { Block, Comment, Database, DbProp, DbRow, Page, toast, uid } from './store'

type Patch = (part: Partial<Block>, tag?: string) => void
type Props = { b: Block; patch: Patch; readOnly?: boolean }

/** Turns a `gh:files/…` attachment into an address the browser can load. A shared page supplies its own. */
export const FileCtx = createContext<(src: string) => Promise<string>>(fileUrl)
/** Which repository the page being shown is kept in: new attachments go there. */
export const SpaceCtx = createContext<Space>('')
function useSrc(src?: string): [string, string] {
  const resolve = useContext(FileCtx)
  const [url, setUrl] = useState(src && !src.startsWith('gh:') ? src : '')
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!src || !src.startsWith('gh:')) return setUrl(src ?? '')
    let on = true
    let timer = 0
    let tries = 0
    // A file that was just attached on another device may still be on its way up: keep trying for a few minutes.
    const load = () => resolve(src).then(
      (u) => { if (on) { setErr(''); setUrl(u) } },
      (e) => {
        if (!on) return
        const msg = e instanceof Error ? e.message : String(e)
        const waiting = /404/.test(msg) && tries++ < 40
        setErr(waiting ? '파일을 기다리는 중이에요. 올린 기기에서 아직 올리고 있을 수 있어요…' : msg)
        if (waiting) timer = window.setTimeout(load, Math.min(15000, 3000 + tries * 1000))
      },
    )
    load()
    return () => { on = false; clearTimeout(timer) }
  }, [src])
  return [url, err]
}

/** One editable rich-text cell. The DOM owns the text while it has focus. */
function Cell(props: { html: string; readOnly?: boolean; multiline?: boolean; placeholder?: string; onChange: (html: string) => void; onFocus?: () => void; onEnter?: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = ref.current
    if (el && document.activeElement !== el && el.innerHTML !== props.html) el.innerHTML = props.html
  }, [props.html])
  return (
    <div
      ref={ref}
      className="cell"
      contentEditable={!props.readOnly}
      suppressContentEditableWarning
      onInput={(e) => props.onChange(sanitize(e.currentTarget.innerHTML))}
      onFocus={props.onFocus}
      data-placeholder={props.placeholder}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); props.multiline ? document.execCommand('insertLineBreak') : props.onEnter?.() } }}
      onPaste={(e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s*\n\s*/g, ' ')) }}
    />
  )
}

export function Table({ b, patch, readOnly }: Props) {
  const rows = b.rows ?? [['', '', ''], ['', '', '']]
  const [at, setAt] = useState<[number, number]>([0, 0])
  const box = useRef<HTMLDivElement | null>(null)
  const set = (i: number, j: number, html: string) => patch({ rows: rows.map((r, x) => (x === i ? r.map((c, y) => (y === j ? html : c)) : r)) }, `cell${i}.${j}`)
  const cols = rows[0]?.length ?? 0
  const focus = (i: number, j: number) => (box.current?.querySelectorAll('tr')[i]?.querySelectorAll('.cell')[j] as HTMLElement | undefined)?.focus()
  return (
    <div className="tbl-box" ref={box}>
      <div className="tbl-wrap">
        <table className={`tbl${b.header ? ' head' : ''}`}>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j}><Cell html={c} readOnly={readOnly} onChange={(h) => set(i, j, h)} onFocus={() => setAt([i, j])} onEnter={() => focus(i + 1, j)} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!readOnly && (
        <div className="tbl-tools">
          <button onClick={() => patch({ rows: [...rows, Array(cols).fill('')] })}>＋ 행</button>
          <button onClick={() => patch({ rows: rows.map((r) => [...r, '']) })}>＋ 열</button>
          <button className={b.header ? 'on' : ''} onClick={() => patch({ header: !b.header })}>머리글 행</button>
          <button disabled={rows.length < 2} onClick={() => patch({ rows: rows.filter((_, i) => i !== Math.min(at[0], rows.length - 1)) })}>행 삭제</button>
          <button disabled={cols < 2} onClick={() => patch({ rows: rows.map((r) => r.filter((_, j) => j !== Math.min(at[1], cols - 1))) })}>열 삭제</button>
        </div>
      )}
    </div>
  )
}

/** Side-by-side columns of text. */
export function Columns({ b, patch, readOnly }: Props) {
  const cols = b.rows?.[0] ?? ['', '']
  const [at, setAt] = useState(0)
  return (
    <div className="tbl-box">
      <div className="cols">
        {cols.map((c, j) => (
          <Cell key={j} html={c} multiline readOnly={readOnly} placeholder="내용을 입력하세요" onFocus={() => setAt(j)} onChange={(h) => patch({ rows: [cols.map((x, y) => (y === j ? h : x))] }, `col${j}`)} />
        ))}
      </div>
      {!readOnly && (
        <div className="tbl-tools">
          <button disabled={cols.length >= 5} onClick={() => patch({ rows: [[...cols, '']] })}>＋ 열</button>
          <button disabled={cols.length < 2} onClick={() => patch({ rows: [cols.filter((_, j) => j !== Math.min(at, cols.length - 1))] })}>열 삭제</button>
        </div>
      )}
    </div>
  )
}

/** A block equation written in TeX. Click to edit. */
export function Equation({ b, patch, readOnly }: Props) {
  const [edit, setEdit] = useState(!b.tex && !readOnly)
  const [html, setHtml] = useState('')
  useEffect(() => {
    let on = true
    if (!b.tex) { setHtml(''); return }
    Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([k]) => {
      if (on) setHtml(k.default.renderToString(b.tex!, { displayMode: true, throwOnError: false }))
    })
    return () => { on = false }
  }, [b.tex])
  return (
    <div className="equation" role={readOnly ? undefined : 'button'} tabIndex={readOnly || edit ? undefined : 0} aria-label={readOnly ? undefined : '수식 고치기'}
      onClick={() => { if (!readOnly) setEdit(true) }} onKeyDown={(e) => { if (!readOnly && !edit && e.key === 'Enter') { e.preventDefault(); setEdit(true) } }}>
      {html ? <div dangerouslySetInnerHTML={{ __html: html }} /> : <span className="muted">수식을 입력하세요 (TeX)</span>}
      {edit && (
        <textarea
          autoFocus
          value={b.tex ?? ''}
          placeholder="E = mc^2"
          onChange={(e) => patch({ tex: e.target.value }, 'tex')}
          onBlur={() => setEdit(false)}
          onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); setEdit(false) } }}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------- database
const VIEWS: [Database['view'], string][] = [['table', '▦ 표'], ['board', '▥ 보드'], ['list', '☰ 리스트'], ['gallery', '▣ 갤러리'], ['calendar', '🗓 캘린더']]
const pad = (n: number) => String(n).padStart(2, '0')

const OPT_COLORS = ['gray', 'blue', 'green', 'yellow', 'orange', 'red', 'purple', 'pink', 'brown']
const PROP_TYPES: [DbProp['type'], string, string][] = [['text', '텍스트', '≡'], ['number', '숫자', '#'], ['select', '선택', '◉'], ['date', '날짜', '▦'], ['checkbox', '체크박스', '☑']]
const propIcon = (t: DbProp['type']) => PROP_TYPES.find((x) => x[0] === t)![2]

function showValue(p: DbProp, v: unknown) {
  if (v === undefined || v === '' || v === false) return null
  if (p.type === 'select') {
    const o = p.options?.find((x) => x.id === v)
    return o ? <span className={`chip bg-${o.color}`}>{o.name}</span> : null
  }
  if (p.type === 'checkbox') return <span>☑ {p.name}</span>
  return <span>{String(v)}</span>
}

function SelectCell(props: { p: DbProp; v: unknown; readOnly?: boolean; onChange: (v: string) => void; onCreate: (name: string) => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const cur = props.p.options?.find((o) => o.id === props.v)
  const box = useRef<HTMLDivElement | null>(null)
  useLayer(open, () => setOpen(false), () => box.current)
  usePlace(open, () => box.current?.querySelector<HTMLElement>('.menu'), () => box.current?.querySelector('.select-btn')?.getBoundingClientRect())
  return (
    <div className="select-cell" ref={box}>
      <button className="select-btn" disabled={props.readOnly} onClick={() => setOpen(!open)}>
        {cur ? <span className={`chip bg-${cur.color}`}>{cur.name}</span> : <span className="muted">비어 있음</span>}
      </button>
      {open && (
        <>
          <div className="menu">
            {props.p.options?.map((o) => (
              <button key={o.id} onClick={() => { props.onChange(o.id); setOpen(false) }}><span className={`chip bg-${o.color}`}>{o.name}</span></button>
            ))}
            {cur && <button onClick={() => { props.onChange(''); setOpen(false) }}><span className="muted">선택 해제</span></button>}
            <input
              placeholder="옵션 추가 후 Enter"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && name.trim()) { props.onCreate(name.trim()); setName(''); setOpen(false) } }}
            />
          </div>
        </>
      )}
    </div>
  )
}

function ValueCell(props: { p: DbProp; v: unknown; readOnly?: boolean; onChange: (v: string | number | boolean) => void; onCreate: (name: string) => void }) {
  const { p, v, readOnly, onChange } = props
  if (p.type === 'select') return <SelectCell p={p} v={v} readOnly={readOnly} onChange={onChange} onCreate={props.onCreate} />
  if (p.type === 'checkbox') return <input type="checkbox" aria-label={p.name} checked={!!v} disabled={readOnly} onChange={(e) => onChange(e.target.checked)} />
  return (
    <input
      className="val"
      type={p.type === 'number' ? 'number' : p.type === 'date' ? 'date' : 'text'}
      value={v === undefined || typeof v === 'boolean' ? '' : String(v)}
      readOnly={readOnly}
      onChange={(e) => onChange(p.type === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value)}
    />
  )
}

export function DatabaseView({ b, patch, readOnly }: Props) {
  const db = b.db!
  const [open, setOpen] = useState<string | null>(null)
  const [propMenu, setPropMenu] = useState<string | null>(null)
  const dbBox = useRef<HTMLDivElement | null>(null)
  const rowBox = useRef<HTMLDivElement | null>(null)
  useLayer(!!open, () => setOpen(null), () => rowBox.current)
  usePlace(!!propMenu, () => dbBox.current?.querySelector<HTMLElement>('.prop-menu'), () => dbBox.current?.querySelector('.prop-menu')?.parentElement?.querySelector('.th-btn')?.getBoundingClientRect(), 'start', [propMenu])
  useLayer(!!propMenu, () => setPropMenu(null), () => dbBox.current?.querySelector('.prop-menu')?.parentElement)
  const [q, setQ] = useState('')
  const [dragRow, setDragRow] = useState<string | null>(null)
  const [groupName, setGroupName] = useState('')
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const set = (part: Partial<Database>, tag?: string) => patch({ db: { ...db, ...part } }, tag)
  // Deleting a row or a property shows a toast that puts it back where it was; it reads the database as it is then.
  const latest = useRef(db)
  latest.current = db
  const dropRow = (id: string) => {
    const at = db.rows.findIndex((x) => x.id === id), row = db.rows[at]
    if (!row) return
    set({ rows: db.rows.filter((x) => x.id !== id) })
    toast(`'${row.title || '제목 없음'}' 행을 지웠어요.`, () => {
      const cur = latest.current
      if (cur.rows.some((x) => x.id === id)) return
      const rows = [...cur.rows]; rows.splice(Math.min(at, rows.length), 0, row)
      patch({ db: { ...cur, rows } })
    })
  }
  const dropProp = (id: string) => {
    const at = db.props.findIndex((x) => x.id === id), prop = db.props[at]
    if (!prop) return
    set({ props: db.props.filter((x) => x.id !== id) })
    toast(`'${prop.name}' 속성을 지웠어요.`, () => {
      const cur = latest.current
      if (cur.props.some((x) => x.id === id)) return
      const props = [...cur.props]; props.splice(Math.min(at, props.length), 0, prop)
      patch({ db: { ...cur, props } })
    })
  }
  const setRow = (id: string, part: Partial<DbRow>) => set({ rows: db.rows.map((r) => (r.id === id ? { ...r, ...part } : r)) }, `row${id}`)
  const setVal = (id: string, prop: string, v: string | number | boolean) =>
    set({ rows: db.rows.map((r) => (r.id === id ? { ...r, values: { ...r.values, [prop]: v } } : r)) }, `val${id}${prop}`)
  const setProp = (id: string, part: Partial<DbProp>) => set({ props: db.props.map((p) => (p.id === id ? { ...p, ...part } : p)) })
  const addRow = (values: DbRow['values'] = {}) => {
    const r: DbRow = { id: uid(), title: '', values }
    set({ rows: [...db.rows, r] })
    return r.id
  }
  /** Adds an option to a select property and, when a row is given, picks it there. */
  const createOption = (propId: string, name: string, rowId?: string) => {
    const p = db.props.find((x) => x.id === propId)!
    const o = { id: uid(), name, color: OPT_COLORS[(p.options?.length ?? 0) % OPT_COLORS.length] }
    set({
      props: db.props.map((x) => (x.id === propId ? { ...x, options: [...(x.options ?? []), o] } : x)),
      rows: rowId ? db.rows.map((r) => (r.id === rowId ? { ...r, values: { ...r.values, [propId]: o.id } } : r)) : db.rows,
    })
  }
  const addProp = () => {
    const p: DbProp = { id: uid(), name: '속성', type: 'text' }
    set({ props: [...db.props, p] })
    setPropMenu(p.id)
  }

  const needle = q.trim().toLowerCase()
  let rows = db.rows.filter((r) => !needle || `${r.title} ${Object.values(r.values).join(' ')}`.toLowerCase().includes(needle))
  const fp = db.filter && db.props.find((p) => p.id === db.filter!.prop)
  if (fp && db.filter!.value !== '') {
    const want = db.filter!.value
    rows = rows.filter((r) => {
      const v = r.values[fp.id]
      if (fp.type === 'checkbox') return String(!!v) === want
      if (fp.type === 'select') return v === want
      return String(v ?? '').toLowerCase().includes(want.toLowerCase())
    })
  }
  if (db.sort) {
    const { prop, dir } = db.sort
    const key = (r: DbRow) => (prop === 'title' ? r.title : r.values[prop] ?? '')
    rows = [...rows].sort((x, y) => {
      const a = key(x), c = key(y)
      return (typeof a === 'number' && typeof c === 'number' ? a - c : String(a).localeCompare(String(c), 'ko')) * dir
    })
  }
  const group = db.props.find((p) => p.id === db.groupBy && p.type === 'select') ?? db.props.find((p) => p.type === 'select')
  const sortBtn = (prop: string) => (
    <div className="line">
      <button onClick={() => { set({ sort: { prop, dir: 1 } }); setPropMenu(null) }}>↑ 오름차순</button>
      <button onClick={() => { set({ sort: { prop, dir: -1 } }); setPropMenu(null) }}>↓ 내림차순</button>
      {db.sort?.prop === prop && <button onClick={() => { set({ sort: undefined }); setPropMenu(null) }}>정렬 해제</button>}
    </div>
  )
  const row = db.rows.find((r) => r.id === open)

  return (
    <div className="db" ref={dbBox}>
      <div className="db-head">
        <input className="db-title" value={db.title} placeholder="새 데이터베이스" readOnly={readOnly} onChange={(e) => set({ title: e.target.value }, 'dbtitle')} />
        <div className="db-tools">
          {VIEWS.map(([v, label]) => <button key={v} className={db.view === v ? 'on' : ''} onClick={() => set({ view: v })}>{label}</button>)}
          <input className="db-search" placeholder="검색" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="db-search" title="필터" value={db.filter?.prop ?? ''} onChange={(e) => set({ filter: e.target.value ? { prop: e.target.value, value: '' } : undefined })}>
            <option value="">필터 없음</option>
            {db.props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {fp && (fp.type === 'select' || fp.type === 'checkbox' ? (
            <select className="db-search" value={db.filter!.value} onChange={(e) => set({ filter: { prop: fp.id, value: e.target.value } })}>
              <option value="">전체</option>
              {fp.type === 'select'
                ? fp.options?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)
                : [<option key="t" value="true">체크됨</option>, <option key="f" value="false">체크 안 됨</option>]}
            </select>
          ) : (
            <input className="db-search" placeholder="포함하는 값" value={db.filter!.value} onChange={(e) => set({ filter: { prop: fp.id, value: e.target.value } }, 'filter')} />
          ))}
          {!readOnly && <button className="primary" onClick={() => setOpen(addRow())}>새로 만들기</button>}
        </div>
      </div>

      {db.view === 'table' && (
        <div className="tbl-wrap">
          <table className="tbl db-table">
            <thead>
              <tr>
                <th>
                  <button className="th-btn" onClick={() => setPropMenu(propMenu === 'title' ? null : 'title')}>Aa 이름{db.sort?.prop === 'title' ? (db.sort.dir > 0 ? ' ↑' : ' ↓') : ''}</button>
                  {propMenu === 'title' && <div className="menu prop-menu">{sortBtn('title')}</div>}
                </th>
                {db.props.map((p) => (
                  <th key={p.id}>
                    <button className="th-btn" onClick={() => setPropMenu(propMenu === p.id ? null : p.id)}>{propIcon(p.type)} {p.name}{db.sort?.prop === p.id ? (db.sort.dir > 0 ? ' ↑' : ' ↓') : ''}</button>
                    {propMenu === p.id && (
                      <div className="menu prop-menu">
                        {!readOnly && <input value={p.name} autoFocus onChange={(e) => setProp(p.id, { name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') setPropMenu(null) }} />}
                        {!readOnly && (
                          <select value={p.type} onChange={(e) => setProp(p.id, { type: e.target.value as DbProp['type'] })}>
                            {PROP_TYPES.map(([t, label]) => <option key={t} value={t}>{label}</option>)}
                          </select>
                        )}
                        {sortBtn(p.id)}
                        {!readOnly && p.type === 'select' && <button onClick={() => { set({ groupBy: p.id, view: 'board' }); setPropMenu(null) }}>▥ 이 속성으로 보드 보기</button>}
                        {!readOnly && <button className="danger" onClick={() => { dropProp(p.id); setPropMenu(null) }}>🗑 속성 삭제</button>}
                      </div>
                    )}
                  </th>
                ))}
                {!readOnly && <th className="narrow"><button title="속성 추가" aria-label="속성 추가" onClick={addProp}>＋</button></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="name-cell">
                    <input className="val" value={r.title} placeholder="제목 없음" readOnly={readOnly} onChange={(e) => setRow(r.id, { title: e.target.value })} />
                    <button className="open-btn" onClick={() => setOpen(r.id)}>열기</button>
                  </td>
                  {db.props.map((p) => (
                    <td key={p.id}><ValueCell p={p} v={r.values[p.id]} readOnly={readOnly} onChange={(v) => setVal(r.id, p.id, v)} onCreate={(n) => createOption(p.id, n, r.id)} /></td>
                  ))}
                  {!readOnly && <td className="narrow"><button title="행 삭제" aria-label={`${r.title || '제목 없음'} 행 삭제`} onClick={() => dropRow(r.id)}>×</button></td>}
                </tr>
              ))}
            </tbody>
          </table>
          {!readOnly && <button className="db-new" onClick={() => addRow()}>＋ 새 페이지</button>}
        </div>
      )}

      {db.view === 'board' && !group && (
        <p className="muted">보드는 '선택' 속성으로 묶어서 보여 줘요. {!readOnly && <button onClick={() => set({ props: [...db.props, { id: 'status', name: '상태', type: 'select', options: [] }], groupBy: 'status' })}>상태 속성 만들기</button>}</p>
      )}
      {db.view === 'board' && group && (
        <div className="board">
          {[...(group.options ?? []), { id: '', name: `${group.name} 없음`, color: 'default' }].map((o) => {
            const items = rows.filter((r) => (r.values[group.id] ?? '') === o.id)
            if (o.id === '' && !items.length) return null
            return (
              <div
                key={o.id}
                className={`board-col bg-${o.color}`}
                onDragOver={(e) => { if (dragRow) e.preventDefault() }}
                onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (dragRow) setVal(dragRow, group.id, o.id); setDragRow(null) }}
              >
                <div className="col-head"><span className={`chip bg-${o.color}`}>{o.name}</span><small>{items.length}</small></div>
                {items.map((r) => (
                  <div
                    key={r.id}
                    className="card"
                    draggable={!readOnly}
                    onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData('text/plain', r.id); setDragRow(r.id) }}
                    onDragEnd={() => setDragRow(null)}
                    onClick={() => setOpen(r.id)}
                  >
                    <b>{r.title || '제목 없음'}</b>
                    {db.props.filter((p) => p.id !== group.id).map((p) => { const v = showValue(p, r.values[p.id]); return v && <small key={p.id}>{v}</small> })}
                  </div>
                ))}
                {!readOnly && <button className="db-new" onClick={() => setOpen(addRow(o.id ? { [group.id]: o.id } : {}))}>＋ 새 페이지</button>}
              </div>
            )
          })}
          {!readOnly && (
            <input
              className="group-add"
              placeholder="＋ 그룹 추가"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && groupName.trim()) { createOption(group.id, groupName.trim()); setGroupName('') } }}
            />
          )}
        </div>
      )}
      {(db.view === 'list' || db.view === 'gallery') && (
        <div className={db.view === 'list' ? 'db-list' : 'db-gallery'}>
          {rows.map((r) => (
            <div key={r.id} className={db.view === 'list' ? 'db-item' : 'card big'} role="button" tabIndex={0} onClick={() => setOpen(r.id)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(r.id) } }}>
              {db.view === 'gallery' && <div className="preview">{r.note}</div>}
              <b>{db.view === 'list' ? '📄 ' : ''}{r.title || '제목 없음'}</b>
              <span className="chips">{db.props.map((p) => { const v = showValue(p, r.values[p.id]); return v && <small key={p.id}>{v}</small> })}</span>
            </div>
          ))}
          {!readOnly && <button className="db-new" onClick={() => setOpen(addRow())}>＋ 새 페이지</button>}
        </div>
      )}

      {db.view === 'calendar' && (() => {
        const dp = db.props.find((p) => p.type === 'date')
        if (!dp) return <p className="muted">캘린더는 '날짜' 속성이 필요해요. {!readOnly && <button onClick={() => set({ props: [...db.props, { id: uid(), name: '날짜', type: 'date' }] })}>날짜 속성 만들기</button>}</p>
        const y = month.getFullYear(), m = month.getMonth()
        const lead = new Date(y, m, 1).getDay()
        const days = new Date(y, m + 1, 0).getDate()
        const today = new Date()
        const todayIso = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`
        return (
          <div className="cal">
            <div className="cal-head">
              <b>{y}년 {m + 1}월</b>
              <span>
                <button aria-label="이전 달" onClick={() => setMonth(new Date(y, m - 1, 1))}>‹</button>
                <button onClick={() => setMonth(new Date(today.getFullYear(), today.getMonth(), 1))}>오늘</button>
                <button aria-label="다음 달" onClick={() => setMonth(new Date(y, m + 1, 1))}>›</button>
              </span>
            </div>
            <div className="cal-grid">
              {['일', '월', '화', '수', '목', '금', '토'].map((d) => <div key={d} className="cal-dow">{d}</div>)}
              {Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => {
                const d = i - lead + 1
                if (d < 1 || d > days) return <div key={i} className="cal-day off" />
                const iso = `${y}-${pad(m + 1)}-${pad(d)}`
                return (
                  <div
                    key={i}
                    className={`cal-day${iso === todayIso ? ' today' : ''}`}
                    onDragOver={(e) => { if (dragRow) e.preventDefault() }}
                    onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (dragRow) setVal(dragRow, dp.id, iso); setDragRow(null) }}
                  >
                    <div className="cal-num"><span>{d}</span>{!readOnly && <button title="이 날짜에 추가" aria-label={`${d}일에 추가`} onClick={() => setOpen(addRow({ [dp.id]: iso }))}>＋</button>}</div>
                    {rows.filter((r) => r.values[dp.id] === iso).map((r) => (
                      <div key={r.id} className="cal-item" draggable={!readOnly}
                        onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData('text/plain', r.id); setDragRow(r.id) }}
                        onDragEnd={() => setDragRow(null)} onClick={() => setOpen(r.id)}>{r.title || '제목 없음'}</div>
                    ))}
                  </div>
                )
              })}
            </div>
          </div>
        )
      })()}

      {row && (
        <div className="overlay">
          <div className="modal row-modal" ref={rowBox}>
            <div className="modal-head">
              <input className="row-title" autoFocus={!row.title} value={row.title} placeholder="제목 없음" readOnly={readOnly} onChange={(e) => setRow(row.id, { title: e.target.value })} />
              <button onClick={() => setOpen(null)}>닫기</button>
            </div>
            {db.props.map((p) => (
              <div className="prop-line" key={p.id}>
                <span className="muted">{propIcon(p.type)} {p.name}</span>
                <ValueCell p={p} v={row.values[p.id]} readOnly={readOnly} onChange={(v) => setVal(row.id, p.id, v)} onCreate={(n) => createOption(p.id, n, row.id)} />
              </div>
            ))}
            <textarea className="row-note" placeholder="내용을 입력하세요" value={row.note ?? ''} readOnly={readOnly} onChange={(e) => setRow(row.id, { note: e.target.value })} />
            {!readOnly && <button className="danger" onClick={() => { dropRow(row.id); setOpen(null) }}>🗑 삭제</button>}
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- media

/** Images are stored inside the page file, so they are scaled down to at most 1400 px first. */
export async function shrinkImage(file: File): Promise<string> {
  const img = await createImageBitmap(file)
  const k = Math.min(1, 1400 / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k)
  c.height = Math.round(img.height * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.82)
}
const MEDIA_INFO: Record<string, { hint: string; accept?: string }> = {
  image: { hint: '이미지 주소 붙여넣기 (https://…)', accept: 'image/*' },
  video: { hint: '동영상 주소 붙여넣기 (YouTube, Vimeo, mp4 등)', accept: 'video/*' },
  audio: { hint: '오디오 주소 붙여넣기 (https://…)', accept: 'audio/*' },
  file: { hint: '파일 주소 붙여넣기 (https://…)', accept: '*/*' },
  bookmark: { hint: '링크 붙여넣기 (https://…)' },
  embed: { hint: '임베드할 주소 붙여넣기 (https://…)' },
}
const fmtSize = (n?: number) => (!n ? '' : n > 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`)
function videoEmbed(url: string) {
  const yt = /(?:youtube\.com\/(?:watch\?.*v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/.exec(url)
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}`
  const vm = /vimeo\.com\/(\d+)/.exec(url)
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`
  return ''
}

export function Media({ b, patch, readOnly }: Props) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState('')
  const [src, err] = useSrc(b.src)
  const space = useContext(SpaceCtx)
  const info = MEDIA_INFO[b.type]
  if (!b.src) {
    if (readOnly) return null
    const ok = /^https?:\/\//i.test(url.trim())
    const add = () => patch({ src: url.trim(), name: undefined, size: undefined })
    const upload = async (f: File) => {
      setBusy('저장하는 중…')
      try { patch(b.type === 'image' ? { src: await shrinkImage(f) } : await storeFile(f, space)); setBusy('') }
      catch (e) { setBusy(e instanceof Error ? e.message : String(e)) }
    }
    return (
      <div className="embed-form">
        <input placeholder={info.hint} value={url} autoFocus onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && ok) add() }} />
        <button className="primary" disabled={!ok} onClick={add}>추가</button>
        {info.accept && (
          <label className="file-btn">
            파일 선택
            <input type="file" accept={info.accept} hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f) }} />
          </label>
        )}
        {busy && <small className="muted">{busy}</small>}
      </div>
    )
  }
  if (err) return <div className="embed-form"><small className="muted">📎 {b.name ?? '파일'}: {err}</small></div>
  if (!src) return <div className="embed-form"><small className="muted">불러오는 중…</small></div>
  if (b.type === 'image') return <img className="image" src={src} alt={b.name ?? ''} loading="lazy" decoding="async" />
  if (b.type === 'bookmark') return <a className="bookmark" href={src} target="_blank" rel="noopener noreferrer">🔗 {src}</a>
  if (b.type === 'audio') return <audio className="audio" controls src={src} />
  if (b.type === 'file') {
    return <a className="bookmark file" href={src} download={b.name} target="_blank" rel="noopener noreferrer">📎 {b.name ?? src} <small className="muted">{fmtSize(b.size)}</small></a>
  }
  const frame = b.type === 'video' ? videoEmbed(src) : src
  if (b.type === 'video' && !frame) return <video className="video" controls src={src} />
  return <iframe className="video" src={frame} title={b.type} allowFullScreen sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation" />
}

// ---------------------------------------------------------------- small blocks

export function Toc({ blocks }: { blocks: Block[] }) {
  const heads = blocks.filter((x) => /^h[1-4]$/.test(x.type) && x.text)
  if (!heads.length) return <div className="toc muted">제목 블록을 만들면 여기에 목차가 생겨요.</div>
  return (
    <div className="toc">
      {heads.map((h) => (
        <a
          key={h.id}
          style={{ paddingLeft: (Number(h.type[1]) - 1) * 16 }}
          onClick={() => document.querySelector(`[data-block="${h.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          dangerouslySetInnerHTML={{ __html: sanitize(h.text) }}
        />
      ))}
    </div>
  )
}

/** A link to an existing page; shows a picker until one is chosen. */
export function PageLink({ b, patch, pages, readOnly }: Props & { pages: Record<string, Page> }) {
  const [q, setQ] = useState('')
  const target = b.ref ? pages[b.ref] : undefined
  if (b.ref) {
    if (readOnly) return <div className="block page">↗ {target?.title || '페이지'}</div>
    return <a className="block page" href={`#/p/${b.ref}`}>↗ <PageIcon icon={target?.icon} /> {target?.title || '새 페이지'}{target?.deleted ? ' (휴지통)' : ''}</a>
  }
  if (readOnly) return null
  const list = Object.values(pages).filter((p) => !p.deleted && p.kind !== 'section' && p.title.toLowerCase().includes(q.toLowerCase())).slice(0, 8)
  return (
    <div className="embed-form col">
      <input placeholder="연결할 페이지 검색" autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
      {list.map((p) => <button key={p.id} onClick={() => patch({ ref: p.id })}><PageIcon icon={p.icon} /> {p.title || '새 페이지'}</button>)}
    </div>
  )
}

/** `onChange` gets a function of the comments as they are when it runs, so a late "put back" never drops a comment written meanwhile. */
export function Comments(props: { list: Comment[]; author: string; inline?: boolean; onChange: (fn: (list: Comment[]) => Comment[]) => void; onClose: () => void }) {
  // Deleting one comment or resolving all of them can be undone from the toast: they go back in time order.
  const drop = (gone: Comment[], text: string) => {
    const ids = new Set(gone.map((c) => c.id))
    props.onChange((list) => list.filter((c) => !ids.has(c.id)))
    toast(text, () => props.onChange((list) => [...list.filter((c) => !ids.has(c.id)), ...gone].sort((a, b) => a.at - b.at)))
  }
  const [text, setText] = useState('')
  const add = () => {
    if (!text.trim()) return
    const c = { id: uid(), text: text.trim(), by: props.author, at: Date.now() }
    props.onChange((list) => [...list, c])
    setText('')
  }
  const when = (t: number) => new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  return (
    <div className={`comments${props.inline ? ' inline' : ''}`}>
      {props.list.map((c) => (
        <div key={c.id} className="comment">
          <div><b>{c.by}</b> <small className="muted">{when(c.at)}</small><button title="댓글 삭제" aria-label={`${c.by}의 댓글 삭제`} onClick={() => drop([c], '댓글을 지웠어요.')}>×</button></div>
          <p>{c.text}</p>
        </div>
      ))}
      <div className="line">
        <input placeholder="댓글 추가" aria-label="댓글" autoFocus={!props.inline || !props.list.length} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) add(); if (e.key === 'Escape') props.onClose() }} />
        <button className="primary" aria-label="댓글 보내기" disabled={!text.trim()} onClick={add}>↑</button>
      </div>
      {props.list.length > 0 && <button className="resolve" onClick={() => { drop(props.list, `댓글 ${props.list.length}개를 해결로 닫았어요.`); props.onClose() }}>✓ 해결하고 닫기</button>}
    </div>
  )
}
