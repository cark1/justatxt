import { app, dialog, Menu, nativeImage, shell, Tray, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import os from 'os'
import path from 'path'
import { dataDir, dataDirFor, listFiles } from './files'
import { changeDataDir, GLOBAL_SHORTCUT, hasFocusedWindow, newFile, openFile, openPaths, showOpenWindows } from './windows'
import { checkForUpdatesNow, initUpdates, restartToUpdate, updateStatus } from './updates'

let tray: Tray | null = null

const FEEDBACK_MAILTO = `mailto:simonecarcone@gmail.com?subject=${encodeURIComponent('Just a txt feedback')}`

/**
 * Menu bar icon: "[✓]", the markdown task syntax. 18pt template image (36px PNG @2x,
 * rendered from an SVG) so macOS tints it for light/dark menu bars.
 */
const TRAY_PNG_2X =
  'iVBORw0KGgoAAAANSUhEUgAAACQAAAAkCAYAAADhAJiYAAABu0lEQVR4AezXAU7DMAyFYcTFgJMBJwNOBvkkPDXGa9OuG0wMxUrtOM9/0ibA/d0f+7kBLb2Qq9iht7aKyl5afEt7bJMqPbEfmnmHJBCo7PlbuHWrmnmVnpgxNQ+CGejhMFI/fNThk6JdzQyUld9bIOy1PXeraf5Ie2pJ5oaOvoXqNgdkIrGwLTBR1dzQ0dOOsa6fA+oSL+X8OyCvKo63U7W40efcITCONRA9+zWggJkCDF0Z59ihCgaYuH7W9gaK15OLOuo5VvprgBSbW6VxH3AuBObovZOTR4GAKObD/Gwiireua8a7QHPihm6PY20UKKspPoXi5xwwFpLjs/4oULXlIEBFPy20CYbAGiBFzJnarjCER4Hk2v4KyliYcXnhr+7XABFXTFHP2cSN5/gqfy0QcUUV9xzmGxMPf3O/BUgxxUGFuWvET7atQAqDCuPvYqcA7QKQRa4KKC49dw3zevKCRn1zaYTRLucu7ZCJYX6PESyFZoJgzA0d/dH0DDT0R9RRtXqg+7+rSOlqZiCrcZTdK5UZKzRnQ64E8yo9MTUPAhnIgAQilRGQs9bmNDutCqhLuLRzA1ra8S8AAAD//wsF2eMAAAAGSURBVAMA3zNcSfd2cgQAAAAASUVORK5CYII='

function icon(): Electron.NativeImage {
  const img = nativeImage.createFromBuffer(Buffer.from(TRAY_PNG_2X, 'base64'), { scaleFactor: 2 })
  img.setTemplateImage(true)
  return img
}

function loginEnabled(): boolean {
  return app.getLoginItemSettings().openAtLogin
}

export const pretty = (p: string) => (p.startsWith(os.homedir()) ? '~' + p.slice(os.homedir().length) : p)

/** Asks for the folder that will contain "justatxt" (as a sheet on `parent`, if given); null when cancelled. */
export async function pickFolder(defaultPath: string, parent?: BrowserWindow): Promise<string | null> {
  app.focus({ steal: true })
  const options: Electron.OpenDialogOptions = {
    title: 'Where should the justatxt folder go?',
    message: 'Choose where to create the justatxt folder',
    buttonLabel: 'Use this folder',
    defaultPath,
    properties: ['openDirectory', 'createDirectory']
  }
  const r = await (parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options))
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
}

async function chooseFolder(): Promise<void> {
  const picked = await pickFolder(path.dirname(dataDir()))
  if (!picked) return
  const target = dataDirFor(picked)
  if (target === dataDir()) return
  const count = (await listFiles().catch(() => [])).length
  let move = false
  if (count) {
    const { response } = await dialog.showMessageBox({
      type: 'question',
      message: `Move ${count === 1 ? 'the existing file' : `the ${count} existing files`} to the new folder?`,
      detail: `From ${pretty(dataDir())}\nto ${pretty(target)}`,
      buttons: ['Move files', 'Leave them', 'Cancel'],
      defaultId: 0,
      cancelId: 2
    })
    if (response === 2) return
    move = response === 0
  }
  try {
    await changeDataDir(target, move)
  } catch (e: any) {
    dialog.showErrorBox('Could not change folder', e?.message ?? String(e))
  }
}

