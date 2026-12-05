import { app, BrowserWindow, ipcMain, nativeTheme, shell } from 'electron'
import { promises as fs } from 'fs'
import os from 'os'
import path from 'path'
import type { BlockedScreen, OnboardingError, OnboardingOption, SetupScreen } from '../preload/onboarding'
import { detectCloudFolders, resolveTarget, type CloudFolder, type CloudId } from './cloud'
import { dataDir, dataDirFor, ensureDir, setDataDir } from './files'
import { pickFolder, pretty } from './tray'

// The setup window: the first-launch welcome, and the "can't open the folder" screen.
// Both run during startup, before the tray and the document windows exist.

const exists = (p: string) => fs.stat(p).then(() => true, () => false)

/** Someone who ran the app before it asked where to save: they already have files in the default folder. */
async function hasRunBefore(): Promise<boolean> {
  const userData = app.getPath('userData')
  return (await exists(path.join(userData, 'session.json'))) || (await exists(path.join(userData, 'login-initialized')))
}

/** macOS privacy protection (or plain file permissions) refused access to a folder. */
const isPermissionError = (e: any) => e?.code === 'EPERM' || e?.code === 'EACCES'

/** System Settings → Privacy & Security → Files and Folders. */
function openPrivacySettings(): void {
  void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders')
}

const CLOUD_ORDER: CloudId[] = ['gdrive', 'icloud', 'dropbox']
const WIDTH = 440

let win: BrowserWindow | null = null

/** Brings the setup window back to the front (the app has no Dock icon to click). */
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

type Handler = (...args: any[]) => unknown

/**
 * Opens the setup window on `screen` and keeps it until `finish(result)` is called from one of
 * the handlers. Closing the window any other way quits the app and resolves with null.
 */
function runSetupWindow<T>(
  screen: () => SetupScreen,
  handlers: (w: BrowserWindow, finish: (result: T) => void) => Record<string, Handler>
): Promise<T | null> {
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

  return new Promise<T | null>((resolve) => {
    let done = false
    let result: T | null = null
    const finish = (r: T) => {
      if (done) return
      done = true
      result = r
      w.close()
    }

    const all: Record<string, Handler> = { 'setup-screen': screen, ...handlers(w, finish) }
    for (const [channel, fn] of Object.entries(all)) ipcMain.handle(channel, (_e, ...args) => (done ? null : fn(...args)))
    ipcMain.on('setup-privacy', openPrivacySettings)

    w.on('closed', () => {
      win = null
      for (const channel of Object.keys(all)) ipcMain.removeHandler(channel)
      ipcMain.removeListener('setup-privacy', openPrivacySettings)
      if (!done) app.quit()
      resolve(result)
    })

    // Fit the window to the page (its content varies), then show it.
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

/**
 * First launch: a welcome screen asking where the justatxt folder should live, offering the
 * cloud folders found on this Mac. Runs before anything creates the data folder.
 * Returns true when the screen was shown; closing it without choosing quits the app.
 */
export async function runOnboarding(): Promise<boolean> {
  if (await hasRunBefore()) {
    // keep the folder they have; if it cannot be created, ensureDataFolder explains
    await setDataDir(dataDir()).catch(() => {})
    return false
  }
  const found = await detectCloudFolders(os.homedir())
  const clouds = found.sort((a, b) => CLOUD_ORDER.indexOf(a.id) - CLOUD_ORDER.indexOf(b.id))
  // index 0 is "choose a folder"; cloud i is at index i + 1
  const options: OnboardingOption[] = [
    { kind: 'folder', label: 'Choose a folder…', detail: 'Anywhere on this Mac' },
    ...clouds.map((c): OnboardingOption => ({ kind: 'cloud', label: c.label, detail: 'Backed up and synced across your Macs' }))
  ]

  const chosen = await runSetupWindow<true>(
    () => ({ kind: 'welcome', options }),
    (w, finish) => {
      const pick = async (cloud: CloudFolder | undefined): Promise<string | null> => {
        if (!cloud) return pickFolder(os.homedir(), w)
        // When the provider's writable folder cannot be worked out, let the user point at it.
        return (await resolveTarget(cloud)) ?? (await pickFolder(cloud.root, w))
      }
      return {
        'setup-choose': async (index: number): Promise<OnboardingError | null> => {
          if (!Number.isInteger(index) || index < 0 || index >= options.length) return null
          try {
            const parent = await pick(index === 0 ? undefined : clouds[index - 1])
            if (!parent) return null
            const target = dataDirFor(parent)
            // An existing justatxt folder (synced from another Mac) is used as it is.
            await fs.mkdir(target, { recursive: true })
            await setDataDir(target)
          } catch (e: any) {
            return isPermissionError(e)
              ? {
                  permission: true,
                  message:
                    'macOS is blocking access to this folder. Allow Just a txt in System Settings → Privacy & Security → Files and Folders, then choose it again.'
                }
              : { permission: false, message: `Could not use this folder: ${e?.message ?? String(e)}` }
          }
          finish(true)
          return null
        }
      }
    }
  )
  return chosen === true
}

/**
 * Makes sure the data folder can be used before the app starts working with it. macOS asks for
 * access only once: after a "Don't Allow" the app has to explain where to change that, so a
 * screen walks the user through it. Returns false when the user closed it (the app is quitting).
 */
export async function ensureDataFolder(): Promise<boolean> {
  /** null when the folder is usable now. */
  const check = async (): Promise<BlockedScreen | null> => {
    try {
      await ensureDir()
      return null
    } catch (e: any) {
      return {
        kind: 'blocked',
        folder: pretty(dataDir()),
        permission: isPermissionError(e),
        message: e?.message ?? String(e)
      }
    }
  }
  let blocked = await check()
  if (!blocked) return true

  const fixed = await runSetupWindow<true>(
    () => blocked!,
    (w, finish) => {
      const recheck = async (): Promise<BlockedScreen | null> => {
        blocked = await check()
        if (!blocked) finish(true)
        return blocked
      }
      return {
        'setup-retry': recheck,
        'setup-pick-other': async (): Promise<BlockedScreen | null> => {
          const picked = await pickFolder(os.homedir(), w)
          if (!picked) return null
          // setDataDir creates the folder; if that fails, recheck reports on the new one
          await setDataDir(dataDirFor(picked)).catch(() => {})
          return recheck()
        }
      }
    }
  )
  return fixed === true
}
