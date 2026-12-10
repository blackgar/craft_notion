import { createRoot } from 'react-dom/client'
import { App } from './App'
import { startSync } from './github'
import { load } from './store'
import './styles.css'

createRoot(document.getElementById('root')!).render(<App />)
load().then(startSync)
