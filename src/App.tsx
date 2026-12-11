import { useEffect, useRef, useState } from 'react'
import { PageIcon } from './Icon'
import { PAGE_FONTS, pageFontStack } from './prefs'
import { FontsPane, PrefsPane, SettingRow } from './SettingsPanes'
import { setDisplayName, addInvite, isAdmin, listInvites, passwordProblem, removeInvite, resendConfirm, saveConnection, deviceConnection, sendReset, setPassword, signIn, signOut, signUp, unsent } from './auth'
import { FileCtx, SpaceCtx } from './Blocks'
import { Editor, ReadOnlyBlocks } from './Editor'
import { connect, disconnect, fetchShared, fileUrl, invite, linkCode, readLink, repoName, saveRelay, share, sharedFileUrl, publicFileUrl, publish, shareUrl, syncNow, unpublish } from './github'
import { useLayer, usePlace } from './layers'
import { Page, appBase, childrenOf, createPage, createSection, deletePage, deleteSection, duplicatePage, getState, isPage, movePage, readOnly, restorePage, rootsOf, sectionsOf, spaceOf, toast, updatePage, useStore } from './store'

function useHash() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const f = () => setHash(location.hash)
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return hash
}

export function App() {
  const hash = useHash()
  const shared = /^#\/s\/([^/]+)\/([^/]+)\/([0-9a-f]+)$/.exec(hash)
  const auth = useStore((s) => s.auth)
  // An invitation link carries the way into the notes: it is taken out of the address at once and kept only
  // until the person has signed in and used it.
  if (auth !== 'off' && auth !== '' && /^#\/link\/.+/.test(hash)) {
    if (auth !== 'in') sessionStorage.setItem('invite', hash)
    history.replaceState(null, '', location.pathname)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    return null
  }
  if (shared) return <SharedPage owner={shared[1]} repo={shared[2]} shareId={shared[3]} />
  if (auth === '') return null
  if (auth === 'out') return <Login />
  if (auth === 'opening') return <Card title="노트를 불러오는 중…"><p className="muted">잠시만 기다려 주세요.</p></Card>
  if (auth === 'recover') return <NewPassword />
  if (auth === 'setup' && !hash.startsWith('#/link/')) return <Setup />
  if (hash.startsWith('#/link/')) return <LinkDevice code={hash} />
  const m = /^#\/p\/([0-9a-f]+)(?:\?b=([0-9a-f]+))?$/.exec(hash)
  return <Workspace pageId={m?.[1]} blockId={m?.[2]} />
}

