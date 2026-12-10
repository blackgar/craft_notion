import { useEffect, useState } from 'react'
import { BlockView, Editor, numbering } from './Editor'
import { connect, disconnect, fetchShared, invite, publish, shareUrl, syncNow, unpublish } from './github'
import { Page, childrenOf, createPage, deletePage, updatePage, useStore } from './store'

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
  if (shared) return <SharedPage owner={shared[1]} repo={shared[2]} shareId={shared[3]} />
  return <Workspace pageId={/^#\/p\/([0-9a-f]+)$/.exec(hash)?.[1]} />
}

function Workspace({ pageId }: { pageId?: string }) {
  const loaded = useStore((s) => s.loaded)
  const pages = useStore((s) => s.pages)
  const [panel, setPanel] = useState<'settings' | 'share' | null>(null)
  const [navOpen, setNavOpen] = useState(false)
  const page = pageId && pages[pageId] && !pages[pageId].deleted ? pages[pageId] : undefined

  useEffect(() => {
    if (!loaded || page) return
    const first = childrenOf(pages, null)[0]
    location.hash = `#/p/${first ? first.id : createPage(null)}`
  }, [loaded, page, pages])
  useEffect(() => setNavOpen(false), [pageId])

  if (!loaded) return null
  const trail: Page[] = []
  for (let p = page; p; p = p.parentId ? pages[p.parentId] : undefined) trail.unshift(p)

  return (
    <div className={`app${navOpen ? ' nav-open' : ''}`}>
      <aside className="sidebar">
        <div className="side-head">
          <strong>내 워크스페이스</strong>
          <button title="새 페이지" onClick={() => (location.hash = `#/p/${createPage(null)}`)}>＋</button>
        </div>
        <nav><Tree parentId={null} pages={pages} current={pageId} depth={0} /></nav>
        <div className="side-foot">
          <span />
          <button onClick={() => setPanel('settings')}>⚙ 설정</button>
        </div>
      </aside>
      <div className="scrim" onClick={() => setNavOpen(false)} />
      <main>
        <header className="topbar">
          <button className="nav-toggle" aria-label="메뉴" onClick={() => setNavOpen(true)}>☰</button>
          <div className="crumbs">
            {trail.map((p, i) => (
              <span key={p.id}>{i > 0 && ' / '}<a href={`#/p/${p.id}`}>{p.title || '제목 없음'}</a></span>
            ))}
          </div>
          <SyncBadge />
          {page && <button className="primary" onClick={() => setPanel('share')}>공유</button>}
        </header>
        {page && <Editor key={page.id} page={page} />}
      </main>
      {panel === 'settings' && <Settings onClose={() => setPanel(null)} />}
      {panel === 'share' && page && <Share page={page} onClose={() => setPanel(null)} />}
    </div>
  )
}

function Tree(props: { parentId: string | null; pages: Record<string, Page>; current?: string; depth: number }) {
  const { pages, current, depth } = props
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  return (
    <>
      {childrenOf(pages, props.parentId).map((p) => {
        const kids = childrenOf(pages, p.id).length > 0
        return (
          <div key={p.id}>
            <div className={`row${p.id === current ? ' on' : ''}`} style={{ paddingLeft: 8 + depth * 14 }}>
              <button className="twisty" onClick={() => setClosed({ ...closed, [p.id]: !closed[p.id] })}>
                {kids ? (closed[p.id] ? '▸' : '▾') : '·'}
              </button>
              <a href={`#/p/${p.id}`}>{p.title || '제목 없음'}</a>
              <button
                className="hover"
                title="하위 페이지 추가"
                onClick={() => {
                  const id = createPage(p.id)
                  updatePage(p.id, (x) => ({ ...x, blocks: [...x.blocks, { id: id + 'b', type: 'page', text: '', ref: id, updatedAt: Date.now() }] }))
                  location.hash = `#/p/${id}`
                }}
              >＋</button>
              <button className="hover" title="삭제" onClick={() => { if (confirm(`'${p.title || '제목 없음'}' 페이지를 삭제할까요?`)) deletePage(p.id) }}>🗑</button>
            </div>
            {kids && !closed[p.id] && <Tree parentId={p.id} pages={pages} current={current} depth={depth + 1} />}
          </div>
        )
      })}
    </>
  )
}

