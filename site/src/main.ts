import '../../src/renderer/src/styles.css'
import './site.css'
import { createEditor } from '../../src/renderer/src/editor/editor'
import { createTune } from './tune'

/** The demo file: it explains the app by being an example of it. */
const WELCOME = `# 👋 Start here
- [ ] Click a checkbox to complete a task
- [ ] A completed task leaves the file: what you see is what is left to do
- [ ] Press Enter at the end of this line to add a task

# ✍️ Write
- [ ] Type # at the start of a line for a new group
- [ ] Type [] to start a new task
- [ ] Shift + Enter adds a second line
  to the same task, like this one
- [ ] Type -> and it turns into an arrow
- [ ] Select a word and paste a URL to make a [link](https://github.com/cark1/justatxt)

# 🗂️ Organize
- [ ] Drag the handle on the right of a line to reorder
- [ ] ⌘↑ and ⌘↓ move a task, or a whole group from its title
- [ ] ⌘↵ checks the task under the cursor

# 📄 It's just a txt
- [ ] Every file is plain Markdown saved as .txt
- [ ] Open it anywhere: TextEdit, Obsidian, VS Code
- [ ] Lives in the menu bar and opens instantly
- [ ] Download it for your Mac → [Just a txt](https://github.com/cark1/justatxt/releases/latest/download/Just-a-txt-mac-arm64.dmg)
`

/** The app's own todo list: what's next. */
const ROADMAP = `# 🚀 Todo
- [ ] Allow nested tasks?
- [ ] Templates → create + use
- [ ] Font size → 3 steps
`

/** The website's own list. */
const WEBSITE = `# 🌐 Website
- [ ] Easter eggs in the menu bar and in the site menu
- [ ] Align the files
- [ ] Test on mobile
- [ ] Optimize for SEO / GEO
`

interface DemoFile {
  id: string
  name: string
  content: string
  /** Set when the file was dragged out of the folder onto the desktop. */
  desk?: { x: number; y: number }
}

const inFolder = (f: DemoFile) => !f.desk

const defaults = (): DemoFile[] => [
  { id: 'welcome', name: 'Welcome', content: WELCOME },
  { id: 'justatxt', name: 'Just a txt', content: ROADMAP },
  { id: 'website', name: 'Website', content: WEBSITE }
]

// Nothing the visitor does is kept: a refresh puts the demo back as it was. Only the light/dark
// choice is remembered.
const write = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k)
    else localStorage.setItem(k, v)
  } catch {}
}
// earlier versions of the demo saved its state: leave nothing of it behind
try {
  for (const k of Object.keys(localStorage))
    if (k.startsWith('justatxt-demo-') && k !== 'justatxt-demo-theme') localStorage.removeItem(k)
} catch {}

let files: DemoFile[] = defaults()
let trash: DemoFile[] = []

/** The justatxt folder itself can be dragged to the Trash, with everything in it. */
let folderTrashed = false

const desktop = document.getElementById('desktop')!
const isWide = () => matchMedia('(min-width: 900px)').matches

/** On a phone the page scrolls: what was just opened is brought into view. */
function reveal(el: HTMLElement) {
  if (isWide()) return
  requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
}

// ---------- press-and-drag: a press that moves becomes a drag, otherwise it's a click ----------

interface DragHandlers {
  /** Called with the original pointerdown, once the press turns into a drag. */
  start?: (down: PointerEvent) => void
  move: (e: PointerEvent) => void
  end: (e: PointerEvent) => void
}

// The click that the browser fires right after a drag's release must not count as a click.
let lastDragEnd = -Infinity
window.addEventListener(
  'click',
  (e) => {
    if (performance.now() - lastDragEnd < 120) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  },
  true
)

function pressDrag(el: HTMLElement, h: DragHandlers) {
  // the browser's own image/text drag would cancel our pointer stream halfway
  el.addEventListener('dragstart', (e) => e.preventDefault())
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    const sx = e.clientX
    const sy = e.clientY
    let dragging = false
    // listen on window: fast moves leave the element before a drag is even recognised
    const move = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return
        dragging = true
        document.body.classList.add('is-dragging')
        h.start?.(e) // the press point: where the user grabbed the element
      }
      h.move(ev)
    }
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (!dragging) return
      document.body.classList.remove('is-dragging')
      h.move(ev) // the release point is the final position
      h.end(ev)
      lastDragEnd = performance.now()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  })
}