function Workspace({ pageId, blockId }: { pageId?: string; blockId?: string }) {
  const loaded = useStore((s) => s.loaded)
  const pages = useStore((s) => s.pages)
  const [panel, setPanel] = useState<'settings' | 'share' | 'search' | 'trash' | 'move' | null>(null)
  const [tab, setTab] = useState<Tab | undefined>()
  const openSettings = (t?: Tab) => { setTab(t); setPanel('settings') }
  const [more, setMore] = useState(false)
  const [navOpen, setNavOpen] = useState(false)
  const [navHidden, setNavHidden] = useState(() => localStorage.getItem('nav-hidden') === '1')
  useEffect(() => localStorage.setItem('nav-hidden', navHidden ? '1' : '0'), [navHidden])
  const page = pageId && pages[pageId] && isPage(pages[pageId]) ? pages[pageId] : undefined

  const me = useStore((s) => s.user?.id)
  const hasShared = useStore((s) => !!s.shared)
  const ro = !!page && readOnly(page, me)
  useEffect(() => {
    if (!loaded || page) return
    // A page that moved to or from the shared pages is found under its new id.
    const gone = pageId ? pages[pageId] : undefined
    if (gone?.movedTo && pages[gone.movedTo] && isPage(pages[gone.movedTo])) { location.replace(`#/p/${gone.movedTo}`); return }
    const first = rootsOf(pages, 'mine', me)[0] ?? childrenOf(pages, null)[0]
    location.hash = `#/p/${first ? first.id : createPage(null)}`
  }, [loaded, page, pages])
  useEffect(() => { setNavOpen(false); setMore(false) }, [pageId])
  useEffect(() => { document.title = page ? `${page.title || '새 페이지'} · CraftNotion` : 'CraftNotion' }, [page?.title])
  /** To the trash, with a way back. */
  const trash = (p: Page) => { deletePage(p.id); toast(`'${p.title || '새 페이지'}'을(를) 휴지통으로 옮겼어요`, () => { restorePage(p.id); location.hash = `#/p/${p.id}` }) }
  // ⌘K / Ctrl+K opens search (the editor takes it first when text is selected, to make a link).
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPanel('search') }
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') { e.preventDefault(); setNavHidden((v) => !v) }
    }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [])

  useLayer(more, () => setMore(false), () => document.querySelector('.topbar .more'))
  usePlace(more, () => document.querySelector<HTMLElement>('.topbar .more .menu'), () => document.querySelector('.topbar .more > button')?.getBoundingClientRect(), 'end')
  useLayer(navOpen, () => setNavOpen(false), () => document.querySelector('.sidebar'))
  const [naming, setNaming] = useState<string | null>(null)
  if (!loaded) return null
  const trail: Page[] = []
  for (let p = page; p && p.kind !== 'section'; p = p.parentId ? pages[p.parentId] : undefined) trail.unshift(p)

  return (
    <div className={`app${navOpen ? ' nav-open' : ''}${navHidden ? ' nav-hidden' : ''}`}>
      <aside className="sidebar">
        <div className="side-head">
          <strong>내 워크스페이스</strong>
          <span>
            <button className="collapse" title="사이드바 접기 ⌘\" aria-label="사이드바 접기" onClick={() => setNavHidden(true)}>«</button>
            <button title="분류 추가" aria-label="분류 추가" onClick={() => setNaming(createSection(''))}>＋</button>
          </span>
        </div>
        <button className="side-btn" onClick={() => setPanel('search')}>🔍 검색 <small>⌘K</small></button>
        <nav>
          {Object.values(pages).some((p) => p.favorite && isPage(p)) && (
            <>
              <div className="side-label">즐겨찾기</div>
              {Object.values(pages).filter((p) => p.favorite && isPage(p)).map((p) => (
                <div key={p.id} className={`row${p.id === pageId ? ' on' : ''}`} style={{ paddingLeft: 12 }}>
                  <a href={`#/p/${p.id}`}><PageIcon icon={p.icon} /> {p.title || '새 페이지'}</a>
                </div>
              ))}
            </>
          )}
          <Section pages={pages} current={pageId} onTrash={trash} items={rootsOf(pages, 'mine', me)} />
          {sectionsOf(pages).map((s) => (
            <Section key={s.id} section={s} pages={pages} current={pageId} onTrash={trash} naming={naming === s.id} setNaming={(on) => setNaming(on ? s.id : null)} />
          ))}
          {hasShared && (
            <>
              <div className="side-label section">
                <span className="name" title="두 사람이 함께 보고 고치는 페이지">공유 페이지</span>
                <button title="공유 페이지에 새 페이지" aria-label="공유 페이지에 새 페이지" onClick={() => (location.hash = `#/p/${createPage(null, 'shared')}`)}>＋</button>
              </div>
              <Tree parentId={null} items={rootsOf(pages, 'shared', me)} pages={pages} current={pageId} depth={0} onTrash={trash} />
              {rootsOf(pages, 'shared', me).length === 0 && <div className="side-empty">페이지가 없어요</div>}
            </>
          )}
          {rootsOf(pages, 'theirs', me).length > 0 && (
            <>
              <div className="side-label section"><span className="name" title="상대가 보기만 허용한 페이지">받은 페이지 · 보기 전용</span></div>
              <Tree parentId={null} items={rootsOf(pages, 'theirs', me)} pages={pages} current={pageId} depth={0} onTrash={trash} />
            </>
          )}
        </nav>
        <button className="side-btn" onClick={() => setPanel('trash')}>🗑 휴지통</button>
        <div className="side-foot">
          <AccountMenu open={openSettings} />
          <button className="side-gear" title="설정" aria-label="설정" onClick={() => openSettings()}>⚙</button>
        </div>
      </aside>
      <div className="scrim" onClick={() => setNavOpen(false)} />
      <main>
        <header className="topbar">
          <button className="nav-toggle" aria-label="사이드바 열기" onClick={() => (innerWidth <= 720 ? setNavOpen(true) : setNavHidden(false))}>☰</button>
          <div className="crumbs">
            {trail.map((p, i) => (
              <span key={p.id}>{i > 0 && ' / '}<a href={`#/p/${p.id}`}><PageIcon icon={p.icon} fallback="" /> {p.title || '새 페이지'}</a></span>
            ))}
          </div>
          {page?.space && <span className="space-chip" title={page.ownerName ? `${page.ownerName}님이 공유` : undefined}>{page.access === 'view' ? (ro ? '보기 전용' : '공유 · 보기만') : '공유 · 함께 편집'}</span>}
          <SyncBadge />
          {page && <button className="primary" onClick={() => setPanel('share')}>공유</button>}
          {page && <button title="즐겨찾기" aria-label="즐겨찾기" onClick={() => updatePage(page.id, (p) => ({ ...p, favorite: !p.favorite }))}>{page.favorite ? '★' : '☆'}</button>}
          {page && (
            <div className="more">
              <button aria-label="페이지 메뉴" onClick={() => setMore(!more)}>⋯</button>
              {more && (
                <div className="menu right" onClick={() => setMore(false)}>
                  {!ro && (
                    <div className="font-tiles" role="radiogroup" aria-label="이 페이지 글꼴" onClick={(e) => e.stopPropagation()}>
                      {PAGE_FONTS.map((f) => (
                        <button key={f.id} role="radio" aria-checked={(page.font ?? '') === f.id} className={(page.font ?? '') === f.id ? 'on' : ''} onClick={() => updatePage(page.id, (p) => ({ ...p, font: f.id || undefined }))}>
                          <b style={{ fontFamily: f.font ? pageFontStack(f.id) : 'var(--doc-font)' }}>Ag</b><small>{f.label}</small>
                        </button>
                      ))}
                    </div>
                  )}
                  <button onClick={() => { navigator.clipboard.writeText(`${appBase()}#/p/${page.id}`); toast('링크를 복사했어요') }}><span>🔗 링크 복사</span></button>
                  <button onClick={() => { const id = duplicatePage(page.id); if (id) location.hash = `#/p/${id}` }}><span>⧉ 복제</span></button>
                  <button onClick={() => navigator.clipboard.writeText([page.title, ...page.blocks.map((x) => x.text.replace(/<[^>]+>/g, ''))].join('\n'))}><span>⎘ 페이지 내용 복사</span></button>
                  {!ro && <button onClick={() => setPanel('move')}><span>↪ 옮기기</span></button>}
                  <button onClick={() => updatePage(page.id, (p) => ({ ...p, wide: !p.wide }))}><span>↔ 전체 너비</span><small>{page.wide ? '켜짐' : '꺼짐'}</small></button>
                  {!ro && <button onClick={() => updatePage(page.id, (p) => ({ ...p, locked: !p.locked }))}><span>🔒 페이지 잠금</span><small>{page.locked ? '켜짐' : '꺼짐'}</small></button>}
                  {!ro && <button className="danger" onClick={() => trash(page)}><span>🗑 휴지통으로 이동</span></button>}
                  <div className="menu-label">글자 수 {page.blocks.reduce((n, x) => n + x.text.replace(/<[^>]+>/g, '').length, 0).toLocaleString()} · 마지막 수정 {new Date(page.updatedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
                </div>
              )}
            </div>
          )}
        </header>
        {page && (
          <SpaceCtx.Provider value={spaceOf(page)}><FileCtx.Provider value={page.space ? sharedFileUrl : fileUrl}>
            <Editor key={page.id} page={ro ? { ...page, locked: true } : page} focusBlock={blockId} />
          </FileCtx.Provider></SpaceCtx.Provider>
        )}
      </main>
      {panel === 'settings' && <Settings start={tab} onClose={() => setPanel(null)} />}
      <Toasts />
      {panel === 'search' && <Search pages={pages} onClose={() => setPanel(null)} />}
      {panel === 'trash' && <Trash pages={pages} onClose={() => setPanel(null)} />}
      {panel === 'move' && page && <Move page={page} pages={pages} onClose={() => setPanel(null)} />}
      {panel === 'share' && page && <Share page={page} onClose={() => setPanel(null)} onSettings={() => openSettings('storage')} />}
    </div>
  )
}

/** The page being dragged in the sidebar. */
let draggedPage = ''

/** One named group of pages in the sidebar. Without `section` it is the first, built-in group. */
function Section(props: { section?: Page; items?: Page[]; pages: Record<string, Page>; current?: string; onTrash: (p: Page) => void; naming?: boolean; setNaming?: (on: boolean) => void }) {
  const { section: s, pages } = props
  const id = s?.id ?? null
  const [over, setOver] = useState(false)
  const name = s ? s.title || '새 분류' : '개인 페이지'
  const done = (text: string) => {
    if (s && text.trim() !== s.title) updatePage(s.id, (p) => ({ ...p, title: text.trim() }))
    props.setNaming?.(false)
  }
  return (
    <>
      <div
        className={`side-label section${over ? ' drop-in' : ''}`}
        onDragOver={(e) => { if (!draggedPage) return; e.preventDefault(); if (!over) setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          const d = pages[draggedPage]
          if (d?.space && d.access !== 'view') toast('함께 편집하는 페이지는 공유 페이지에 있어요. 개인 목록으로 가져오려면 공유 창에서 공유를 꺼 주세요.')
          else if (d) movePage(d.id, id)
          draggedPage = ''; setOver(false)
        }}
      >
        {s && props.naming ? (
          <input
            autoFocus defaultValue={s.title} placeholder="분류 이름" aria-label="분류 이름"
            onFocus={(e) => e.target.select()}
            onBlur={(e) => done(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.value = s.title; e.currentTarget.blur() }
            }}
          />
        ) : (
          <span className="name" title={s ? '두 번 눌러 이름 바꾸기' : undefined} onDoubleClick={() => props.setNaming?.(true)}>{name}</span>
        )}
        {s && !props.naming && (
          <>
            <button className="hover" title="이름 바꾸기" aria-label={`${name} 이름 바꾸기`} onClick={() => props.setNaming?.(true)}>✎</button>
            <button className="hover" title="분류 삭제" aria-label={`${name} 분류 삭제`} onClick={() => {
              const n = childrenOf(pages, s.id).length
              toast(n ? `'${name}' 분류를 삭제했어요. 안의 페이지 ${n}개는 개인 페이지로 옮겼어요.` : `'${name}' 분류를 삭제했어요.`, deleteSection(s.id))
            }}>🗑</button>
          </>
        )}
        <button title={`${name}에 새 페이지`} aria-label={`${name}에 새 페이지`} onClick={() => (location.hash = `#/p/${createPage(id)}`)}>＋</button>
      </div>
      <Tree parentId={id} items={props.items} pages={pages} current={props.current} depth={0} onTrash={props.onTrash} />
      {s && childrenOf(pages, s.id).length === 0 && <div className="side-empty">페이지가 없어요</div>}
    </>
  )
}

