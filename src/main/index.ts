import { app, globalShortcut, Menu } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import { loadSettings } from './files'
import { ensureDataFolder, focusOnboarding, runOnboarding } from './onboarding'
import { createTray } from './tray'
import {
  GLOBAL_SHORTCUT,
  hasVisibleWindows,
  initWindows,
  newFile,
  restoreSession,
  setupIpc,
  setupQuit,
  startWatcher,
  toggleWindows
} from './windows'

// The visible name is "Just a txt", but keep settings/session where they have always been.
// In dev, JUSTATXT_USER_DATA points at a scratch folder so a first launch can be tried safely.
const devUserData = app.isPackaged ? undefined : process.env.JUSTATXT_USER_DATA
app.setPath('userData', devUserData || path.join(app.getPath('appData'), 'justatxt'))

/** False until startup (including the first-launch folder question) is over. */
let started = false

/** Launching the app again: open a window, or bring the first-launch question back to the front. */
function reopen(): void {
  if (!started) focusOnboarding()
  else if (!hasVisibleWindows()) void newFile()
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
}

function appMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Just a txt',
        submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { type: 'separator' }, { role: 'quit' }]
      },
      {
        label: 'File',
        submenu: [
          { label: 'New', accelerator: 'CmdOrCtrl+N', click: () => void newFile() },
          { role: 'close', accelerator: 'CmdOrCtrl+W' }
        ]
      },
      {
        label: 'Edit',
        submenu: [
          // Undo/redo are handled by the editor's own history; listed only for discoverability.
          { label: 'Undo', accelerator: 'CmdOrCtrl+Z', registerAccelerator: false, enabled: false },
          { label: 'Redo', accelerator: 'Shift+CmdOrCtrl+Z', registerAccelerator: false, enabled: false },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' }
        ]
      },
      { role: 'windowMenu' }
    ])
  )
}

/** Turn on "open at login" the first time the packaged app runs. */
async function initLoginItem(): Promise<void> {
  if (!app.isPackaged) return
  const flag = path.join(app.getPath('userData'), 'login-initialized')
  const done = await fs.stat(flag).then(() => true, () => false)
  if (done) return
  app.setLoginItemSettings({ openAtLogin: true })
  await fs.writeFile(flag, '1')
}

app.on('will-quit', () => globalShortcut.unregisterAll())

app.on('window-all-closed', () => {
  // Menu bar app: stay alive.
})

app.on('second-instance', reopen)
app.on('activate', reopen)

app.whenReady().then(async () => {
  app.dock?.hide()
  const firstRun = !(await loadSettings()) && (await runOnboarding())
  if (!(await ensureDataFolder())) return
  appMenu()
  setupIpc()
  setupQuit()
  initWindows()
  createTray()
  await startWatcher()
  await restoreSession()
  started = true
  // may be taken by another app: then it simply does nothing here
  globalShortcut.register(GLOBAL_SHORTCUT, toggleWindows)
  // Right after choosing a folder, show something: there is no session to restore yet.
  if (firstRun && !hasVisibleWindows()) await newFile()
  void initLoginItem()
})