const hit = (el: HTMLElement, e: PointerEvent) => {
  if (el.hidden) return false
  const r = el.getBoundingClientRect()
  return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
}

/** Drag a file icon with a ghost; `targets` light up when hovered and receive the drop. */
function dragFile(
  b: HTMLElement,
  f: DemoFile,
  targets: () => { el: HTMLElement; drop: (f: DemoFile) => void }[],
  elsewhere?: (f: DemoFile, e: PointerEvent) => void
) {
  let ghost: HTMLElement | null = null
  let over: HTMLElement | null = null
  pressDrag(b, {
    start: () => {
      ghost = b.cloneNode(true) as HTMLElement
      ghost.classList.add('file-ghost')
      document.body.append(ghost)
      b.classList.add('is-dragged')
    },
    move: (e) => {
      ghost!.style.translate = `${e.clientX - 48}px ${e.clientY - 36}px`
      const t = targets().find((t) => hit(t.el, e))?.el ?? null
      if (t !== over) {
        over?.classList.remove('drop-target')
        t?.classList.add('drop-target')
        over = t
      }
    },
    end: (e) => {
      ghost?.remove()
      ghost = null
      b.classList.remove('is-dragged')
      over?.classList.remove('drop-target')
      over = null
      const t = targets().find((t) => hit(t.el, e))
      if (t) t.drop(f)
      else elsewhere?.(f, e)
    }
  })
}

// ---------- desktop windows: click to bring to front, drag by the title bar ----------

// "Keep on top" windows live in a higher band, so ordinary windows never cover them
let zTop = 10
let zPinned = 5000
const raise = (el: HTMLElement) => (el.style.zIndex = String(el.dataset.pinned ? ++zPinned : ++zTop))

/**
 * Drag a window by its bar, keeping it reachable: the title bar can never go above the
 * desktop (under the menu bar) or off-screen, so the window can always be grabbed again.
 */
function desktopWindow(win: HTMLElement, bar: HTMLElement) {
  let offset = { x: 0, y: 0 }
  win.addEventListener('pointerdown', () => raise(win), true)
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, input, .menu')) return
    if (!isWide()) return
    const r = win.getBoundingClientRect()
    const base = { left: r.left - offset.x, top: r.top - offset.y }
    const area = desktop.getBoundingClientRect()
    const start = { x: e.clientX - offset.x, y: e.clientY - offset.y }
    bar.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => {
      let x = ev.clientX - start.x
      let y = ev.clientY - start.y
      const keep = 90 // px of the window that must stay on screen sideways
      x = Math.min(Math.max(x, area.left - base.left - r.width + keep), area.right - base.left - keep)
      y = Math.min(Math.max(y, area.top - base.top), area.bottom - base.top - 40)
      offset = { x, y }
      win.style.translate = `${x}px ${y}px`
    }
    const up = () => {
      bar.removeEventListener('pointermove', move)
      bar.removeEventListener('pointerup', up)
    }
    bar.addEventListener('pointermove', move)
    bar.addEventListener('pointerup', up)
  })
}

// ---------- app windows: one per document, like the real app ----------

interface AppWin {
  file: DemoFile
  el: HTMLElement
  editor: ReturnType<typeof createEditor>
}

const openWins = new Map<string, AppWin>()
const slot = document.getElementById('win-slot')!
const tpl = document.getElementById('app-window') as HTMLTemplateElement
let cascade = 0

function setWinTitle(w: AppWin) {
  w.el.querySelector('.title-text')!.textContent = w.file.name
}

function focusWin(w: AppWin) {
  raise(w.el)
  document.title = `${w.file.name} — Just a txt`
}