function Tree(props: { parentId: string | null; items?: Page[]; pages: Record<string, Page>; current?: string; depth: number; onTrash: (p: Page) => void }) {
  const { pages, current, depth } = props
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const [over, setOver] = useState<{ id: string; zone: 'before' | 'in' | 'after' } | null>(null)
  return (
    <>
      {(props.items ?? childrenOf(pages, props.parentId)).map((p) => {
        const kids = childrenOf(pages, p.id).length > 0
        return (
          <div key={p.id}>
            <div
              className={`row${p.id === current ? ' on' : ''}${over?.id === p.id ? ` drop-${over.zone}` : ''}`}
              style={{ paddingLeft: 8 + depth * 14 }}
              draggable
              onDragStart={(e) => { draggedPage = p.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.title) }}
              onDragEnd={() => { draggedPage = ''; setOver(null) }}
              onDragOver={(e) => {
                if (!draggedPage || draggedPage === p.id) return
                e.preventDefault()
                const r = e.currentTarget.getBoundingClientRect()
                const y = (e.clientY - r.top) / r.height
                const zone = y < 0.3 ? 'before' : y > 0.7 ? 'after' : 'in'
                if (over?.id !== p.id || over.zone !== zone) setOver({ id: p.id, zone })
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => {
                e.preventDefault()
                const d = pages[draggedPage]
                const into = over?.zone === 'in' ? p : p.parentId ? pages[p.parentId] : undefined
                // A page keeps how it is shared when it moves: it can only go next to or into pages shared the same way.
                if (d && over && (spaceOf(d) !== spaceOf(p) || (d.access ?? '') !== (p.access ?? '') || (into && spaceOf(into) !== spaceOf(d)))) toast('공유 상태가 다른 페이지 사이로는 끌어서 옮길 수 없어요. 공유 창에서 바꿔 주세요.')
                else if (d && over) over.zone === 'in' ? movePage(d.id, p.id) : movePage(d.id, p.parentId, { id: p.id, after: over.zone === 'after' })
                draggedPage = ''
                setOver(null)
              }}
            >
              <button className="twisty" tabIndex={kids ? undefined : -1} aria-hidden={kids ? undefined : true} aria-label={kids ? `${p.title || '새 페이지'} ${closed[p.id] ? '펼치기' : '접기'}` : undefined} aria-expanded={kids ? !closed[p.id] : undefined} onClick={() => setClosed({ ...closed, [p.id]: !closed[p.id] })}>
                {kids ? (closed[p.id] ? '▸' : '▾') : '·'}
              </button>
              <a href={`#/p/${p.id}`}><PageIcon icon={p.icon} /> {p.title || '새 페이지'}</a>
              <button
                className="hover"
                title="하위 페이지 추가"
                aria-label={`${p.title || '새 페이지'}에 하위 페이지 추가`}
                onClick={() => {
                  const id = createPage(p.id)
                  updatePage(p.id, (x) => ({ ...x, blocks: [...x.blocks, { id: id + 'b', type: 'page', text: '', ref: id, updatedAt: Date.now() }] }))
                  location.hash = `#/p/${id}`
                }}
              >＋</button>
              {!readOnly(p) && <button className="hover" title="휴지통으로 이동" aria-label={`${p.title || '새 페이지'} 휴지통으로 이동`} onClick={() => props.onTrash(p)}>🗑</button>}
            </div>
            {kids && !closed[p.id] && <Tree parentId={p.id} pages={pages} current={current} depth={depth + 1} onTrash={props.onTrash} />}
          </div>
        )
      })}
    </>
  )
}

function Search({ pages, onClose }: { pages: Record<string, Page>; onClose: () => void }) {
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const strip = (h: string) => h.replace(/<[^>]+>/g, '')
  const hits = Object.values(pages)
    .filter(isPage)
    .map((p) => ({ p, line: needle ? p.blocks.map((b) => strip([b.text, ...(b.rows ?? []).flat(), b.db?.title ?? '', ...(b.db?.rows ?? []).map((r) => r.title), b.name ?? ''].join(' '))).find((t) => t.toLowerCase().includes(needle)) : undefined }))
    .filter(({ p, line }) => !needle || p.title.toLowerCase().includes(needle) || line)
    .sort((a, b) => b.p.updatedAt - a.p.updatedAt)
    .slice(0, 30)
  return (
    <Modal title="검색" onClose={onClose}>
      <input className="search-input" autoFocus placeholder="페이지 제목이나 내용 검색" value={q} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) { location.hash = `#/p/${hits[0].p.id}`; onClose() } }} />
      <div className="results">
        {hits.map(({ p, line }) => (
          <a key={p.id} href={`#/p/${p.id}`} onClick={onClose}>
            <b><PageIcon icon={p.icon} /> {p.title || '새 페이지'}</b>
            {line && <small>{line.slice(0, 80)}</small>}
          </a>
        ))}
        {hits.length === 0 && <p className="muted">결과가 없어요.</p>}
      </div>
    </Modal>
  )
}

/** Picks a new parent for a page. A page can't go under itself or its own sub-pages. */
function Move({ page, pages, onClose }: { page: Page; pages: Record<string, Page>; onClose: () => void }) {
  const under = (p: Page): boolean => p.id === page.id || (!!p.parentId && !!pages[p.parentId] && under(pages[p.parentId]))
  const kept = page.space === 'shared' && page.access !== 'view'
  const list = Object.values(pages).filter((p) => isPage(p) && !under(p) && spaceOf(p) === spaceOf(page) && (p.access ?? '') === (page.access ?? '')).sort((a, b) => a.title.localeCompare(b.title, 'ko'))
  const go = (parentId: string | null) => { updatePage(page.id, (p) => ({ ...p, parentId })); onClose() }
  return (
    <Modal title="옮길 위치 선택" onClose={onClose}>
      <div className="results">
        <a onClick={() => go(null)}><b>{kept ? '👥 공유 페이지' : '🏠 개인 페이지'}</b></a>
        {!kept && sectionsOf(pages).map((s) => <a key={s.id} onClick={() => go(s.id)}><b>🗂 {s.title || '새 분류'}</b></a>)}
        {list.map((p) => <a key={p.id} onClick={() => go(p.id)}><b><PageIcon icon={p.icon} /> {p.title || '새 페이지'}</b></a>)}
      </div>
    </Modal>
  )
}

function Trash({ pages, onClose }: { pages: Record<string, Page>; onClose: () => void }) {
  const gone = Object.values(pages).filter((p) => p.deleted && p.kind !== 'section').sort((a, b) => b.updatedAt - a.updatedAt)
  return (
    <Modal title="휴지통" onClose={onClose}>
      <div className="results">
        {gone.map((p) => (
          <div key={p.id} className="line">
            <span style={{ flex: 1 }}><PageIcon icon={p.icon} /> {p.title || '새 페이지'}</span>
            <button onClick={() => { restorePage(p.id); location.hash = `#/p/${p.id}`; onClose() }}>복원</button>
          </div>
        ))}
        {gone.length === 0 && <p className="muted">휴지통이 비어 있어요.</p>}
      </div>
    </Modal>
  )
}

function SyncBadge() {
  const cfg = useStore((s) => s.cfg)
  const sync = useStore((s) => s.sync)
  const dirty = useStore((s) => s.dirty.length)
  const live = useStore((s) => s.live)
  if (!cfg) return <span className="badge local" title="이 기기에만 저장됨"><i className="sync-dot" /><span className="sync-text">이 기기에만 저장됨</span></span>
  const text = sync.status === 'error' ? `오류: ${sync.message}` : sync.status === 'syncing' ? '동기화 중…' : dirty ? `올릴 변경 ${dirty}개` : '동기화됨'
  const mark = live ? '⚡ ' : ''
  const state = sync.status === 'error' ? 'error' : sync.status === 'syncing' || dirty ? 'pending' : 'ok'
  return <button className={`badge ${state}`} title={`${text} · ${cfg.owner}/${cfg.repo}`} aria-label={text} onClick={() => syncNow()}><i className="sync-dot" /><span className="sync-text">{mark}{text}</span></button>
}

function Toasts() {
  const [list, setList] = useState<{ id: number; text: string; undo?: () => void }[]>([])
  useEffect(() => {
    const f = (e: Event) => {
      const t = { id: Date.now() + Math.random(), ...(e as CustomEvent).detail }
      setList((l) => [...l.slice(-2), t])
      setTimeout(() => setList((l) => l.filter((x) => x.id !== t.id)), 5000)
    }
    window.addEventListener('toast', f)
    return () => window.removeEventListener('toast', f)
  }, [])
  return (
    <div className="toasts" role="status">
      {list.map((t) => (
        <div key={t.id} className="toast">
          {t.text}
          {t.undo && <button onClick={() => { t.undo!(); setList((l) => l.filter((x) => x.id !== t.id)) }}>되돌리기</button>}
        </div>
      ))}
    </div>
  )
}

const KEYS: [string, [string, string][]][] = [
  ['기본', [['⌘Z / ⌘⇧Z', '실행 취소 / 다시 실행'], ['⌘K', '검색 (글자 선택 중에는 링크)'], ['⌘\\', '사이드바 접기·펴기'], ['⌘A', '블록 글자 선택, 한 번 더 누르면 전체 블록'], ['Esc', '현재 블록 선택']]],
  ['블록 만들기', [['/', '블록 종류 메뉴'], ['@', '페이지 멘션, 오늘 날짜'], ['# ## ### ####', '제목 1~4'], ['- 또는 *', '글머리 기호 목록'], ['1.', '번호 목록'], ['[]', '할 일'], ['>', '토글'], ['"', '인용'], ['```', '코드'], ['---', '구분선']]],
  ['서식', [['⌘B / ⌘I / ⌘U', '굵게 / 기울임 / 밑줄'], ['⌘⇧S', '취소선'], ['⌘E', '코드'], ['**글** *글* ~~글~~ `글`', '입력하면서 서식 적용']]],
  ['블록 다루기', [['Tab / ⇧Tab', '들여쓰기 / 내어쓰기'], ['⌘D', '복제'], ['⌘⇧↑ / ⌘⇧↓', '위 / 아래로 옮기기'], ['⌘⇧M', '댓글'], ['⌘⌥0~8', '텍스트, 제목 1~3, 할 일, 글머리, 번호, 토글, 코드로 바꾸기'], ['⇧↑ / ⇧↓', '블록 단위로 선택 넓히기'], ['Backspace / Delete', '선택한 블록 삭제']]],
]
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement | null>(null)
  useLayer(true, onClose, () => box.current)
  return (
    <div className="overlay">
      <div className="modal" role="dialog" aria-label={title} ref={box}>
        <div className="modal-head"><h2>{title}</h2><button aria-label="닫기" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  )
}

