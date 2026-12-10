import { createRoot } from 'react-dom/client'
import { App } from './App'
import { startSync } from './github'
import { startRelay } from './relay'
import { load } from './store'
import './styles.css'

createRoot(document.getElementById('root')!).render(<App />)
load().then(() => { startSync(); startRelay() })

// Offline copy of the app for the installed web app. The desktop and phone apps carry their own files.
if ('serviceWorker' in navigator && location.protocol === 'https:' && location.hostname !== 'localhost') {
  navigator.serviceWorker.register('./sw.js').catch(() => {})
}