function openAppWindow(file: DemoFile): AppWin {
  const existing = openWins.get(file.id)
  if (existing) {
    focusWin(existing)
    return existing
  }
  const el = tpl.content.firstElementChild!.cloneNode(true) as HTMLElement
  // windows cascade from the slot's corner, as macOS does for new windows
  const step = openWins.size === 0 ? 0 : (cascade = (cascade % 6) + 1)
  if (openWins.size === 0) cascade = 0
  el.style.left = `${step * 26}px`
  el.style.top = `${step * 26}px`
  slot.append(el)

  const w: AppWin = {
    file,
    el,
    editor: createEditor(el.querySelector<HTMLElement>('.editor')!, {
      onChange: () => {
        file.content = w.editor.text()
        if (rawFile === file && document.activeElement !== rawBody) rawBody.value = file.content
      },
      newFile: () => newDemoFile(),
      openLink: (url) => window.open(url, '_blank', 'noopener')
    })
  }
  w.editor.load(file.content)
  w.editor.view.contentDOM.blur()
  setWinTitle(w)
  openWins.set(file.id, w)

  // title: double-click to rename
  const titleText = el.querySelector<HTMLElement>('.title-text')!
  const titleInput = el.querySelector<HTMLInputElement>('.title-input')!
  const startRename = () => {
    titleInput.value = file.name
    titleText.hidden = true
    titleInput.hidden = false
    titleInput.focus()
    titleInput.select()
  }
  titleText.addEventListener('dblclick', startRename)
  titleInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') titleInput.blur()
    if (e.key === 'Escape') {
      titleInput.value = file.name
      titleInput.blur()
    }
  })
  titleInput.addEventListener('blur', () => {
    const v = titleInput.value.trim()
    if (v && v !== file.name) {
      file.name = v
      setWinTitle(w)
      if (rawFile === file) rawTitle.textContent = `${v}.txt`
      renderFileLists()
      focusWin(w)
    }
    titleInput.hidden = true
    titleText.hidden = false
  })

  // ⋯ menu
  const moreBtn = el.querySelector<HTMLElement>('.more')!
  const moreMenu = el.querySelector<HTMLElement>('.more-menu')!
  moreBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    const open = moreMenu.hidden
    closeMenus()
    moreMenu.hidden = !open
  })
  moreMenu.addEventListener('click', (e) => {
    const action = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action
    if (action === 'rename') startRename()
    if (action === 'pin') {
      const on = !el.dataset.pinned
      if (on) el.dataset.pinned = '1'
      else delete el.dataset.pinned
      moreMenu.querySelector('[data-action="pin"]')!.setAttribute('aria-checked', String(on))
      raise(el)
    }
    if (action === 'finder') {
      showFolder()
      openRaw(file)
    }
    if (action === 'trash') moveToTrash(file)
    if (action === 'close') closeAppWindow(w)
  })
  el.querySelector('.close')!.addEventListener('click', () => closeAppWindow(w))

  desktopWindow(el, el.querySelector<HTMLElement>('.titlebar')!)
  focusWin(w)
  renderFileLists()
  return w
}

function closeAppWindow(w: AppWin) {
  w.editor.view.destroy()
  w.el.remove()
  openWins.delete(w.file.id)
  // like the app: closing an empty file deletes it
  if (!w.file.content.trim() && files.includes(w.file)) {
    files = files.filter((f) => f !== w.file)
  }
  const front = [...openWins.values()].sort((x, y) => +y.el.style.zIndex - +x.el.style.zIndex)[0]
  document.title = front ? `${front.file.name} — Just a txt` : 'Just a txt — friendly todo lists, saved as plain .txt files'
  renderFileLists()
}

// ---------- the justatxt folder: desktop icon, Finder-style window, menu bar list ----------

const finder = document.getElementById('finder')!
const finderGrid = document.getElementById('finder-grid')!
const trayFiles = document.getElementById('tray-files')!
const docIcon = `<svg viewBox="0 0 40 48" width="44" height="52" aria-hidden="true"><path d="M4 3h22l10 10v32H4z" fill="var(--doc-bg)" stroke="var(--doc-line)" stroke-width="1.2"/><path d="M26 3v10h10" fill="var(--doc-fold)" stroke="var(--doc-line)" stroke-width="1.2" stroke-linejoin="round"/><path d="M10 22h20M10 28h20M10 34h13" stroke="var(--doc-text)" stroke-width="1.6" stroke-linecap="round"/></svg>`

