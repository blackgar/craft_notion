import { useEffect, useRef, useState } from 'react'
import { Font, addFileFont, addGoogleFont, addLocalFont, allFonts, fontById, fontStack, loadFont, removeFont, setPrefs, usePrefs } from './prefs'

const SAMPLE = '다람쥐 헌 쳇바퀴에 타고파. The quick brown fox 0123'

/** A row of choices that reads like one control (theme, text size). */
function Segmented<T extends string>(props: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label={props.label}>
      {props.options.map(([v, text]) => (
        <button key={v} role="radio" aria-checked={props.value === v} className={props.value === v ? 'on' : ''} onClick={() => props.onChange(v)}>{text}</button>
      ))}
    </div>
  )
}

/** One setting: what it is and what it does on the left, the control on the right (below on a phone). */
export function SettingRow(props: { title: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-text"><b>{props.title}</b>{props.hint && <small>{props.hint}</small>}</div>
      <div className="set-control">{props.children}</div>
    </div>
  )
}

export function PrefsPane({ toFonts }: { toFonts: () => void }) {
  const p = usePrefs()
  return (
    <>
      <p className="muted pane-lead">이 기기에서 보이는 모습이에요. 다른 기기에는 그 기기에서 따로 정해요.</p>
      <h3 className="set-group">모양</h3>
      <SettingRow title="테마" hint="기기 설정을 따르면 휴대폰이나 컴퓨터가 어두운 모드일 때 함께 어두워져요.">
        <Segmented label="테마" value={p.theme} options={[['system', '기기 설정'], ['light', '밝게'], ['dark', '어둡게']]} onChange={(theme) => setPrefs({ theme })} />
      </SettingRow>
      <h3 className="set-group">글쓰기</h3>
      <SettingRow title="본문 글자 크기" hint="페이지 본문과 표의 글자 크기예요. 제목 크기는 그대로예요.">
        <Segmented label="본문 글자 크기" value={p.size} options={[['s', '작게'], ['m', '보통'], ['l', '크게']]} onChange={(size) => setPrefs({ size })} />
      </SettingRow>
      <SettingRow title="글꼴" hint={<>본문 <b>{fontById(p.body)?.name ?? '기본'}</b> · 제목 <b>{fontById(p.heading)?.name ?? '기본'}</b></>}>
        <button onClick={toFonts}>글꼴 고르기 ›</button>
      </SettingRow>
      <SettingRow title="맞춤법 검사" hint="쓰는 동안 틀린 낱말에 빨간 밑줄을 그어요. 브라우저나 기기의 검사기를 써요.">
        <Toggle label="맞춤법 검사" on={p.spell} onChange={(spell) => setPrefs({ spell })} />
      </SettingRow>
    </>
  )
}

export function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return <button role="switch" aria-checked={on} aria-label={label} className={`switch${on ? ' on' : ''}`} onClick={() => onChange(!on)}><i /></button>
}

function FontSelect({ label, value, onChange, fonts }: { label: string; value: string; onChange: (id: string) => void; fonts: Font[] }) {
  const groups = [...new Set(fonts.map((f) => f.group))]
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {groups.map((g) => <optgroup key={g} label={g}>{fonts.filter((f) => f.group === g).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</optgroup>)}
    </select>
  )
}

