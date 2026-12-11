// Desktop shell: shows the same web build in a window of its own. No Node access is given to the page.
const { app, BrowserWindow, Menu, shell, protocol, net } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')

const DIST = path.join(__dirname, '..', 'dist')
const HOME = 'app://blocknotes/index.html'

// A fixed address of its own, so saved data (IndexedDB) stays in one place between versions.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])

const stateFile = () => path.join(app.getPath('userData'), 'window.json')
const readState = () => { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')) } catch { return {} } }

function open() {
  const s = readState()
  const win = new BrowserWindow({
    width: s.width || 1200, height: s.height || 800, x: s.x, y: s.y,
    minWidth: 380, minHeight: 400,
    backgroundColor: '#1c1b19',
    title: 'Craft_Notion',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
  })
  win.loadURL(HOME)
  win.on('close', () => { try { fs.writeFileSync(stateFile(), JSON.stringify(win.getNormalBounds())) } catch {} })
  const outside = (url) => { if (/^(https?|mailto):/i.test(url)) shell.openExternal(url) }
  // Links to other sites open in the usual browser; the window itself never leaves the app.
  win.webContents.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://blocknotes/')) { e.preventDefault(); outside(url) } })
  win.webContents.on('context-menu', (_e, p) => {
    const items = []
    for (const w of p.dictionarySuggestions.slice(0, 5)) items.push({ label: w, click: () => win.webContents.replaceMisspelling(w) })
    if (items.length) items.push({ type: 'separator' })
    if (p.linkURL) items.push({ label: '링크 열기', click: () => outside(p.linkURL) })
    if (p.isEditable) items.push({ role: 'cut', label: '잘라내기' }, { role: 'paste', label: '붙여넣기' })
    if (p.selectionText || p.isEditable) items.push({ role: 'copy', label: '복사' })
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win })
  })
  return win
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { if (w.isMinimized()) w.restore(); w.focus() } })
  app.whenReady().then(() => {
    protocol.handle('app', (req) => {
      const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '') || 'index.html'
      const file = path.normalize(path.join(DIST, rel))
      if (!file.startsWith(DIST + path.sep)) return new Response('', { status: 403 })
      return net.fetch(pathToFileURL(file).toString())
    })
    const mac = process.platform === 'darwin'
    // Undo, redo and select-all are left out on purpose: the page handles those keys itself.
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      ...(mac ? [{ role: 'appMenu' }] : []),
      { label: '파일', submenu: [
        { label: '새 창', accelerator: 'CmdOrCtrl+Shift+N', click: open },
        mac ? { role: 'close', label: '창 닫기' } : { role: 'quit', label: '끝내기' },
      ] },
      { label: '편집', submenu: [
        { role: 'cut', label: '잘라내기' }, { role: 'copy', label: '복사' }, { role: 'paste', label: '붙여넣기' },
        { role: 'pasteAndMatchStyle', label: '서식 없이 붙여넣기' },
      ] },
      { label: '보기', submenu: [
        { role: 'reload', label: '새로 고침' }, { type: 'separator' },
        { role: 'resetZoom', label: '실제 크기' }, { role: 'zoomIn', label: '확대' }, { role: 'zoomOut', label: '축소' },
        { type: 'separator' }, { role: 'togglefullscreen', label: '전체 화면' }, { role: 'toggleDevTools', label: '개발자 도구' },
      ] },
      { role: 'windowMenu', label: '창' },
    ]))
    open()
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) open() })
  })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
}
