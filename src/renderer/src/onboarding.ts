import type { BlockedScreen, OnboardingApi, OnboardingOption, SetupScreen } from '../../preload/onboarding'

declare global {
  interface Window {
    onboarding?: OnboardingApi
  }
}

// Opened in a plain browser (npm run dev → /onboarding.html, or /onboarding.html?blocked) there is
// no preload: show sample content.
const SAMPLE_BLOCKED: BlockedScreen = {
  kind: 'blocked',
  folder: '~/Library/Mobile Documents/com~apple~CloudDocs/justatxt',
  permission: true,
  message: ''
}
const SAMPLE: SetupScreen = location.search.includes('blocked')
  ? SAMPLE_BLOCKED
  : {
      kind: 'welcome',
      options: [
        { kind: 'folder', label: 'Choose a folder…', detail: 'Anywhere on this Mac' },
        { kind: 'cloud', label: 'Google Drive', detail: 'Backed up and synced across your Macs' },
        { kind: 'cloud', label: 'iCloud Drive', detail: 'Backed up and synced across your Macs' },
        { kind: 'cloud', label: 'Dropbox', detail: 'Backed up and synced across your Macs' }
      ]
    }
const api: OnboardingApi = window.onboarding ?? {
  screen: async () => SAMPLE,
  choose: async () => ({ message: 'This is only a preview.', permission: true }),
  retry: async () => SAMPLE_BLOCKED,
  pickOther: async () => null,
  openPrivacySettings: () => {}
}

const $ = (id: string) => document.getElementById(id)!

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  e.className = className
  e.textContent = text
  return e
}

// ---------- first launch ----------

const ICONS: Record<OnboardingOption['kind'], string> = {
  folder:
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4.2l2 2.2h8.8A1.5 1.5 0 0 1 21 9.7v7.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>',
  cloud:
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M7 18.5a4 4 0 0 1-.6-7.96 5.5 5.5 0 0 1 10.74-1.1A4.6 4.6 0 0 1 17.5 18.5z"/></svg>'
}

function showWelcome(options: OnboardingOption[]): void {
  const list = $('ob-options')
  const setBusy = (busy: boolean) => {
    for (const b of list.querySelectorAll('button')) b.disabled = busy
  }
  const choose = async (index: number) => {
    $('ob-error').hidden = true
    setBusy(true)
    // On success the main process closes this window, so only failures come back here.
    const failure = await api.choose(index)
    setBusy(false)
    if (failure) {
      $('ob-error-text').textContent = failure.message
      $('ob-privacy').hidden = !failure.permission
      $('ob-error').hidden = false
    }
  }
  options.forEach((o, i) => {
    const b = el('button', 'ob-option')
    b.innerHTML = ICONS[o.kind]
    const text = el('span', 'ob-option-text')
    text.append(el('span', 'ob-option-label', o.label), el('span', 'ob-option-detail', o.detail))
    b.append(text)
    b.addEventListener('click', () => void choose(i))
    list.append(b)
  })
  $('ob-privacy').addEventListener('click', () => api.openPrivacySettings())
  $('ob-welcome').hidden = false
  whenVisible(() => $('ob-wave').classList.add('is-waving'))
}

// ---------- the folder cannot be opened ----------

/** A phrase the user can click, inside the text of a step. */
function link(text: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', 'ob-inline', text)
  b.addEventListener('click', onClick)
  return b
}

