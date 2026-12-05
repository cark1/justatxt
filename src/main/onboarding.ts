import { app, BrowserWindow, ipcMain, nativeTheme } from 'electron'
import { promises as fs } from 'fs'
import os from 'os'
import path from 'path'
import type { OnboardingOption } from '../preload/onboarding'
import { detectCloudFolders, resolveTarget, type CloudFolder, type CloudId } from './cloud'
import { dataDir, dataDirFor, setDataDir } from './files'
import { pickFolder } from './tray'

const exists = (p: string) => fs.stat(p).then(() => true, () => false)

/** Someone who ran the app before it asked where to save: they already have files in the default folder. */
async function hasRunBefore(): Promise<boolean> {
  const userData = app.getPath('userData')
  return (await exists(path.join(userData, 'session.json'))) || (await exists(path.join(userData, 'login-initialized')))
}

const CLOUD_ORDER: CloudId[] = ['gdrive', 'icloud', 'dropbox']
const WIDTH = 440

let win: BrowserWindow | null = null

/** Brings the onboarding screen back to the front (the app has no Dock icon to click). */
export function focusOnboarding(): void {
  app.focus({ steal: true })
  if (!win) return
  win.show()
  // macOS may refuse to activate an app launched in the background, and the window would open
  // behind everything with no Dock icon to reach it: float it until the user gets to it.
  if (!win.isFocused()) {
    const w = win
    w.setAlwaysOnTop(true, 'floating')
    w.once('focus', () => w.setAlwaysOnTop(false))
  }
}

/**
 * First launch: a welcome screen asking where the justatxt folder should live, offering the
 * cloud folders found on this Mac. Runs before anything creates the data folder.
 * Returns true when the screen was shown; closing it without choosing quits the app.
 */
export async function runOnboarding(): Promise<boolean> {
  if (await hasRunBefore()) {
    await setDataDir(dataDir())
    return false
  }
  const found = await detectCloudFolders(os.homedir())
  const clouds = found.sort((a, b) => CLOUD_ORDER.indexOf(a.id) - CLOUD_ORDER.indexOf(b.id))
  // index 0 is "choose a folder"; cloud i is at index i + 1
  const options: OnboardingOption[] = [
    { kind: 'folder', label: 'Choose a folder…', detail: 'Anywhere on this Mac' },
    ...clouds.map((c): OnboardingOption => ({ kind: 'cloud', label: c.label, detail: 'Backed up and synced across your Macs' }))
  ]

  const w = new BrowserWindow({
    show: false,
    width: WIDTH,
    height: 420,
    useContentSize: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    titleBarStyle: 'hiddenInset',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1e1e' : '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, '../preload/onboarding.js'),
      sandbox: true,
      contextIsolation: true
    }
  })
  win = w

  return new Promise<boolean>((resolve) => {
    let chosen = false

    const use = async (parent: string): Promise<void> => {
      const target = dataDirFor(parent)
      // An existing justatxt folder (synced from another Mac) is used as it is.
      await fs.mkdir(target, { recursive: true })
      await setDataDir(target)
    }

    const pick = async (cloud: CloudFolder | undefined): Promise<string | null> => {
      if (!cloud) return pickFolder(os.homedir(), w)
      // When the provider's writable folder cannot be worked out, let the user point at it.
      return (await resolveTarget(cloud)) ?? (await pickFolder(cloud.root, w))
    }

    ipcMain.handle('onboarding-options', () => options)
    ipcMain.handle('onboarding-choose', async (_e, index: number): Promise<string | null> => {
      if (chosen || !Number.isInteger(index) || index < 0 || index >= options.length) return null
      try {
        const parent = await pick(index === 0 ? undefined : clouds[index - 1])
        if (!parent) return null
        await use(parent)
      } catch (e: any) {
        return `Could not use this folder: ${e?.message ?? String(e)}`
      }
      chosen = true
      w.close()
      return null
    })

    w.on('closed', () => {
      win = null
      ipcMain.removeHandler('onboarding-options')
      ipcMain.removeHandler('onboarding-choose')
      if (chosen) resolve(true)
      else app.quit()
    })

    // Fit the window to the page (the number of choices varies), then show it.
    w.webContents.once('did-finish-load', async () => {
      const height = await w.webContents
        .executeJavaScript(
          `new Promise((done) => {
            const fit = () => document.body.dataset.ready ? done(document.body.offsetHeight) : setTimeout(fit, 10)
            fit()
          })`
        )
        .catch(() => 0)
      if (w.isDestroyed()) return
      if (height > 0) w.setContentSize(WIDTH, Math.ceil(height))
      w.center()
      focusOnboarding()
    })

    if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
      void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}/onboarding.html`)
    } else {
      void w.loadFile(path.join(__dirname, '../renderer/onboarding.html'))
    }
  })
}