function useAction() {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true); setNote('')
    try { setNote((await fn()) || '') } catch (e) { setNote(e instanceof Error ? e.message : String(e)) }
    setBusy(false)
  }
  return { busy, note, run }
}

type Tab = 'account' | 'prefs' | 'fonts' | 'members' | 'storage' | 'sync' | 'keys' | 'about'
// `admin`: only the people who run the workspace see it (the `admins` table; without sign-in, whoever holds the token).
const TABS: { id: Tab; label: string; icon: string; group: string; admin?: true }[] = [
  { id: 'account', label: '내 계정', icon: '👤', group: '계정' },
  { id: 'prefs', label: '환경 설정', icon: '⚙', group: '계정' },
  { id: 'fonts', label: '글꼴', icon: 'Aa', group: '계정' },
  { id: 'storage', label: '저장소', icon: '🗄', group: '워크스페이스' },
  { id: 'members', label: '구성원 초대', icon: '👥', group: '관리자', admin: true },
  { id: 'sync', label: '실시간 동기화', icon: '⚡', group: '관리자', admin: true },
  { id: 'keys', label: '단축키', icon: '⌨', group: '도움말' },
  { id: 'about', label: '앱 정보', icon: 'ⓘ', group: '도움말' },
]

/** The first letter of a name on a coloured circle, the same colour for the same person everywhere. */
function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360
  return <span className="avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.45, background: `hsl(${h} 45% 46%)` }}>{(name.trim()[0] ?? '?').toUpperCase()}</span>
}

/** Whether this person runs the workspace. Asked once per account and remembered while the app is open;
 *  null while still asking. Without sign-in the app has one user, who holds the token: they run it. */
let adminSeen: { id: string; ok: boolean } | null = null
function useAdmin(): boolean | null {
  const auth = useStore((s) => s.auth)
  const id = useStore((s) => s.user?.id)
  const [ok, setOk] = useState<boolean | null>(() => (auth !== 'in' ? true : adminSeen && adminSeen.id === id ? adminSeen.ok : null))
  useEffect(() => {
    if (auth !== 'in' || !id) { setOk(true); return }
    if (adminSeen?.id === id) { setOk(adminSeen.ok); return }
    let on = true
    isAdmin().then((v) => { adminSeen = { id, ok: v }; if (on) setOk(v) }).catch(() => on && setOk(false))
    return () => { on = false }
  }, [auth, id])
  return ok
}
/** "관리자" or "구성원", shown next to the name. */
function RoleTag({ admin }: { admin: boolean | null }) {
  const auth = useStore((s) => s.auth)
  if (auth !== 'in' || admin === null) return null
  return <span className={`tag${admin ? '' : ' plain'}`}>{admin ? '관리자' : '구성원'}</span>
}

function useMe() {
  const user = useStore((s) => s.user)
  const cfg = useStore((s) => s.cfg)
  const auth = useStore((s) => s.auth)
  const name = user?.name || cfg?.login || '나'
  return { user, cfg, auth, name, sub: user?.email || (cfg ? `GitHub ${cfg.login}` : '이 기기에만 저장 중') }
}

const leave = () => {
  if (unsent() && !navigator.onLine && !confirm('아직 올라가지 않은 내용이 있어요. 지금 로그아웃하면 이 기기에만 있는 내용은 사라져요. 계속할까요?')) return
  signOut()
}

/** Bottom of the sidebar: who is using the app, and a menu with settings, inviting and signing out. */
function AccountMenu({ open: openTab }: { open: (tab: Tab) => void }) {
  const me = useMe()
  const admin = useAdmin()
  const [on, setOn] = useState(false)
  useLayer(on, () => setOn(false), () => document.querySelector('.account'))
  usePlace(on, () => document.querySelector<HTMLElement>('.account .menu'), () => document.querySelector('.account > button')?.getBoundingClientRect())
  const go = (t: Tab) => { setOn(false); openTab(t) }
  return (
    <div className="account">
      <button className="account-btn" aria-haspopup="menu" aria-expanded={on} onClick={() => setOn(!on)}>
        <Avatar name={me.name} size={24} />
        <span className="who">{me.name}의 CraftNotion</span>
        <span aria-hidden="true" className="chev">⌃</span>
      </button>
      {on && (
        <div className="menu account-menu" role="menu">
          <div className="am-head"><Avatar name={me.name} size={36} /><div><b>{me.name} <RoleTag admin={admin} /></b><small>{me.sub}</small></div></div>
          <button role="menuitem" onClick={() => go(me.auth === 'in' ? 'account' : 'prefs')}><span>⚙ 설정</span></button>
          {me.cfg && admin && <button role="menuitem" onClick={() => go('members')}><span>👥 구성원 초대</span></button>}
          <button role="menuitem" onClick={() => go('fonts')}><span>Aa 글꼴</span></button>
          <button role="menuitem" onClick={() => go('keys')}><span>⌨ 단축키</span></button>
          {me.auth === 'in' && <><div className="menu-sep" /><button role="menuitem" className="danger" onClick={() => { setOn(false); leave() }}><span>↩ 로그아웃</span></button></>}
        </div>
      )}
    </div>
  )
}

/** Settings in one window: tabs on the left grouped like most apps do (account, workspace, help), the chosen one on
 *  the right. On a phone the tabs are a list and each opens as its own screen with a way back. Sign-out is always
 *  at the bottom of the tabs. */