function SyncBadge() {
  const cfg = useStore((s) => s.cfg)
  const sync = useStore((s) => s.sync)
  const dirty = useStore((s) => s.dirty.length)
  if (!cfg) return <span className="badge">이 기기에만 저장됨</span>
  const text = sync.status === 'error' ? `오류: ${sync.message}` : sync.status === 'syncing' ? '동기화 중…' : dirty ? `올릴 변경 ${dirty}개` : '동기화됨'
  return <button className={`badge ${sync.status}`} title={`${cfg.owner}/${cfg.repo}`} onClick={() => syncNow()}>{text}</button>
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={title}>
        <div className="modal-head"><h2>{title}</h2><button onClick={onClose}>✕</button></div>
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

function Settings({ onClose }: { onClose: () => void }) {
  const cfg = useStore((s) => s.cfg)
  const [token, setToken] = useState('')
  const [repo, setRepo] = useState('notes-data')
  const [who, setWho] = useState('')
  const [canEdit, setCanEdit] = useState(true)
  const a = useAction()
  return (
    <Modal title="설정" onClose={onClose}>
      {cfg ? (
        <>
          <p><b>{cfg.login}</b> 계정으로 <b>{cfg.owner}/{cfg.repo}</b> 저장소에 연결돼 있어요.</p>
          <h3>사용자 초대</h3>
          <p className="muted">GitHub 사용자를 이 워크스페이스 저장소의 협업자로 추가해요. 초대받은 사람은 자기 토큰으로 <code>{cfg.owner}/{cfg.repo}</code>를 입력해 연결하면 돼요.</p>
          <div className="line">
            <input placeholder="GitHub 사용자 이름" value={who} onChange={(e) => setWho(e.target.value)} />
            <label><input type="checkbox" checked={canEdit} onChange={(e) => setCanEdit(e.target.checked)} /> 편집 허용</label>
            <button className="primary" disabled={a.busy || !who.trim()} onClick={() => a.run(async () => { await invite(who, canEdit); return `${who}님에게 초대를 보냈어요.` })}>초대</button>
          </div>
          <h3>연결 끊기</h3>
          <button onClick={() => { disconnect(); onClose() }}>이 기기에서 연결 끊기</button>
        </>
      ) : (
        <>
          <p>GitHub를 연결하면 내 비공개 저장소에 내용이 저장되고, 다른 기기와 동기화돼요.</p>
          <ol className="muted">
            <li>GitHub → Settings → Developer settings → Personal access tokens에서 토큰을 만들어요. 권한은 <code>repo</code>가 필요해요.</li>
            <li>아래에 토큰과 저장소 이름을 넣어요. 저장소가 없으면 비공개로 새로 만들어요.</li>
            <li>초대받은 워크스페이스는 <code>소유자/저장소</code> 형식으로 넣어요.</li>
          </ol>
          <label className="field">토큰<input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></label>
          <label className="field">저장소<input value={repo} onChange={(e) => setRepo(e.target.value)} /></label>
          <button className="primary" disabled={a.busy || !token || !repo} onClick={() => a.run(async () => { await connect(token.trim(), repo); return '연결했어요.' })}>
            {a.busy ? '연결 중…' : '연결'}
          </button>
          <p className="muted">토큰은 이 기기의 브라우저 저장소에만 보관돼요.</p>
        </>
      )}
      {a.note && <p className="note">{a.note}</p>}
    </Modal>
  )
}

function Share({ page, onClose }: { page: Page; onClose: () => void }) {
  const cfg = useStore((s) => s.cfg)
  const a = useAction()
  const url = cfg && page.shareId ? shareUrl(cfg, page.shareId) : ''
  if (!cfg) return <Modal title="공유" onClose={onClose}><p>공유하려면 먼저 설정에서 GitHub를 연결하세요.</p></Modal>
  return (
    <Modal title="공유" onClose={onClose}>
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
  if (error) return <div className="shared"><p>{error}</p></div>
  if (!page) return <div className="shared"><p className="muted">불러오는 중…</p></div>
  const numbers = numbering(page.blocks)
  return (
    <div className="shared editor">
      <p className="muted">읽기 전용 공유 페이지</p>
      <h1 className="title">{page.title || '제목 없음'}</h1>
      {page.blocks.map((b, i) => <BlockView key={b.id} b={b} number={numbers[i]} />)}
    </div>
  )
}
