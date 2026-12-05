import type { OnboardingApi, OnboardingOption } from '../../preload/onboarding'

declare global {
  interface Window {
    onboarding?: OnboardingApi
  }
}

// Opened in a plain browser (npm run dev → /onboarding.html) there is no preload: show sample choices.
const api: OnboardingApi = window.onboarding ?? {
  options: async () => [
    { kind: 'folder', label: 'Choose a folder…', detail: 'Anywhere on this Mac' },
    { kind: 'cloud', label: 'Google Drive', detail: 'Backed up and synced across your Macs' },
    { kind: 'cloud', label: 'iCloud Drive', detail: 'Backed up and synced across your Macs' },
    { kind: 'cloud', label: 'Dropbox', detail: 'Backed up and synced across your Macs' }
  ],
  choose: async () => 'This is only a preview.'
}

const ICONS: Record<OnboardingOption['kind'], string> = {
  folder:
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4.2l2 2.2h8.8A1.5 1.5 0 0 1 21 9.7v7.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>',
  cloud:
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M7 18.5a4 4 0 0 1-.6-7.96 5.5 5.5 0 0 1 10.74-1.1A4.6 4.6 0 0 1 17.5 18.5z"/></svg>'
}

const list = document.getElementById('ob-options')!
const error = document.getElementById('ob-error')!

function setBusy(busy: boolean): void {
  for (const b of list.querySelectorAll('button')) b.disabled = busy
}

async function choose(index: number): Promise<void> {
  error.hidden = true
  setBusy(true)
  // On success the main process closes this window, so only failures come back here.
  const message = await api.choose(index)
  setBusy(false)
  if (message) {
    error.textContent = message
    error.hidden = false
  }
}

async function init(): Promise<void> {
  const options = await api.options()
  options.forEach((o, i) => {
    const b = document.createElement('button')
    b.className = 'ob-option'
    b.innerHTML = ICONS[o.kind]
    const text = document.createElement('span')
    text.className = 'ob-option-text'
    const label = document.createElement('span')
    label.className = 'ob-option-label'
    label.textContent = o.label
    const detail = document.createElement('span')
    detail.className = 'ob-option-detail'
    detail.textContent = o.detail
    text.append(label, detail)
    b.append(text)
    b.addEventListener('click', () => void choose(i))
    list.append(b)
  })
  document.body.dataset.ready = '1'
}

/** The window is loaded hidden and shown once sized: wave only when it can be seen. */
function wave(): void {
  const start = () => setTimeout(() => document.getElementById('ob-wave')?.classList.add('is-waving'), 350)
  if (document.visibilityState === 'visible') start()
  else document.addEventListener('visibilitychange', start, { once: true })
}

void init()
wave()
