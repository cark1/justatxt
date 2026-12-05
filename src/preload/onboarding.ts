import { contextBridge, ipcRenderer } from 'electron'

export interface OnboardingOption {
  kind: 'folder' | 'cloud'
  label: string
  detail: string
}

export interface OnboardingError {
  message: string
  /** macOS refused access: the fix is in System Settings, not in the app. */
  permission: boolean
}

/** First launch: where should the files go? */
export interface WelcomeScreen {
  kind: 'welcome'
  options: OnboardingOption[]
}

/** The data folder cannot be used: explain how to fix it. */
export interface BlockedScreen {
  kind: 'blocked'
  /** The folder, shortened for display. */
  folder: string
  /** macOS privacy protection is refusing access (as opposed to any other failure). */
  permission: boolean
  /** The underlying error, shown when it is not a permission problem. */
  message: string
}

export type SetupScreen = WelcomeScreen | BlockedScreen

const onboarding = {
  screen: (): Promise<SetupScreen> => ipcRenderer.invoke('setup-screen'),
  /** Resolves with what went wrong, or null when the choice was cancelled; on success the window just closes. */
  choose: (index: number): Promise<OnboardingError | null> => ipcRenderer.invoke('setup-choose', index),
  /** Tries the folder again; resolves with the problem if it is still there (on success the window closes). */
  retry: (): Promise<BlockedScreen | null> => ipcRenderer.invoke('setup-retry'),
  /** Lets the user pick a different folder; resolves like retry, or null when cancelled. */
  pickOther: (): Promise<BlockedScreen | null> => ipcRenderer.invoke('setup-pick-other'),
  /** Opens the macOS privacy settings where access to folders is granted. */
  openPrivacySettings: () => ipcRenderer.send('setup-privacy')
}

export type OnboardingApi = typeof onboarding

contextBridge.exposeInMainWorld('onboarding', onboarding)
