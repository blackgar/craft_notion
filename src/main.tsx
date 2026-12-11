import { createRoot } from 'react-dom/client'
import { App } from './App'
import { startSync } from './github'
import { startRelay } from './relay'
import { load } from './store'
import { initAuth } from './auth'
import { closeTop } from './layers'
import { apply as applyPrefs } from './prefs'
import { Capacitor } from '@capacitor/core'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import '@fontsource-variable/hahmlet'
import './styles.css'

applyPrefs()
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyPrefs)
createRoot(document.getElementById('root')!).render(<App />)

// Android app: the back button (or back gesture) closes the window or menu on top first, then goes to the previous
// page, and on the first page puts the app in the background instead of quitting it.
if (Capacitor.getPlatform() === 'android') {
  import('@capacitor/app').then(({ App: Native }) => Native.addListener('backButton', ({ canGoBack }) => {
    if (closeTop()) return
    if (canGoBack) history.back()
    else Native.minimizeApp()
  }))
}
load().then(() => initAuth()).then(() => { startSync(); startRelay() })

// Offline copy of the app for the installed web app. The desktop and phone apps carry their own files.
if ('serviceWorker' in navigator && location.protocol === 'https:' && location.hostname !== 'localhost') {
  navigator.serviceWorker.register('./sw.js').catch(() => {})
}

// A new version on the web: an installed app can stay open for days, so look for it whenever the app comes back
// to the front, and switch over when nothing is being typed.
const mine = document.querySelector<HTMLScriptElement>('script[type=module][src*="assets/"]')?.getAttribute('src')
if (mine && /^https?:$/.test(location.protocol)) {
  let found = false
  const look = async () => {
    try {
      const html = await (await fetch('./index.html', { cache: 'no-store' })).text()
      const theirs = /src="([^"]*assets\/index-[^"]+\.js)"/.exec(html)?.[1]
      found ||= !!theirs && theirs !== mine
    } catch { /* offline */ }
    const busy = document.activeElement instanceof HTMLElement && (document.activeElement.isContentEditable || /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName))
    if (found && !busy) location.reload()
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look() })
  setInterval(look, 5 * 60000)
}
