import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { classify, cleanUrl, findLinks, type LinkSpan } from './model'

const SHOW_MS = 350
const HIDE_MS = 250

/**
 * Hovering a link shows where it goes; the address can be opened or changed from there
 * (emptying it turns the link back into plain text).
 */
export function linkPopup(actions: { openLink: (url: string) => void }) {
  return ViewPlugin.fromClass(
    class {
      el = document.createElement('div')
      url = document.createElement('a')
      edit = document.createElement('button')
      input = document.createElement('input')
      /** A position inside the link the popup is about, kept in step with edits. */
      pos = -1
      timer: number | undefined

      constructor(readonly view: EditorView) {
        this.el.className = 'link-pop'
        this.el.hidden = true
        this.url.className = 'link-pop-url'
        this.edit.className = 'link-pop-edit'
        this.edit.type = 'button'
        this.edit.textContent = 'Edit'
        this.input.className = 'link-pop-input'
        this.input.spellcheck = false
        this.input.setAttribute('aria-label', 'Link address')
        this.input.placeholder = 'Paste a link'
        document.body.append(this.el)

        view.contentDOM.addEventListener('mouseover', this.over)
        view.contentDOM.addEventListener('mouseout', this.out)
        view.scrollDOM.addEventListener('scroll', this.hide)
        this.el.addEventListener('mouseenter', () => clearTimeout(this.timer))
        this.el.addEventListener('mouseleave', () => !this.editing && this.later(this.hide, HIDE_MS))
        this.url.addEventListener('click', (e) => {
          e.preventDefault()
          const link = this.link()
          if (link) actions.openLink(link.url)
          this.hide()
        })
        this.edit.addEventListener('click', () => this.startEdit())
        this.input.addEventListener('keydown', (e) => {
          e.stopPropagation()
          if (e.key === 'Enter') {
            e.preventDefault()
            this.save()
          } else if (e.key === 'Escape') {
            this.hide()
            view.focus()
          }
        })
        this.input.addEventListener('blur', () => this.editing && this.hide())
      }

      get editing() {
        return this.input.isConnected
      }

      later(fn: () => void, ms: number) {
        clearTimeout(this.timer)
        this.timer = window.setTimeout(fn, ms)
      }

      /** The link the popup is about, as it is in the text now (in document positions). */
      link(): (LinkSpan & { line: number }) | null {
        const { doc } = this.view.state
        if (this.pos < 0 || this.pos > doc.length) return null
        const line = doc.lineAt(this.pos)
        const off = this.pos - line.from
        const prefix = classify(line.text).prefixLen
        const l = findLinks(line.text).find((x) => x.from >= prefix && off >= x.from && off <= x.to)
        return l ? { ...l, line: line.from } : null
      }

      over = (e: MouseEvent) => {
        const target = (e.target as HTMLElement).closest?.('.cm-link') as HTMLElement | null
        if (!target || this.editing || e.buttons) return
        const pos = this.view.posAtDOM(target)
        this.later(() => this.show(pos, target), this.el.hidden ? SHOW_MS : 0)
      }

      out = (e: MouseEvent) => {
        if (!(e.target as HTMLElement).closest?.('.cm-link') || this.editing) return
        this.later(this.hide, HIDE_MS)
      }

      show(pos: number, anchor: HTMLElement) {
        if (!anchor.isConnected) return
        this.pos = pos
        const link = this.link()
        if (!link) return this.hide()
        this.url.textContent = link.url.replace(/^https?:\/\//, '')
        this.url.title = link.url
        this.el.replaceChildren(this.url, this.edit)
        this.el.classList.remove('is-invalid')
        // the popup lives in <body>: it takes the colours of its editor, wherever those are set
        const theme = getComputedStyle(this.view.dom)
        for (const v of ['--bg', '--fg', '--muted', '--faint', '--border', '--accent'])
          this.el.style.setProperty(v, theme.getPropertyValue(v))
        this.el.hidden = false
        this.place(anchor.getClientRects()[0] ?? anchor.getBoundingClientRect())
      }

      /** Under the link, kept inside the window; above it when there is no room below. */
      place(r: DOMRect) {
        const w = this.el.offsetWidth
        const h = this.el.offsetHeight
        const box = this.view.dom.getBoundingClientRect()
        const right = Math.min(box.right, window.innerWidth)
        const left = Math.max(Math.max(box.left, 0) + 8, Math.min(r.left, right - w - 8))
        const below = r.bottom + 4
        const top = below + h > window.innerHeight - 8 ? r.top - h - 4 : below
        this.el.style.left = `${left}px`
        this.el.style.top = `${Math.max(8, top)}px`
      }

      startEdit() {
        const link = this.link()
        if (!link) return this.hide()
        clearTimeout(this.timer)
        const r = this.el.getBoundingClientRect()
        this.input.value = link.url
        this.el.replaceChildren(this.input)
        this.place(new DOMRect(r.left, r.top - 4, 0, 0))
        this.input.focus()
        this.input.select()
      }

      save() {
        const link = this.link()
        if (!link) return this.hide()
        const typed = this.input.value.trim()
        const url = cleanUrl(typed)
        const from = link.line + link.from
        const to = link.line + link.to
        let changes
        if (url) {
          changes = link.markdown ? { from: link.line + link.labelTo + 2, to: to - 1, insert: url } : { from, to, insert: url }
        } else if (typed === '' && link.markdown) {
          // no address any more: what is left is the text
          changes = { from, to, insert: this.view.state.sliceDoc(link.line + link.labelFrom, link.line + link.labelTo) }
        } else {
          this.el.classList.remove('is-invalid')
          void this.el.offsetWidth
          this.el.classList.add('is-invalid')
          return
        }
        this.hide()
        this.view.dispatch({ changes, userEvent: 'input.link' })
        this.view.focus()
      }

      hide = () => {
        clearTimeout(this.timer)
        this.pos = -1
        this.el.hidden = true
        this.el.replaceChildren()
      }

      update(u: ViewUpdate) {
        if (this.pos < 0 || !u.docChanged) return
        // typing in the text closes it; while editing the address it follows the link
        if (!this.editing) return this.hide()
        this.pos = u.changes.mapPos(this.pos)
      }

      destroy() {
        clearTimeout(this.timer)
        this.view.contentDOM.removeEventListener('mouseover', this.over)
        this.view.contentDOM.removeEventListener('mouseout', this.out)
        this.view.scrollDOM.removeEventListener('scroll', this.hide)
        this.el.remove()
      }
    }
  )
}