function renderFileLists() {
  finderGrid.replaceChildren(
    ...files.filter(inFolder).map((f) => {
      const b = document.createElement('button')
      b.className = 'file' + (f === rawFile ? ' is-open' : '')
      b.innerHTML = `${docIcon}<span></span>`
      b.querySelector('span')!.textContent = `${f.name}.txt`
      b.addEventListener('click', () => (openRaw(f), reveal(rawWin)))
      dragFile(
        b,
        f,
        () => [
          { el: trashIcon, drop: moveToTrash },
          { el: trashWin, drop: moveToTrash },
          { el: finder, drop: () => {} } // dropped back where it was
        ],
        dropOnDesktop
      )
      return b
    })
  )
  renderDesktopFiles()
  // like the real menu bar menu: the files in the justatxt folder, checked when open
  trayFiles.replaceChildren(
    ...(folderTrashed ? [] : files.filter(inFolder)).map((f) => {
      const b = document.createElement('button')
      b.setAttribute('role', 'menuitemcheckbox')
      b.setAttribute('aria-checked', String(openWins.has(f.id)))
      b.innerHTML = '<span class="check">✓</span><span></span>'
      b.lastElementChild!.textContent = f.name
      b.addEventListener('click', () => reveal(openAppWindow(f).el))
      return b
    })
  )
}

// ---------- TextEdit-style window: the same file, as the plain text it really is ----------

const rawWin = document.getElementById('textedit')!
const rawTitle = document.getElementById('textedit-title')!
const rawBody = document.getElementById('textedit-body') as HTMLTextAreaElement
let rawFile: DemoFile | null = null

function openRaw(f: DemoFile) {
  rawFile = f
  rawTitle.textContent = `${f.name}.txt`
  rawBody.value = f.content
  rawWin.hidden = false
  raise(rawWin)
  renderFileLists()
}

// typing here is an "external" edit: an open app window picks it up, like the real app does
rawBody.addEventListener('input', () => {
  if (!rawFile) return
  rawFile.content = rawBody.value
  openWins.get(rawFile.id)?.editor.replaceExternal(rawBody.value)
})

document.getElementById('textedit-close')!.addEventListener('click', () => {
  rawWin.hidden = true
  rawFile = null
  renderFileLists()
})

const folderIcon = document.getElementById('folder')!
const showFolder = () => {
  restoreFolder()
  folderIcon.classList.add('is-selected')
  finder.hidden = false
  raise(finder)
  reveal(finder)
}
folderIcon.addEventListener('click', (e) => {
  e.stopPropagation()
  showFolder()
})
document.getElementById('finder-close')!.addEventListener('click', () => {
  finder.hidden = true
  folderIcon.classList.remove('is-selected')
})

// ---------- files on the desktop (dragged out of the folder) ----------

const deskFiles = document.getElementById('desk-files')!

function clampToDesktop(x: number, y: number, w = 96, h = 86) {
  const d = desktop.getBoundingClientRect()
  return { x: Math.min(Math.max(x, 0), d.width - w), y: Math.min(Math.max(y, 0), d.height - h) }
}

function dropOnDesktop(f: DemoFile, e: PointerEvent) {
  const d = desktop.getBoundingClientRect()
  if (!hit(desktop, e)) return
  f.desk = clampToDesktop(e.clientX - d.left - 48, e.clientY - d.top - 30)
  closeFileWindows(f)
  renderFileLists()
}

