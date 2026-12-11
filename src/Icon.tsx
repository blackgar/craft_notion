import { useMemo, useRef, useState } from 'react'
import { ALL_EMOJI, EMOJI_GROUPS, imageToIcon, isImageIcon, recentIcons, rememberIcon } from './emoji'

/** A page's icon wherever it is shown: an emoji as text, a picture as a small image the size of the text around it. */
export function PageIcon({ icon, fallback = '📄', className }: { icon?: string; fallback?: string; className?: string }) {
  const v = icon || fallback
  if (!v) return null
  if (isImageIcon(v)) return <img className={`icon-img${className ? ` ${className}` : ''}`} src={v} alt="" draggable={false} loading="lazy" decoding="async" />
  return <span className={className}>{v}</span>
}

/** Choosing a page icon: emoji by group or by a Korean word, a random one, the recent ones, or a picture of your own. */
export function IconPicker({ value, onPick }: { value?: string; onPick: (icon: string) => void }) {
  const [tab, setTab] = useState<'emoji' | 'upload'>('emoji')
  const [q, setQ] = useState('')
  const [url, setUrl] = useState('')
  const [note, setNote] = useState('')
  const [drag, setDrag] = useState(false)
  const recent = useMemo(recentIcons, [])
  const file = useRef<HTMLInputElement | null>(null)
  const pick = (v: string) => { rememberIcon(v); onPick(v) }
  const found = q.trim() ? ALL_EMOJI.filter((x) => x.words.includes(q.trim()) || x.e === q.trim()) : null
  const fromFile = async (f?: File | null) => {
    if (!f) return
    if (!f.type.startsWith('image/')) return setNote('이미지 파일만 아이콘으로 쓸 수 있어요.')
    if (f.size > 20 * 1048576) return setNote('20MB보다 작은 이미지를 골라 주세요.')
    setNote('줄이는 중…')
    try { pick(await imageToIcon(f)); setNote('') } catch (e) { setNote(e instanceof Error ? e.message : String(e)) }
  }
  const okUrl = /^https:\/\/\S+$/.test(url.trim())
  const grid = (list: string[], label?: string) => (
    <div className="icon-grid" role="group" aria-label={label}>
      {list.map((e, i) => (
        <button key={`${e}-${i}`} className={e === value ? 'on' : ''} aria-label={isImageIcon(e) ? '올린 이미지' : e} onClick={() => pick(e)}>
          <PageIcon icon={e} fallback="" />
        </button>
      ))}
    </div>
  )
  return (
    <div className="menu icon-picker" role="dialog" aria-label="아이콘 고르기">
      <div className="icon-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'emoji'} className={tab === 'emoji' ? 'on' : ''} onClick={() => setTab('emoji')}>이모지</button>
        <button role="tab" aria-selected={tab === 'upload'} className={tab === 'upload' ? 'on' : ''} onClick={() => setTab('upload')}>내 이미지</button>
        <span className="grow" />
        <button className="link" title="무작위" onClick={() => pick(ALL_EMOJI[Math.floor(Math.random() * ALL_EMOJI.length)].e)}>🎲 무작위</button>
        {value && <button className="link danger-text" onClick={() => onPick('')}>제거</button>}
      </div>
      {tab === 'emoji' ? (
        <>
          <input className="icon-search" placeholder="찾기 (예: 집, 책, 고양이, 하트)" aria-label="이모지 찾기" autoFocus={matchMedia('(pointer: fine)').matches} value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="icon-scroll">
            {found ? (
              found.length ? grid(found.map((x) => x.e), '찾은 이모지') : <p className="muted icon-empty">'{q.trim()}'에 맞는 이모지가 없어요. 다른 낱말로 찾아보세요.</p>
            ) : (
              <>
                {recent.length > 0 && <><h4>최근</h4>{grid(recent, '최근')}</>}
                {EMOJI_GROUPS.map((g) => <div key={g.name}><h4>{g.name}</h4>{grid(g.items.map((x) => x.e), g.name)}</div>)}
              </>
            )}
          </div>
        </>
      ) : (
        <div
          className={`icon-upload${drag ? ' drag' : ''}`}
          onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDrag(true) }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setDrag(false); fromFile(e.dataTransfer.files[0]) }}
          onPaste={(e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); fromFile(f) } }}
        >
          <button className="primary" onClick={() => file.current?.click()}>이미지 고르기</button>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { fromFile(e.target.files?.[0]); e.target.value = '' }} />
          <p className="muted">여기로 끌어 놓거나 붙여 넣어도 돼요. 가운데를 정사각형으로 잘라 작게(160×160) 페이지에 함께 저장해요.</p>
          <div className="line">
            <input placeholder="또는 이미지 주소 (https://…)" aria-label="이미지 주소" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && okUrl) pick(url.trim()) }} />
            <button disabled={!okUrl} onClick={() => pick(url.trim())}>넣기</button>
          </div>
          {note && <p className="note" role="status">{note}</p>}
          {recent.some(isImageIcon) && <><h4>최근 올린 이미지</h4>{grid(recent.filter(isImageIcon), '최근 올린 이미지')}</>}
        </div>
      )}
    </div>
  )
}