/** Confetti of despair: a handful of 😩 fly off `from` and fade away. */
function despair(from: HTMLElement): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const r = from.getBoundingClientRect()
  for (let i = 0; i < 12; i++) {
    const face = el('span', 'ob-confetti', '😩')
    face.style.left = `${r.left + r.width / 2}px`
    face.style.top = `${r.top + r.height / 2}px`
    document.body.append(face)
    // thrown upwards in a fan, then falling a little while fading
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1
    const reach = 50 + Math.random() * 80
    const dx = Math.cos(angle) * reach
    const dy = Math.sin(angle) * reach
    // little rotation, so the face stays readable
    const turn = (Math.random() - 0.5) * 50
    const size = 0.7 + Math.random() * 0.7
    const at = (x: number, y: number, deg: number, scale: number) =>
      `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) rotate(${deg}deg) scale(${scale})`
    face.animate(
      [
        { transform: at(0, 0, 0, size * 0.5), opacity: 1 },
        { transform: at(dx * 0.8, dy, turn * 0.7, size), opacity: 1, offset: 0.6 },
        { transform: at(dx, dy + 45, turn, size), opacity: 0 }
      ],
      { duration: 1600 + Math.random() * 700, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' }
    ).onfinish = () => face.remove()
  }
}

type Attempt = 'retry' | 'other'

function showBlocked(first: BlockedScreen): void {
  const steps = $('ob-steps')

  /** Which steps the user has ticked; kept when the steps are redrawn after a failed attempt. */
  let ticked: boolean[] = []
  /** The clickable phrases of the last step; rebuilt on every render. */
  const links = {} as Record<Attempt, HTMLButtonElement>

  const run = async (which: Attempt) => {
    for (const b of steps.querySelectorAll('button')) b.disabled = true
    // On success the main process closes this window.
    const screen = await (which === 'retry' ? api.retry() : api.pickOther())
    for (const b of steps.querySelectorAll('button')) b.disabled = false
    if (!screen) return
    render(screen)
    links[which].classList.add('is-shaking')
    despair(links[which])
  }

  const render = (screen: BlockedScreen) => {
    $('ob-folder').textContent = screen.folder
    steps.replaceChildren()
    const ticks: ((on: boolean) => void)[] = []
    // Steps look like the app's own todo items: a checkbox to tick off, purely for the user's benefit.
    const step = (...parts: (string | HTMLElement)[]) => {
      const i = ticks.length
      const li = document.createElement('li')
      const box = el('span', 'cm-checkbox')
      box.setAttribute('role', 'checkbox')
      box.tabIndex = 0
      const body = el('div', '')
      body.append(...parts)
      const set = (on: boolean) => {
        ticked[i] = on
        box.classList.toggle('is-done', on)
        box.setAttribute('aria-checked', String(on))
        body.classList.toggle('cm-done', on)
      }
      box.addEventListener('click', () => set(!ticked[i]))
      box.addEventListener('keydown', (e) => {
        if (e.key !== ' ' && e.key !== 'Enter') return
        e.preventDefault()
        set(!ticked[i])
      })
      set(!!ticked[i])
      ticks.push(set)
      li.append(box, body)
      steps.append(li)
    }
    if (screen.permission) {
      const openSettings = () => {
        api.openPrivacySettings()
        ticks[0](true)
      }
      step('macOS is blocking access to this folder. ', link('Open the privacy settings', openSettings), '.')
      step('Under Files and Folders, find Just a txt and switch this folder on.')
      step('Come back here. If macOS asks, reopen the app.')
    } else {
      step('Check that the folder’s location is available: its disk is connected, or its cloud app is running.')
      if (screen.message) step(`If it keeps failing, this is what macOS says: ${screen.message}`)
    }
    links.retry = link('Try again', () => void run('retry'))
    links.other = link('choose another folder', () => void run('other'))
    step(links.retry, ' or ', links.other, '.')
    ticked.length = ticks.length
  }

  render(first)
  $('ob-blocked').hidden = false
}

/** The window is loaded hidden and shown once sized: animate only when it can be seen. */
function whenVisible(fn: () => void): void {
  const start = () => setTimeout(fn, 350)
  if (document.visibilityState === 'visible') start()
  else document.addEventListener('visibilitychange', start, { once: true })
}

async function init(): Promise<void> {
  const screen = await api.screen()
  if (screen.kind === 'welcome') showWelcome(screen.options)
  else showBlocked(screen)
  document.body.dataset.ready = '1'
}

void init()