function Settings({ onClose, start }: { onClose: () => void; start?: Tab }) {
  const me = useMe()
  const admin = useAdmin()
  const narrow = () => innerWidth <= 720
  const tabs = TABS.filter((t) => (t.id === 'account' ? me.auth === 'in' : true) && (!t.admin || admin === true))
  const first = start && tabs.some((t) => t.id === start) ? start : tabs[0].id
  const [tab, setTab] = useState<Tab | null>(start || !narrow() ? first : null)
  const box = useRef<HTMLDivElement | null>(null)
  // On a phone, Esc or the back button goes from a tab back to the list first, then closes.
  useLayer(true, () => (narrow() && tab ? setTab(null) : onClose()), () => box.current)
  useEffect(() => { if (tab && !tabs.some((t) => t.id === tab) && admin !== null) setTab(narrow() ? null : tabs[0].id) }, [admin])
  const cur = tabs.find((t) => t.id === tab)
  const groups = [...new Set(tabs.map((t) => t.group))]
  return (
    <div className="overlay">
      <div className={`settings${tab ? ' has-tab' : ''}`} role="dialog" aria-label="설정" ref={box}>
        <nav className="set-nav" aria-label="설정 메뉴">
          <div className="set-me"><Avatar name={me.name} size={36} /><div><b>{me.name} <RoleTag admin={admin} /></b><small>{me.sub}</small></div><button className="set-nav-close" aria-label="설정 닫기" onClick={onClose}>✕</button></div>
          {groups.map((g) => (
            <div key={g} className="set-nav-group">
              <div className="set-nav-label">{g}{g === '관리자' && <small> · 관리자에게만 보여요</small>}</div>
              {tabs.filter((t) => t.group === g).map((t) => (
                <button key={t.id} className={tab === t.id ? 'on' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
                  <i aria-hidden="true">{t.icon}</i>{t.label}
                </button>
              ))}
            </div>
          ))}
          <div className="set-nav-foot">
            {me.auth === 'in'
              ? <button className="danger" onClick={leave}>↩ 로그아웃</button>
              : <small className="muted">로그인 없이 이 기기에서 쓰는 중이에요</small>}
          </div>
        </nav>
        <section className="set-body">
          <header className="set-head">
            <button className="set-back" aria-label="설정 메뉴로" onClick={() => setTab(null)}>‹</button>
            <h2>{cur?.label ?? '설정'}</h2>
            <button aria-label="닫기" onClick={onClose}>✕</button>
          </header>
          <div className="set-content">
            {tab === 'account' && <AccountPane />}
            {tab === 'prefs' && <PrefsPane toFonts={() => setTab('fonts')} />}
            {tab === 'fonts' && <FontsPane />}
            {tab === 'members' && <MembersPane />}
            {tab === 'storage' && <StoragePane onClose={onClose} admin={admin === true} />}
            {tab === 'sync' && <><p className="muted pane-lead">GitHub 저장은 몇 초에서 몇십 초 걸려요. 실시간 동기화를 켜면 다른 기기에 1초 안에 보여요.</p><RelaySettings /></>}
            {tab === 'keys' && <KeysPane />}
            {tab === 'about' && <AboutPane />}
          </div>
        </section>
      </div>
    </div>
  )
}

function AccountPane() {
  const user = useStore((s) => s.user)
  const admin = useAdmin()
  const [name, setName] = useState(user?.name ?? '')
  const [cur, setCur] = useState('')
  const [p1, setP1] = useState('')
  const [open, setOpen] = useState(false)
  const a = useAction()
  const bad = p1 ? passwordProblem(p1) : ''
  return (
    <>
      <div className="profile">
        <Avatar name={name || user?.name || '?'} size={64} />
        <div><b>{user?.name}</b><small>{user?.email}</small></div>
      </div>
      <h3 className="set-group">프로필</h3>
      <form onSubmit={(e) => { e.preventDefault(); a.run(async () => { await setDisplayName(name); return '이름을 바꿨어요. 다른 기기에도 다음 로그인부터 보여요.' }) }}>
        <SettingRow title="표시 이름" hint="댓글과 공유한 페이지에 보이는 이름이에요. 이미 단 댓글의 이름은 그대로예요.">
          <div className="line"><input aria-label="표시 이름" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /><button className="primary" disabled={a.busy || !name.trim() || name.trim() === user?.name}>저장</button></div>
        </SettingRow>
      </form>
      <SettingRow title="이메일" hint="로그인할 때 쓰는 주소예요."><span className="set-value">{user?.email}</span></SettingRow>
      <SettingRow title="역할" hint={admin ? '구성원을 초대하고, 실시간 동기화 같은 워크스페이스 설정을 바꿀 수 있어요.' : '노트를 쓰고 공유할 수 있어요. 구성원 초대와 워크스페이스 설정은 관리자가 해요.'}>
        <span className="set-value">{admin === null ? '확인 중…' : admin ? '관리자' : '구성원'}</span>
      </SettingRow>
      <h3 className="set-group">보안</h3>
      <SettingRow title="비밀번호" hint="바꾸면 다른 기기에서는 다시 로그인해야 해요.">
        <button onClick={() => setOpen(!open)}>{open ? '취소' : '비밀번호 바꾸기'}</button>
      </SettingRow>
      {open && (
        <form className="set-form" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await setPassword(p1, cur); setCur(''); setP1(''); setOpen(false); return '비밀번호를 바꿨어요. 다른 기기에서는 다시 로그인해야 해요.' }) }}>
          <label className="field">지금 비밀번호<input type="password" autoComplete="current-password" required value={cur} onChange={(e) => setCur(e.target.value)} /></label>
          <label className="field">새 비밀번호 (12자 이상)<input type="password" autoComplete="new-password" required value={p1} onChange={(e) => setP1(e.target.value)} /></label>
          {bad && <p className="muted">{bad}</p>}
          <button className="primary" disabled={a.busy || !!bad || !p1 || !cur}>바꾸기</button>
        </form>
      )}
      <SettingRow title="로그아웃" hint="이 기기에 내려받은 노트와 연결 정보를 지워요. 노트는 저장소에 그대로 있어서 다시 로그인하면 돌아와요.">
        <button className="danger-outline" onClick={leave}>로그아웃</button>
      </SettingRow>
      {a.note && <p className="note" role="status">{a.note}</p>}
    </>
  )
}

function MembersPane() {
  const cfg = useStore((s) => s.cfg)
  const auth = useStore((s) => s.auth)
  const [admin, setAdmin] = useState<boolean | null>(null)
  const [who, setWho] = useState('')
  const [canEdit, setCanEdit] = useState(true)
  const a = useAction()
  useEffect(() => { if (auth === 'in') isAdmin().then(setAdmin).catch(() => setAdmin(false)) }, [auth])
  if (!cfg) return <p className="muted pane-lead">먼저 저장소를 연결해야 구성원을 초대할 수 있어요.</p>
  if (auth !== 'in') return (
    <>
      <p className="muted pane-lead">GitHub 사용자를 이 저장소의 협업자로 추가해요. 초대받은 사람은 자기 토큰으로 <code>{cfg.owner}/{cfg.repo}</code>를 넣어 연결하면 돼요.</p>
      <div className="line">
        <input placeholder="GitHub 사용자 이름" aria-label="GitHub 사용자 이름" value={who} onChange={(e) => setWho(e.target.value)} />
        <label className="check"><input type="checkbox" checked={canEdit} onChange={(e) => setCanEdit(e.target.checked)} /> 편집 허용</label>
        <button className="primary" disabled={a.busy || !who.trim()} onClick={() => a.run(async () => { await invite(who, canEdit); return `${who}님에게 초대를 보냈어요.` })}>초대</button>
      </div>
      {a.note && <p className="note" role="status">{a.note}</p>}
    </>
  )
  if (admin === null) return <p className="muted">확인하는 중…</p>
  if (!admin) return <p className="muted pane-lead">구성원 초대는 워크스페이스를 관리하는 사람만 할 수 있어요. 초대하고 싶은 사람이 있으면 관리하는 사람에게 이메일 주소를 알려 주세요.</p>
  return <Members />
}

function StoragePane({ onClose, admin }: { onClose: () => void; admin: boolean }) {
  const relay = useStore((s) => s.relay)
  const live = useStore((s) => s.live)
  const cfg = useStore((s) => s.cfg)
  const shared = useStore((s) => s.shared)
  const auth = useStore((s) => s.auth)
  const [token, setToken] = useState('')
  const [repo, setRepo] = useState('notes-data')
  const a = useAction()
  if (!cfg) return (
    <>
      <p className="pane-lead">GitHub를 연결하면 내 비공개 저장소에 내용이 저장되고, 다른 기기와 동기화돼요.</p>
      <ol className="muted">
        <li>GitHub → Settings → Developer settings → Personal access tokens에서 토큰을 만들어요. 권한은 <code>repo</code>가 필요해요.</li>
        <li>아래에 토큰과 저장소 이름을 넣어요. 저장소가 없으면 비공개로 새로 만들어요.</li>
        <li>초대받은 워크스페이스는 <code>소유자/저장소</code> 형식으로 넣어요.</li>
      </ol>
      <label className="field">토큰<input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></label>
      <label className="field">저장소<input value={repo} onChange={(e) => setRepo(e.target.value)} /></label>
      <button className="primary" disabled={a.busy || !token || !repo} onClick={() => a.run(async () => { await linkUp({ token: token.trim(), repo }); return '연결했어요.' })}>{a.busy ? '연결 중…' : '연결'}</button>
      <p className="muted">토큰은 이 기기의 브라우저 저장소에만 보관돼요.</p>
      <h3 className="set-group">이미 연결한 기기가 있다면</h3>
      <Scanner busy={a.busy} onRead={(l) => a.run(async () => { await linkUp(l); return '연결했어요.' })} />
      {a.note && <p className="note" role="status">{a.note}</p>}
    </>
  )
  return (
    <>
      <SettingRow title="연결된 저장소" hint={admin ? `GitHub 계정 ${cfg.login}` : '노트가 저장되는 곳이에요. 관리자가 정해요.'}>
        {admin
          ? <a className="set-value link" href={`https://github.com/${cfg.owner}/${cfg.repo}`} target="_blank" rel="noopener">{cfg.owner}/{cfg.repo} ↗</a>
          : <span className="set-value">{cfg.owner}/{cfg.repo}</span>}
      </SettingRow>
      {!admin && <SettingRow title="실시간 동기화" hint="관리자가 켜고 꺼요."><span className="set-value">{relay ? (live ? '⚡ 연결됨' : '연결 중이거나 끊김') : '꺼짐'}</span></SettingRow>}
      {shared && <SettingRow title="폴더" hint="이 기기는 이 두 곳만 내려받아요."><span className="set-value">내 페이지 <code>{cfg.dir || '맨 위'}</code> · 공유 <code>common</code></span></SettingRow>}
      <SettingRow title="동기화" hint={<SyncBadge />}>
        <button disabled={a.busy} onClick={() => a.run(async () => { await syncNow(); return '저장소와 맞췄어요.' })}>{a.busy ? '맞추는 중…' : '지금 동기화'}</button>
      </SettingRow>
      {auth !== 'in' && <>
        <h3 className="set-group">다른 기기 연결</h3>
        <p className="muted">다른 기기의 CraftNotion에서 설정 → 저장소 → 'QR 코드로 연결'을 눌러 이 코드를 찍으면 토큰을 다시 넣지 않아도 돼요.</p>
        <QrCode text={linkCode(cfg)} />
        <h3 className="set-group">연결 끊기</h3>
        <SettingRow title="이 기기에서 연결 끊기" hint="저장소의 노트는 그대로 남아요."><button className="danger-outline" onClick={() => { disconnect(); onClose() }}>연결 끊기</button></SettingRow>
      </>}
      {auth === 'in' && <p className="muted">로그인해서 쓰는 동안에는 저장소 연결이 계정에 묶여 있어요. 다른 기기에서는 같은 계정으로 로그인만 하면 돼요.</p>}
      {a.note && <p className="note" role="status">{a.note}</p>}
    </>
  )
}