function renderDesktopFiles() {
  deskFiles.replaceChildren(
    ...files
      .filter((f) => f.desk)
      .map((f) => {
        const b = document.createElement('button')
        b.className = 'desk-icon desk-file' + (f === rawFile ? ' is-selected' : '')
        b.innerHTML = `${docIcon}<span></span>`
        b.querySelector('span')!.textContent = `${f.name}.txt`
        b.style.left = `${f.desk!.x}px`
        b.style.top = `${f.desk!.y}px`
        b.addEventListener('click', () => (openRaw(f), reveal(rawWin)))
        let grab = { x: 0, y: 0 }
        let from = { x: 0, y: 0 }
        let over: HTMLElement | null = null
        const targets = () => [
          { el: trashIcon, drop: moveToTrash },
          { el: trashWin, drop: moveToTrash },
          { el: folderIcon, drop: (f: DemoFile) => delete f.desk },
          { el: finder, drop: (f: DemoFile) => delete f.desk }
        ]
        pressDrag(b, {
          start: (down) => {
            const r = b.getBoundingClientRect()
            grab = { x: down.clientX - r.left, y: down.clientY - r.top }
            from = { x: down.clientX, y: down.clientY }
            b.classList.add('is-moving')
          },
          move: (e) => {
            const d = desktop.getBoundingClientRect()
            const p = clampToDesktop(e.clientX - d.left - grab.x, e.clientY - d.top - grab.y, b.offsetWidth, b.offsetHeight)
            if (isWide()) {
              b.style.left = `${p.x}px`
              b.style.top = `${p.y}px`
            } else {
              // on a phone the icons sit in a row: this one follows the finger until it is dropped
              b.style.translate = `${e.clientX - from.x}px ${e.clientY - from.y}px`
            }
            const t = targets().find((t) => hit(t.el, e))?.el ?? null
            if (t !== over) {
              over?.classList.remove('drop-target')
              t?.classList.add('drop-target')
              over = t
            }
          },
          end: (e) => {
            over?.classList.remove('drop-target')
            over = null
            b.classList.remove('is-moving')
            b.style.translate = ''
            const t = targets().find((t) => hit(t.el, e))
            if (t) t.drop(f)
            else if (isWide()) f.desk = { x: parseFloat(b.style.left), y: parseFloat(b.style.top) }
            renderFileLists()
          }
        })
        return b
      })
  )
}

// ---------- Trash: Move to Trash really moves the file here; click a file to put it back ----------

const trashIcon = document.getElementById('trash')!
const trashWin = document.getElementById('trash-win')!
const trashGrid = document.getElementById('trash-grid')!
const trashHint = document.getElementById('trash-hint')!

/** A file leaving the justatxt folder (to the Trash or the desktop) closes its windows. */
function closeFileWindows(f: DemoFile) {
  const w = openWins.get(f.id)
  if (w) closeAppWindow(w)
  if (rawFile === f) {
    rawWin.hidden = true
    rawFile = null
  }
}

function moveToTrash(f: DemoFile) {
  closeFileWindows(f)
  files = files.filter((x) => x !== f)
  delete f.desk
  trash.push(f)
  renderFileLists()
  renderTrash()
  trashIcon.classList.remove('bump')
  void trashIcon.offsetWidth // restart the little "dropped in" animation
  trashIcon.classList.add('bump')
}

/** The whole folder goes to the Trash: its lists close and leave the menu bar until it is back. */
function trashFolder() {
  folderTrashed = true
  files.filter(inFolder).forEach(closeFileWindows)
  finder.hidden = true
  folderIcon.classList.remove('is-selected')
  folderIcon.hidden = true
  renderFileLists()
  renderTrash()
  trashIcon.classList.remove('bump')
  void trashIcon.offsetWidth
  trashIcon.classList.add('bump')
}

function restoreFolder() {
  if (!folderTrashed) return
  folderTrashed = false
  folderIcon.hidden = false
  renderFileLists()
  renderTrash()
}

function putBack(f: DemoFile) {
  restoreFolder()
  trash = trash.filter((x) => x !== f)
  delete f.desk
  files.push(f)
  renderFileLists()
  renderTrash()
}

function renderTrash() {
  const full = trash.length > 0 || folderTrashed
  trashIcon.classList.toggle('is-full', full)
  const folderItem: HTMLElement[] = []
  if (folderTrashed) {
    const b = document.createElement('button')
    b.className = 'file'
    b.title = 'Put back'
    b.innerHTML = `${folderIcon.querySelector('svg')!.outerHTML}<span>justatxt</span>`
    b.addEventListener('click', restoreFolder)
    folderItem.push(b)
  }
  trashGrid.replaceChildren(
    ...folderItem,
    ...trash.map((f) => {
      const b = document.createElement('button')
      b.className = 'file'
      b.title = 'Put back'
      b.innerHTML = `${docIcon}<span></span>`
      b.querySelector('span')!.textContent = `${f.name}.txt`
      b.addEventListener('click', () => putBack(f))
      dragFile(
        b,
        f,
        () => [
          { el: folderIcon, drop: putBack },
          { el: finder, drop: putBack },
          { el: trashWin, drop: () => {} }
        ],
        (f, e) => {
          putBack(f)
          dropOnDesktop(f, e)
        }
      )
      return b
    })
  )
  trashHint.textContent = full ? 'Click an item to put it back.' : 'The Trash is empty.'
  ;(document.getElementById('trash-empty') as HTMLButtonElement).disabled = !full
}

