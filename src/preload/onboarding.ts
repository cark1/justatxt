import { contextBridge, ipcRenderer } from 'electron'

export interface OnboardingOption {
  kind: 'folder' | 'cloud'
  label: string
  detail: string
}

const onboarding = {
  options: (): Promise<OnboardingOption[]> => ipcRenderer.invoke('onboarding-options'),
  /** Resolves with an error message, or null when the choice was cancelled; on success the window just closes. */
  choose: (index: number): Promise<string | null> => ipcRenderer.invoke('onboarding-choose', index)
}

export type OnboardingApi = typeof onboarding

contextBridge.exposeInMainWorld('onboarding', onboarding)