function KeysPane() {
  return (
    <>
      <p className="muted pane-lead">Windows에서는 ⌘ 대신 Ctrl, ⌥ 대신 Alt를 눌러요.</p>
      {KEYS.map(([group, rows]) => (
        <div key={group}>
          <h3 className="set-group">{group}</h3>
          {rows.map(([k, what]) => <div key={k} className="key-row"><kbd>{k}</kbd><span>{what}</span></div>)}
        </div>
      ))}
    </>
  )
}

function AboutPane() {
  const build = document.querySelector<HTMLScriptElement>('script[type=module][src*="assets/"]')?.getAttribute('src')?.match(/index-([\w-]+)\.js/)?.[1]
  const where = /^https?:$/.test(location.protocol) ? (matchMedia('(display-mode: standalone)').matches ? '설치한 웹 앱' : '웹 브라우저') : '설치한 앱'
  return (
    <>
      <div className="profile"><span className="app-mark" aria-hidden="true">CN</span><div><b>CraftNotion</b><small>가족이 함께 쓰는 노트</small></div></div>
      <SettingRow title="지금 쓰는 곳"><span className="set-value">{where}</span></SettingRow>
      <SettingRow title="빌드" hint="문제를 알릴 때 함께 알려 주세요."><span className="set-value"><code>{build ?? '개발용'}</code></span></SettingRow>
      <SettingRow title="새 버전" hint="웹과 웹 앱은 다시 열 때 저절로 새 버전으로 바뀌어요. 지금 바로 받으려면 눌러요.">
        <button onClick={() => location.reload()}>새로 불러오기</button>
      </SettingRow>
    </>
  )
}

function RelaySettings() {
  const relay = useStore((s) => s.relay)
  const live = useStore((s) => s.live)
  const [url, setUrl] = useState('')
  const [key, setKey] = useState('')
  const a = useAction()
  if (relay) return (
    <>
      <p>{live ? '⚡ 실시간으로 연결돼 있어요.' : '연결하는 중이거나 끊겨 있어요. 끊겨 있는 동안에는 GitHub로만 동기화돼요.'} <span className="muted">({relay.url.replace(/^https:\/\//, '')})</span></p>
      <p className="muted">이 설정은 워크스페이스 저장소에 함께 저장돼서, 다른 기기에는 자동으로 적용돼요. 주고받는 내용은 기기에서 암호화돼요.</p>
      <button disabled={a.busy} onClick={() => a.run(async () => { await saveRelay(null); return '실시간 동기화를 껐어요.' })}>실시간 동기화 끄기</button>
      {a.note && <p className="note">{a.note}</p>}
    </>
  )
  const ok = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url.trim()) && key.trim().length > 20
  return (
    <>
      <p className="muted">Supabase 프로젝트를 연결하면 다른 기기에 1초 안에 반영돼요. 한 기기에서만 넣으면 돼요.</p>
      <label className="field">Project URL<input placeholder="https://xxxx.supabase.co" value={url} onChange={(e) => setUrl(e.target.value)} /></label>
      <label className="field">Publishable key (또는 anon key)<input autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></label>
      <button className="primary" disabled={a.busy || !ok} onClick={() => a.run(async () => {
        const { newSecret } = await import('./relay')
        await saveRelay({ url: url.trim().replace(/\/$/, ''), key: key.trim(), secret: newSecret() })
        return '저장했어요. 곧 연결돼요.'
      })}>실시간 동기화 켜기</button>
      {a.note && <p className="note">{a.note}</p>}
    </>
  )
}

/** Shows the connection code only while asked for, and hides it again after a minute. */
function QrCode({ text }: { text: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (!src) return
    const t = setTimeout(() => setSrc(''), 60000)
    return () => clearTimeout(t)
  }, [src])
  if (!src) return <button onClick={async () => setSrc(await (await import('qrcode')).toDataURL(text, { margin: 2, width: 560, errorCorrectionLevel: 'L' }))}>QR 코드 보기</button>
  return (
    <div className="qr">
      <img src={src} alt="연결용 QR 코드" />
      <p className="muted">⚠ 이 코드에는 GitHub 토큰이 들어 있어요. 화면을 캡처하거나 다른 사람에게 보여 주지 마세요. 1분 뒤 자동으로 가려져요.</p>
      <button onClick={() => setSrc('')}>가리기</button>
    </div>
  )
}

/** Reads a connection code with the camera. */
function Scanner({ busy, onRead }: { busy: boolean; onRead: (l: { token: string; repo: string }) => void }) {
  const [on, setOn] = useState(false)
  const [err, setErr] = useState('')
  const video = useRef<HTMLVideoElement | null>(null)
  useEffect(() => {
    if (!on) return
    let stop = false
    let stream: MediaStream | undefined
    let timer = 0
    ;(async () => {
      try {
        const [{ default: jsQR }] = await Promise.all([import('jsqr')])
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        if (stop) return stream.getTracks().forEach((t) => t.stop())
        const v = video.current!
        v.srcObject = stream
        await v.play()
        const canvas = document.createElement('canvas')
        const look = () => {
          if (stop) return
          if (v.videoWidth) {
            const k = Math.min(1, 720 / v.videoWidth)
            canvas.width = v.videoWidth * k
            canvas.height = v.videoHeight * k
            const g = canvas.getContext('2d', { willReadFrequently: true })!
            g.drawImage(v, 0, 0, canvas.width, canvas.height)
            const found = jsQR(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
            const link = found && readLink(found.data)
            if (link) { setOn(false); return onRead(link) }
          }
          timer = window.setTimeout(look, 200)
        }
        look()
      } catch { setErr('카메라를 열지 못했어요. 카메라 권한을 허용했는지 확인해 주세요.'); setOn(false) }
    })()
    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()) }
  }, [on])
  return (
    <div className="qr">
      {on ? <video ref={video} playsInline muted /> : <button disabled={busy} onClick={() => { setErr(''); setOn(true) }}>📷 QR 코드로 연결</button>}
      {on && <button onClick={() => setOn(false)}>취소</button>}
      {!on && <p className="muted">연결된 기기의 설정 → 다른 기기 연결 → 'QR 코드 보기'를 찍어요.</p>}
      {err && <p className="note">{err}</p>}
    </div>
  )
}

/** Opened from a connection code read by the phone's own camera app. */
/** Connects this device. With sign-in on, the connection is also kept (encrypted) for the person's other devices. */
const linkUp = (l: { token: string; repo: string }) => {
  const s = getState()
  return s.auth === 'off' ? connect(l.token, l.repo) : saveConnection(l.token, l.repo, s.user?.name ?? '')
}

/** Sign-in screens: on a wide window the left half shows what the app is, as a small page on ruled notebook paper. */
function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="auth-screen">
      <aside className="auth-aside" aria-hidden="true">
        <div className="wordmark">CraftNotion</div>
        <p className="tagline">가족이 함께 쓰는 노트.<br />기록은 우리 GitHub 저장소에 남아요.</p>
        <div className="sheet">
          <div className="sheet-title">토요일 계획</div>
          <div className="sheet-row"><i className="box on" />장보기 목록 정리</div>
          <div className="sheet-row"><i className="box" />할머니 댁 가는 시간 정하기</div>
          <div className="sheet-row"><i className="dot" />오후 3시 분리수거</div>
        </div>
      </aside>
      <main className="auth-panel">
        <div className="auth-box">
          <div className="auth-brand">CraftNotion</div>
          <h2>{title}</h2>
          {children}
        </div>
      </main>
    </div>
  )
}