trashIcon.addEventListener('click', (e) => {
  e.stopPropagation()
  trashWin.hidden = false
  raise(trashWin)
  reveal(trashWin)
})
document.getElementById('trash-close')!.addEventListener('click', () => (trashWin.hidden = true))
document.getElementById('trash-empty')!.addEventListener('click', () => {
  trash = []
  if (folderTrashed) {
    // the lists in the folder are gone with it; like the app, the demo makes a new empty folder
    files = files.filter((f) => f.desk)
    folderTrashed = false
    folderIcon.hidden = false
    renderFileLists()
  }
  renderTrash()
})

// ---------- desktop icons: drag them anywhere on the desktop ----------

function placeIcon(icon: HTMLElement, x: number, y: number) {
  const d = desktop.getBoundingClientRect()
  const w = icon.offsetWidth
  const h = icon.offsetHeight
  x = Math.min(Math.max(x, 0), d.width - w)
  y = Math.min(Math.max(y, 0), d.height - h)
  icon.style.left = `${x}px`
  icon.style.top = `${y}px`
  icon.style.right = 'auto'
  icon.style.bottom = 'auto'
  return { x, y }
}

for (const icon of [folderIcon, trashIcon]) {
  let grab = { x: 0, y: 0 }
  // on a phone the icons keep their place in the page and are moved from there
  let shift = { x: 0, y: 0 }
  let home = { left: 0, top: 0 }
  // where the icon was when the drag began: the folder goes back there if it is dropped on the Trash
  let before = { left: '', top: '', right: '', bottom: '', translate: '', shift }
  let over: HTMLElement | null = null
  const trashUnder = (e: PointerEvent) =>
    icon === folderIcon ? ([trashIcon, trashWin].find((t) => hit(t, e)) ?? null) : null
  matchMedia('(min-width: 900px)').addEventListener('change', () => {
    shift = { x: 0, y: 0 }
    icon.style.translate = ''
  })
  pressDrag(icon, {
    start: (e) => {
      const r = icon.getBoundingClientRect()
      grab = { x: e.clientX - r.left, y: e.clientY - r.top }
      home = { left: r.left - shift.x, top: r.top - shift.y }
      const st = icon.style
      before = { left: st.left, top: st.top, right: st.right, bottom: st.bottom, translate: st.translate, shift }
      icon.classList.add('is-selected')
    },
    move: (e) => {
      const d = desktop.getBoundingClientRect()
      const t = trashUnder(e)
      if (t !== over) {
        over?.classList.remove('drop-target')
        t?.classList.add('drop-target')
        over = t
      }
      if (!isWide()) {
        const x = Math.min(Math.max(e.clientX - grab.x, d.left), d.right - icon.offsetWidth)
        const y = Math.min(Math.max(e.clientY - grab.y, d.top), d.bottom - icon.offsetHeight)
        shift = { x: x - home.left, y: y - home.top }
        icon.style.translate = `${shift.x}px ${shift.y}px`
        return
      }
      placeIcon(icon, e.clientX - d.left - grab.x, e.clientY - d.top - grab.y)
    },
    end: (e) => {
      over?.classList.remove('drop-target')
      over = null
      if (trashUnder(e)) {
        const { shift: was, ...style } = before
        Object.assign(icon.style, style)
        shift = was
        trashFolder()
      }
    }
  })
}

desktopWindow(finder, finder.querySelector('.finder-bar')!)
desktopWindow(trashWin, trashWin.querySelector('.finder-bar')!)
desktopWindow(rawWin, rawWin.querySelector('.finder-bar')!)

// ---------- New file (works in the demo too) and the "it's a demo" notice ----------