export function FontsPane() {
  const p = usePrefs()
  const fonts = allFonts(p)
  const [how, setHow] = useState<'google' | 'file' | 'local'>('google')
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement | null>(null)
  // Every font in the list is shown in itself, so load them while this pane is open.
  useEffect(() => { fonts.forEach((f) => loadFont(f)) }, [fonts.length])
  const run = async (fn: () => Promise<Font> | Font) => {
    setBusy(true); setNote('')
    try { const f = await fn(); setName(''); setNote(`'${f.name}'을(를) 넣었어요. 위에서 본문이나 제목 글꼴로 고를 수 있어요.`) } catch (e) { setNote(e instanceof Error ? e.message : String(e)) }
    setBusy(false)
  }
  const body = fontById(p.body), heading = fontById(p.heading)
  return (
    <>
      <p className="muted pane-lead">페이지에 쓰는 글의 글꼴이에요. 앱의 메뉴와 버튼 글꼴은 바뀌지 않아요. 한 페이지만 다르게 하려면 페이지 오른쪽 위 ⋯ 메뉴에서 고르면 돼요.</p>
      <div className="font-preview" aria-hidden="true">
        <div style={{ fontFamily: fontStack(heading) }} className="fp-title">우리 가족 주말 계획</div>
        <div style={{ fontFamily: fontStack(body), fontSize: p.size === 's' ? 15 : p.size === 'l' ? 18 : 16 }}>토요일 아침에는 장을 보고, 오후에는 할머니 댁에 가요. 저녁 메뉴는 다 같이 정해요.</div>
      </div>
      <SettingRow title="본문 글꼴"><FontSelect label="본문 글꼴" value={p.body} fonts={fonts} onChange={(body) => setPrefs({ body })} /></SettingRow>
      <SettingRow title="제목 글꼴" hint="페이지 제목과 제목 1~3 블록"><FontSelect label="제목 글꼴" value={p.heading} fonts={fonts} onChange={(heading) => setPrefs({ heading })} /></SettingRow>
      <SettingRow title="코드 글꼴" hint="코드 블록과 인라인 코드"><FontSelect label="코드 글꼴" value={p.code} fonts={fonts} onChange={(code) => setPrefs({ code })} /></SettingRow>

      <h3 className="set-group">글꼴 목록</h3>
      <div className="font-list">
        {fonts.map((f) => (
          <div key={f.id} className="font-item">
            <div className="fi-head">
              <b>{f.name}</b>
              <small>{f.group}{f.kind === 'file' ? ' · 이 기기에만' : f.kind === 'local' ? ' · 기기에 설치된 글꼴' : f.kind === 'google' ? ' · Google Fonts' : ''}</small>
              <span className="grow" />
              {(p.body === f.id || p.heading === f.id || p.code === f.id) && <span className="tag">사용 중</span>}
              <button onClick={() => setPrefs({ body: f.id })} disabled={p.body === f.id}>본문으로</button>
              {p.fonts.some((x) => x.id === f.id) && <button className="danger" aria-label={`${f.name} 지우기`} onClick={() => removeFont(f.id)}>지우기</button>}
            </div>
            <div className="fi-sample" style={{ fontFamily: fontStack(f) }}>{SAMPLE}</div>
          </div>
        ))}
      </div>

      <h3 className="set-group">글꼴 추가</h3>
      <div className="seg-wrap">
        <div className="seg" role="tablist" aria-label="글꼴을 넣는 방법">
          {([['google', 'Google Fonts'], ['file', '파일 올리기'], ['local', '기기에 설치된 글꼴']] as const).map(([v, t]) => (
            <button key={v} role="tab" aria-selected={how === v} className={how === v ? 'on' : ''} onClick={() => { setHow(v); setNote('') }}>{t}</button>
          ))}
        </div>
      </div>
      {how === 'google' && (
        <form className="add-font" onSubmit={(e) => { e.preventDefault(); run(() => addGoogleFont(name)) }}>
          <p className="muted"><a href="https://fonts.google.com/?subset=korean" target="_blank" rel="noopener">fonts.google.com</a>에서 마음에 드는 글꼴을 찾아 영어 이름을 그대로 넣어요. 어느 기기에서나 같은 이름으로 넣으면 돼요.</p>
          <div className="line"><input placeholder="예: Gamja Flower" aria-label="Google Fonts 글꼴 이름" spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} /><button className="primary" disabled={busy || !name.trim()}>넣기</button></div>
        </form>
      )}
      {how === 'file' && (
        <div className="add-font">
          <p className="muted">.woff2, .woff, .ttf, .otf 파일을 골라요. 파일은 <b>이 기기에만</b> 저장돼요. 다른 기기에서는 그 기기에서 다시 넣어야 하고, 없는 기기에서는 기본 글꼴로 보여요. 글꼴 파일의 사용 허락(라이선스)은 직접 확인해 주세요.</p>
          <button className="primary" disabled={busy} onClick={() => file.current?.click()}>{busy ? '읽는 중…' : '글꼴 파일 고르기'}</button>
          <input ref={file} type="file" accept=".woff2,.woff,.ttf,.otf,font/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) run(() => addFileFont(f)) }} />
        </div>
      )}
      {how === 'local' && (
        <form className="add-font" onSubmit={(e) => { e.preventDefault(); run(() => addLocalFont(name)) }}>
          <p className="muted">이 컴퓨터나 휴대폰에 이미 설치된 글꼴의 이름을 넣어요 (예: 맑은 고딕, Apple SD Gothic Neo). 그 글꼴이 없는 기기에서는 기본 글꼴로 보여요.</p>
          <div className="line"><input placeholder="글꼴 이름" aria-label="설치된 글꼴 이름" spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} /><button className="primary" disabled={busy || !name.trim()}>넣기</button></div>
        </form>
      )}
      {note && <p className="note" role="status">{note}</p>}
      {body?.kind === 'google' || heading?.kind === 'google' ? <p className="muted">Google Fonts 글꼴은 처음 쓸 때 Google에서 받아 와요. 인터넷이 없으면 받을 때까지 기본 글꼴로 보여요.</p> : null}
    </>
  )
}