function SignUp({ back }: { back: () => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [p1, setP1] = useState('')
  const [p2, setP2] = useState('')
  const [sent, setSent] = useState(false)
  const a = useAction()
  const bad = p1 ? passwordProblem(p1) || (p2 && p1 !== p2 ? '두 칸이 서로 달라요.' : '') : ''
  if (sent) return (
    <Card title="메일을 확인해 주세요">
      <p><b>{email}</b>로 확인 메일을 보냈어요. 메일 안의 링크를 누르면 가입이 끝나고, 그다음 로그인할 수 있어요.</p>
      <p className="muted">몇 분이 지나도 오지 않으면 스팸함을 보거나 다시 받아 보세요. 이미 가입된 주소라면 메일이 가지 않아요.</p>
      <div className="line">
        <button disabled={a.busy} onClick={() => a.run(async () => { await resendConfirm(email); return '다시 보냈어요.' })}>메일 다시 받기</button>
        <button className="link" onClick={back}>로그인으로 돌아가기</button>
      </div>
      {a.note && <p className="note" role="alert">{a.note}</p>}
    </Card>
  )
  return (
    <Card title="가입">
      <p className="muted">초대받은 이메일 주소로만 가입할 수 있어요.</p>
      <form onSubmit={(e) => { e.preventDefault(); a.run(async () => { await signUp(email, p1, name); setSent(true) }) }}>
        <label className="field">이름<input autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">이메일<input type="email" spellCheck={false} autoComplete="username" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="field">비밀번호 (12자 이상)<input type="password" autoComplete="new-password" required value={p1} onChange={(e) => setP1(e.target.value)} /></label>
        <label className="field">비밀번호 한 번 더<input type="password" autoComplete="new-password" required value={p2} onChange={(e) => setP2(e.target.value)} /></label>
        {bad && <p className="muted">{bad}</p>}
        <div className="line">
          <button className="primary" disabled={a.busy || !!bad || !p1 || p1 !== p2}>{a.busy ? '보내는 중…' : '가입하기'}</button>
          <button type="button" className="link" onClick={back}>이미 계정이 있어요</button>
        </div>
      </form>
      {a.note && <p className="note" role="alert">{a.note}</p>}
    </Card>
  )
}

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPw] = useState('')
  const [forgot, setForgot] = useState(false)
  const [joining, setJoining] = useState(() => !!sessionStorage.getItem('invite') && !sessionStorage.getItem('auth-note'))
  const [hello] = useState(() => { const t = sessionStorage.getItem('auth-note'); sessionStorage.removeItem('auth-note'); return t })
  const a = useAction()
  if (joining) return <SignUp back={() => setJoining(false)} />
  return (
    <Card title={forgot ? '비밀번호 재설정' : '로그인'}>
      <form onSubmit={(e) => {
        e.preventDefault()
        a.run(async () => {
          if (!forgot) return signIn(email, password)
          await sendReset(email)
          return '가입된 주소라면 재설정 메일을 보냈어요. 메일의 링크를 이 기기에서 열어 주세요.'
        })
      }}>
        <label className="field">이메일<input type="email" spellCheck={false} autoComplete="username" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        {!forgot && <label className="field">비밀번호<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPw(e.target.value)} /></label>}
        <div className="line">
          <button className="primary" disabled={a.busy}>{a.busy ? '확인 중…' : forgot ? '재설정 메일 받기' : '로그인'}</button>
          <button type="button" className="link" onClick={() => setForgot(!forgot)}>{forgot ? '로그인으로 돌아가기' : '비밀번호를 잊었어요'}</button>
          {!forgot && <button type="button" className="link" onClick={() => setJoining(true)}>가입하기</button>}
        </div>
      </form>
      {(a.note || hello) && <p className="note" role="alert">{a.note || hello}</p>}
    </Card>
  )
}

function NewPassword() {
  const [p1, setP1] = useState('')
  const [p2, setP2] = useState('')
  const a = useAction()
  const bad = p1 ? passwordProblem(p1) || (p2 && p1 !== p2 ? '두 칸이 서로 달라요.' : '') : ''
  return (
    <Card title="새 비밀번호 정하기">
      <form onSubmit={(e) => { e.preventDefault(); a.run(() => setPassword(p1)) }}>
        <label className="field">새 비밀번호<input type="password" autoComplete="new-password" required value={p1} onChange={(e) => setP1(e.target.value)} /></label>
        <label className="field">한 번 더<input type="password" autoComplete="new-password" required value={p2} onChange={(e) => setP2(e.target.value)} /></label>
        {bad && <p className="muted">{bad}</p>}
        <button className="primary" disabled={a.busy || !!bad || p1 !== p2 || !p1}>바꾸기</button>
      </form>
      <p className="muted">메일로 재설정하면 저장해 둔 연결 정보(GitHub 토큰)는 예전 비밀번호로 잠겨 있어서 다시 넣어야 해요.</p>
      {a.note && <p className="note" role="alert">{a.note}</p>}
    </Card>
  )
}

/** First sign-in: how this person reaches their notes. */
function Setup() {
  const user = useStore((s) => s.user)
  const [here] = useState(deviceConnection)
  const [name, setName] = useState(user?.name ?? '')
  const [token, setToken] = useState('')
  const [repo, setRepo] = useState(here?.repo ?? 'notes-data')
  const [root, setRoot] = useState(!!here)
  const [code, setCode] = useState(() => (here ? '' : sessionStorage.getItem('invite') ?? ''))
  const a = useAction()
  const invite = code.trim() ? readLink(code.trim()) : null
  const [manual, setManual] = useState(false)
  // Invited: the link says where the notes are; nothing else to fill in.
  if (!here && !manual) return (
    <Card title="초대 링크로 연결">
      <p className="muted"><b>{user?.email}</b>로 로그인했어요. 초대한 사람에게 받은 초대 링크를 붙여 넣으면 연결돼요. 한 번만 하면 되고, 다음부터는 로그인만 하면 돼요.</p>
      <label className="field">표시 이름<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field">초대 링크<input type="password" autoComplete="off" placeholder="받은 링크를 통째로 붙여 넣기" value={code} onChange={(e) => setCode(e.target.value)} /></label>
      {code.trim() && !invite && <p className="muted">초대 링크를 읽지 못했어요. 처음부터 끝까지 복사했는지 확인해 주세요.</p>}
      {invite && <p className="muted"><b>{invite.repo}</b>에 연결해요.</p>}
      <div className="line">
        <button className="primary" disabled={a.busy || !invite} onClick={() => a.run(async () => { await saveConnection(invite!.token, invite!.repo, name, false); sessionStorage.removeItem('invite') })}>{a.busy ? '연결 중…' : '연결'}</button>
        <button className="link" onClick={() => setManual(true)}>토큰을 직접 넣을게요</button>
        <button className="link" onClick={() => signOut()}>로그아웃</button>
      </div>
      {a.note && <p className="note" role="alert">{a.note}</p>}
    </Card>
  )
  return (
    <Card title="연결 설정">
      <p className="muted"><b>{user?.email}</b>로 로그인했어요. 노트가 저장되는 GitHub 저장소를 한 번만 연결하면, 다음부터는 어느 기기에서든 로그인만 하면 돼요. 연결 정보는 내 비밀번호로 잠근 채 보관돼요.</p>
      <label className="field">표시 이름<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field">GitHub 토큰<input type="password" autoComplete="off" placeholder={here ? '이 기기의 토큰을 그대로 쓰려면 비워 두기' : ''} value={token} onChange={(e) => setToken(e.target.value)} /></label>
      <label className="field">저장소<input placeholder="예: notes-data 또는 소유자/저장소" value={repo} onChange={(e) => setRepo(e.target.value)} /></label>
      <label className="check"><input type="checkbox" checked={root} onChange={(e) => setRoot(e.target.checked)} /> 이 저장소에 이미 있는 노트는 내 노트예요</label>
      <p className="muted">{root ? '지금까지 쓰던 노트가 내 개인 페이지가 돼요. 한 사람만 고를 수 있어요.' : '내 개인 페이지를 둘 새 폴더가 만들어져요. 이미 있는 노트는 보이지 않아요.'}</p>
      <div className="line">
        <button className="primary" disabled={a.busy || !(token || here) || !repo} onClick={() => a.run(() => saveConnection(token || here!.token, repo, name, root))}>{a.busy ? '연결 중…' : '연결'}</button>
        <button className="link" onClick={() => signOut()}>로그아웃</button>
      </div>
      {a.note && <p className="note" role="alert">{a.note}</p>}
    </Card>
  )
}