function newDemoFile() {
  restoreFolder() // like the app: a new list needs its folder
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  const base = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`
  let name = base
  for (let i = 2; files.some((f) => f.name === name); i++) name = `${base}-${i}`
  const f: DemoFile = { id: `f${Date.now()}`, name, content: '' }
  files.push(f)
  const w = openAppWindow(f)
  w.editor.view.focus()
  reveal(w.el)
}

const toast = document.getElementById('toast')!
let toastTimer: number | undefined
/** For what a website can't really do (change folder, open at login, quit…). */
function showDemoNotice() {
  toast.hidden = false
  toast.classList.remove('show')
  void toast.offsetWidth
  toast.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (toast.hidden = true), 4500)
}
toast.addEventListener('click', (e) => {
  if (!(e.target as HTMLElement).closest('a')) toast.hidden = true
})

// ---------- menus ----------

const trayBtn = document.getElementById('tray')!
const trayMenu = document.getElementById('tray-menu')!
const volumeBtn = document.getElementById('volume')!
const volumePop = document.getElementById('volume-pop')!
const wifiBtn = document.getElementById('wifi')!
const wifiPop = document.getElementById('wifi-pop')!
const batteryBtn = document.getElementById('battery')!
const batteryPop = document.getElementById('battery-pop')!
function closeMenus() {
  trayMenu.hidden = true
  trayMenu.querySelectorAll('.has-sub').forEach((x) => x.classList.remove('open'))
  document.querySelectorAll<HTMLElement>('.more-menu').forEach((m) => (m.hidden = true))
  volumePop.hidden = true
  volumeBtn.setAttribute('aria-expanded', 'false')
  wifiPop.hidden = true
  wifiBtn.setAttribute('aria-expanded', 'false')
  batteryPop.hidden = true
  batteryBtn.setAttribute('aria-expanded', 'false')
}
/** Opens (or closes) a small panel under its menu bar icon, without leaving the screen. */
function togglePop(btn: HTMLElement, pop: HTMLElement) {
  const open = pop.hidden
  closeMenus()
  if (!open) return
  const r = btn.getBoundingClientRect()
  pop.hidden = false
  const right = innerWidth - r.right - (pop.offsetWidth - r.width) / 2
  pop.style.right = `${Math.max(8, right)}px`
  btn.setAttribute('aria-expanded', 'true')
}
trayBtn.addEventListener('click', (e) => {
  e.stopPropagation()
  const open = trayMenu.hidden
  closeMenus()
  trayMenu.hidden = !open
})
document.addEventListener('click', closeMenus)
document.addEventListener('keydown', (e) => e.key === 'Escape' && closeMenus())

// submenus open on hover; a click (or tap) toggles them and keeps the menu open
trayMenu.querySelectorAll<HTMLElement>('.sub-trigger').forEach((t) =>
  t.addEventListener('click', (e) => {
    e.stopPropagation()
    const sub = t.parentElement!
    const open = !sub.classList.contains('open')
    trayMenu.querySelectorAll('.has-sub').forEach((x) => x.classList.remove('open'))
    sub.classList.toggle('open', open)
  })
)
// informational rows (shortcuts, labels) don't close the menu
trayMenu.querySelectorAll<HTMLElement>('.menu-info, .menu-label').forEach((el) =>
  el.addEventListener('click', (e) => e.stopPropagation())
)

trayMenu.addEventListener('click', (e) => {
  const action = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action
  if (action === 'new-file') newDemoFile()
  if (action === 'demo') showDemoNotice()
  if (action === 'open-folder') showFolder()
})

// ---------- appearance: light / dark toggle in the menu bar ----------

const THEME_STORE = 'justatxt-demo-theme'
const appearanceBtn = document.getElementById('appearance')!
const systemDark = matchMedia('(prefers-color-scheme: dark)')
const isDark = () => (document.documentElement.dataset.theme ?? (systemDark.matches ? 'dark' : 'light')) === 'dark'

function syncAppearance() {
  const dark = isDark()
  document.documentElement.classList.toggle('is-dark', dark)
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode'
  appearanceBtn.setAttribute('aria-label', label)
  appearanceBtn.title = label
}

appearanceBtn.addEventListener('click', () => {
  const next = isDark() ? 'light' : 'dark'
  document.documentElement.dataset.theme = next
  write(THEME_STORE, next)
  syncAppearance()
})
systemDark.addEventListener('change', syncAppearance)
syncAppearance()

// ---------- make the [✓] icon discoverable ----------

// clicking anything else in the menu bar makes the icon wiggle: "it's me you want"
document.getElementById('menubar')!.addEventListener('click', (e) => {
  const t = e.target as HTMLElement
  if (t.closest('#tray, #tray-menu, #appearance, #volume, #volume-pop, #wifi, #wifi-pop, #battery, #battery-pop')) return
  trayBtn.classList.remove('wiggle')
  void trayBtn.offsetWidth
  trayBtn.classList.add('wiggle')
})

// ---------- easter egg: the sound is off; turn it up and a tune plays ----------

const tune = createTune()
const volumeSlider = document.getElementById('volume-slider') as HTMLInputElement

volumeBtn.addEventListener('click', (e) => {
  e.stopPropagation()
  tune.unlock() // sound is only allowed after a click: this is the one
  togglePop(volumeBtn, volumePop)
})
volumePop.addEventListener('click', (e) => e.stopPropagation())
volumeSlider.addEventListener('input', () => {
  const v = Number(volumeSlider.value)
  volumeSlider.style.setProperty('--p', `${v}%`) // the filled part of the track
  const level = v === 0 ? 'off' : v < 50 ? 'low' : 'high'
  volumeBtn.dataset.level = level
  volumeBtn.setAttribute('aria-label', v === 0 ? 'Sound: off' : `Sound: ${v}%`)
  tune.setVolume(v / 100)
})

// ---------- easter egg: turn the Wi-Fi off, nothing breaks ----------

const wifiSwitch = document.getElementById('wifi-switch')!
wifiBtn.addEventListener('click', (e) => {
  e.stopPropagation()
  togglePop(wifiBtn, wifiPop)
})
wifiPop.addEventListener('click', (e) => e.stopPropagation())
wifiSwitch.addEventListener('click', () => {
  const on = wifiSwitch.getAttribute('aria-checked') !== 'true'
  wifiSwitch.setAttribute('aria-checked', String(on))
  wifiBtn.dataset.on = String(on)
  wifiBtn.setAttribute('aria-label', on ? 'Wi-Fi: justatxt-5G' : 'Wi-Fi: off')
  wifiPop.classList.toggle('is-off', !on)
})

// ---------- easter egg: the battery in the menu bar is the visitor's own ----------

type Battery = EventTarget & { level: number; charging: boolean }
const batteryFill = document.getElementById('battery-fill')!
const batteryLevel = document.getElementById('battery-level')!
const batterySource = document.getElementById('battery-source')!

function showBattery(level: number, charging: boolean) {
  const pct = Math.round(level * 100)
  batteryFill.setAttribute('width', String(Math.max(1.5, 18 * level)))
  batteryBtn.classList.toggle('is-charging', charging)
  batteryBtn.classList.toggle('is-low', !charging && pct <= 10)
  batteryBtn.setAttribute('aria-label', `Battery: ${pct}%${charging ? ', charging' : ''}`)
  batteryLevel.textContent = `${pct}%`
  batterySource.textContent = `Power Source: ${charging ? 'Power Adapter' : 'Battery'}`
}
showBattery(0.82, false) // Safari and Firefox keep the battery to themselves: a likely one
void (navigator as Navigator & { getBattery?: () => Promise<Battery> }).getBattery?.().then((b) => {
  const sync = () => showBattery(b.level, b.charging)
  b.addEventListener('levelchange', sync)
  b.addEventListener('chargingchange', sync)
  sync()
})
batteryBtn.addEventListener('click', (e) => {
  e.stopPropagation()
  togglePop(batteryBtn, batteryPop)
})
batteryPop.addEventListener('click', (e) => e.stopPropagation())

// ---------- menu bar clock ----------

const clock = document.getElementById('clock')!
const tick = () => {
  clock.textContent = new Date().toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })
}
tick()
setInterval(tick, 20_000)

// start like the app after install: the welcome file is open
renderTrash()
openAppWindow(files[0])

// everything is styled and placed: show the page
document.body.classList.add('ready')