/** Read-only cheat sheet shown as a submenu (items do nothing when clicked). */
function shortcutsMenu(): MenuItemConstructorOptions[] {
  const key = (label: string, accelerator: string): MenuItemConstructorOptions => ({
    label,
    accelerator,
    registerAccelerator: false
  })
  const note = (label: string): MenuItemConstructorOptions => ({ label })
  const head = (label: string): MenuItemConstructorOptions => ({ label, enabled: false })
  return [
    head('While typing'),
    note('#  at line start — new group'),
    note('[]  at line start — new item'),
    note('->  becomes →'),
    note('Paste a URL on selected text — link'),
    note('Click a link — open it; hover to change it'),
    { type: 'separator' },
    head('Keys'),
    key('New item (on an item or title)', 'Enter'),
    key('New line inside an item', 'Shift+Enter'),
    key('Check item (it leaves the file)', 'CmdOrCtrl+Enter'),
    key('Move item or group up', 'CmdOrCtrl+Up'),
    key('Move item or group down', 'CmdOrCtrl+Down'),
    key('Undo', 'CmdOrCtrl+Z'),
    key('Show or hide documents, from any app', GLOBAL_SHORTCUT),
    key('New file', 'CmdOrCtrl+N'),
    key('Close window', 'CmdOrCtrl+W')
  ]
}

function updateItem(): MenuItemConstructorOptions {
  const s = updateStatus()
  if (s.kind === 'ready') return { label: `Restart to update to ${s.version}`, click: () => void restartToUpdate() }
  if (s.kind === 'downloading') return { label: `Downloading update ${s.version}… ${s.percent}%`, enabled: false }
  if (s.kind === 'checking') return { label: 'Checking for updates…', enabled: false }
  return { label: 'Check for updates…', click: () => checkForUpdatesNow() }
}

async function buildMenu(): Promise<Menu> {
  const files = await listFiles().catch(() => [])
  const open = openPaths()
  const item = (f: { path: string; name: string }): MenuItemConstructorOptions => ({
    label: f.name,
    type: 'checkbox',
    checked: open.has(f.path),
    click: () => void openFile(f.path)
  })
  const head = files.slice(0, 15).map(item)
  const rest = files.slice(15, 200).map(item)
  const template: MenuItemConstructorOptions[] = [
    { label: 'New file', accelerator: 'CmdOrCtrl+N', click: () => void newFile() },
    { type: 'separator' },
    ...(head.length ? head : [{ label: 'No files', enabled: false } as MenuItemConstructorOptions]),
    ...(rest.length ? [{ label: 'More files', submenu: rest } as MenuItemConstructorOptions] : []),
    { type: 'separator' },
    {
      label: 'Folder',
      submenu: [
        { label: pretty(dataDir()), enabled: false },
        { type: 'separator' },
        { label: 'Show in Finder', click: () => void shell.openPath(dataDir()) },
        { label: 'Change folder…', click: () => void chooseFolder() }
      ]
    },
    { label: 'Shortcuts', submenu: shortcutsMenu() },
    {
      label: 'Open at login',
      type: 'checkbox',
      checked: loginEnabled(),
      enabled: app.isPackaged,
      click: (mi) => app.setLoginItemSettings({ openAtLogin: mi.checked })
    },
    { type: 'separator' },
    updateItem(),
    { label: 'Give feedback…', click: () => void shell.openExternal(FEEDBACK_MAILTO) },
    { type: 'separator' },
    { label: 'Quit Just a txt', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() }
  ]
  return Menu.buildFromTemplate(template)
}

export function createTray(): void {
  tray = new Tray(icon())
  tray.setToolTip('Just a txt')
  // a small dot next to the icon when an update is ready to install
  initUpdates(() => {
    const ready = updateStatus().kind === 'ready'
    tray?.setTitle(ready ? '•' : '')
    tray?.setToolTip(ready ? 'Just a txt — update ready' : 'Just a txt')
  })
  const pop = async () => tray?.popUpContextMenu(await buildMenu())
  // A click brings the open documents forward when they are behind other apps; otherwise
  // (nothing open, or already in front) it opens the menu. Right-click always opens the menu.
  tray.on('click', () => {
    if (hasFocusedWindow() || !showOpenWindows()) void pop()
  })
  tray.on('right-click', () => void pop())
}

// Dev-only: lets an inspector session check the menu builds.
if (!app.isPackaged) (globalThis as any).__justatxtTray = { buildMenu }