/** For the people who run the workspace: who may sign up, and the link that lets a new member in. */
function Members() {
  const cfg = useStore((s) => s.cfg)
  const [admin, setAdmin] = useState(false)
  const [list, setList] = useState<string[]>([])
  const [email, setEmail] = useState('')
  const [show, setShow] = useState(false)
  const a = useAction()
  const load = () => listInvites().then(setList)
  useEffect(() => { isAdmin().then((ok) => { setAdmin(ok); if (ok) load().catch(() => {}) }).catch(() => {}) }, [])
  if (!admin || !cfg) return null
  return (
    <>
      <h3>구성원 초대</h3>
      <p className="muted">① 아래에 초대할 사람의 이메일을 넣어요. 명단에 있는 주소만 가입할 수 있어요. ② 초대 링크를 그 사람에게만 전해요. 그 사람은 가입하고 메일 확인을 마친 뒤 링크를 붙여 넣으면 돼요.</p>
      <form className="line" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await addInvite(email); setEmail(''); await load(); return '명단에 넣었어요.' }) }}>
        <input type="email" spellCheck={false} placeholder="초대할 이메일" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="primary" disabled={a.busy || !email.trim()}>추가</button>
      </form>
      {list.map((m) => (
        <div key={m} className="line"><span style={{ flex: 1 }}>{m}</span><button disabled={a.busy} onClick={() => a.run(async () => { await removeInvite(m); await load() })}>빼기</button></div>
      ))}
      <div className="line">
        <button onClick={() => setShow(!show)}>{show ? '초대 링크 숨기기' : '초대 링크 보기'}</button>
        <button onClick={() => { navigator.clipboard.writeText(linkCode(cfg)); toast('초대 링크를 복사했어요') }}>초대 링크 복사</button>
      </div>
      {show && <QrCode text={linkCode(cfg)} />}
      <p className="muted">초대 링크에는 저장소를 여는 토큰이 들어 있어요. 믿는 사람에게만, 한 사람씩 직접 전해 주세요. 명단에서 빼도 이미 가입한 사람은 그대로 쓸 수 있어요. 내보내려면 Supabase에서 계정을 지우고 GitHub 토큰을 새로 만들어야 해요.</p>
      {a.note && <p className="note" role="alert">{a.note}</p>}
    </>
  )
}

function LinkDevice({ code }: { code: string }) {
  const [link] = useState(() => readLink(code))
  const a = useAction()
  // The token must not stay in the address bar or the history.
  useEffect(() => { history.replaceState(null, '', location.pathname + '#/link/') }, [])
  const home = () => { location.hash = '#/' }
  return (
    <Modal title="이 기기 연결" onClose={home}>
      {link ? (
        <>
          <p><b>{link.repo}</b> 워크스페이스에 이 기기를 연결할까요?</p>
          <p className="muted">내가 직접 띄운 QR 코드를 찍은 경우에만 연결하세요. 홈 화면에 추가한 앱은 저장소가 따로라서, 그 앱의 설정에서 'QR 코드로 연결'을 써야 해요.</p>
          <div className="line">
            <button className="primary" disabled={a.busy} onClick={() => a.run(async () => { await linkUp(link); home(); return '연결했어요.' })}>{a.busy ? '연결 중…' : '연결'}</button>
            <button onClick={home}>취소</button>
          </div>
        </>
      ) : <p>연결 코드를 읽지 못했어요. QR 코드를 다시 띄워서 찍어 주세요.</p>}
      {a.note && <p className="note">{a.note}</p>}
    </Modal>
  )
}

function Share({ page, onClose, onSettings }: { page: Page; onClose: () => void; onSettings: () => void }) {
  const cfg = useStore((s) => s.cfg)
  const a = useAction()
  const url = cfg && page.shareId ? shareUrl(cfg, page.shareId) : ''
  const hasShared = useStore((s) => !!s.shared)
  const me = useStore((s) => s.user?.id)
  if (!cfg) return (
    <Modal title="공유" onClose={onClose}>
      <p>공유하려면 먼저 GitHub 저장소를 연결해야 해요. 연결하면 이 페이지를 구성원과 나누거나 링크로 공개할 수 있어요.</p>
      <div className="line"><button className="primary" onClick={onSettings}>GitHub 연결하기</button></div>
    </Modal>
  )
  const now = !page.space ? 'none' : page.access === 'view' ? 'view' : 'edit'
  const mine = !page.owner || !me || page.owner === me
  const set = (to: 'none' | 'view' | 'edit') => a.run(async () => {
    const id = await share(page.id, to)
    if (id !== page.id) location.replace(`#/p/${id}`)
    return to === 'none' ? '이제 나만 볼 수 있어요.' : to === 'view' ? '구성원이 볼 수 있어요. 고칠 수는 없어요.' : '공유 페이지로 옮겼어요. 이제 구성원 모두 고칠 수 있어요.'
  })
  return (
    <Modal title="공유" onClose={onClose}>
      <h3>구성원과 공유</h3>
      {!hasShared ? <p className="muted">로그인을 켜면 쓸 수 있어요.</p> : !mine ? (
        <p className="muted">{page.ownerName || '상대'}님이 공유한 페이지예요 ({now === 'view' ? '보기만' : '함께 편집'}). 공유 방식은 공유한 사람이 바꿀 수 있어요.</p>
      ) : (
        <>
          <div className="choices" role="radiogroup" aria-label="공유 방식">
            {([['none', '공유 안 함', '나만 보는 개인 페이지'], ['view', '보기만 허용', '구성원 모두가 읽을 수 있고, 내 목록에 그대로 있어요'], ['edit', '편집 허용', '공유 페이지로 옮겨 모두 함께 고쳐요']] as const).map(([v, t, d]) => (
              <button key={v} role="radio" aria-checked={now === v} className={now === v ? 'on' : ''} disabled={a.busy || now === v} onClick={() => set(v)}><b>{t}</b><small>{d}</small></button>
            ))}
          </div>
          <p className="muted">하위 페이지와 첨부 파일도 함께 따라가요. 큰 첨부 파일이 있으면 옮겨지는 데 시간이 걸려요.</p>
        </>
      )}
      <h3>링크가 있는 누구나 보기</h3>
      <p className="muted">이 페이지의 읽기 전용 사본을 공개 저장소 <code>{cfg.login}/{cfg.publicRepo}</code>에 올려요. 공개 저장소라서 링크를 몰라도 저장소를 뒤지면 찾을 수 있어요. 페이지를 고친 뒤에는 다시 내보내야 반영돼요.</p>
      {url && <div className="line"><input readOnly value={url} onFocus={(e) => e.target.select()} /><button onClick={() => navigator.clipboard.writeText(url)}>복사</button></div>}
      <div className="line">
        <button className="primary" disabled={a.busy} onClick={() => a.run(async () => {
          const r = await publish(page)
          updatePage(page.id, (p) => ({ ...p, shareId: r.shareId }))
          return '공개 사본을 올렸어요. 반영까지 몇 분 걸릴 수 있어요.'
        })}>{page.shareId ? '다시 내보내기' : '링크 만들기'}</button>
        {page.shareId && <button disabled={a.busy} onClick={() => a.run(async () => {
          await unpublish(page.shareId!)
          updatePage(page.id, (p) => ({ ...p, shareId: undefined }))
          return '공유를 껐어요.'
        })}>공유 끄기</button>}
      </div>
      <h3>초대받은 사용자</h3>
      <p className="muted">특정 사람과 함께 쓰려면 설정의 '사용자 초대'를 쓰세요. 워크스페이스 전체가 공유돼요.</p>
      {a.note && <p className="note">{a.note}</p>}
    </Modal>
  )
}

function SharedPage(props: { owner: string; repo: string; shareId: string }) {
  const [page, setPage] = useState<Awaited<ReturnType<typeof fetchShared>> | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    fetchShared(props.owner, props.repo, props.shareId).then(setPage, (e) => setError(e.message))
  }, [props.owner, props.repo, props.shareId])
  if (error) return <div className="shared"><div className="doc"><p>{error}</p></div></div>
  if (!page) return <div className="shared"><div className="doc"><p className="muted">불러오는 중…</p></div></div>
  return (
    <div className="shared editor">
      {page.cover && <div className={`cover ${page.cover}`} />}
      <div className="doc">
      <p className="muted">읽기 전용 공유 페이지</p>
      <h1 className="title"><PageIcon icon={page.icon} fallback="" /> {page.title || '새 페이지'}</h1>
      <FileCtx.Provider value={publicFileUrl(props.owner, props.repo)}><ReadOnlyBlocks blocks={page.blocks} /></FileCtx.Provider>
      </div>
    </div>
  )
}
