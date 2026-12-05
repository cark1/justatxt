import { EditorSelection, EditorState, Range, StateEffect, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view'
import { classify, findLinks, itemSpan, owners } from './model'

// ---------- state: items just checked, fading out before they leave the file ----------

interface Fading {
  id: number
  pos: number
}
const addFading = StateEffect.define<Fading>()
const clearFading = StateEffect.define<number>()

const fadingField = StateField.define<Fading[]>({
  create: () => [],
  update(v, tr) {
    let out = tr.docChanged ? v.map((f) => ({ ...f, pos: tr.changes.mapPos(f.pos) })) : v
    for (const e of tr.effects) {
      if (e.is(addFading)) out = [...out, e.value]
      if (e.is(clearFading)) out = out.filter((f) => f.id !== e.value)
    }
    return out
  }
})

let fadeSeq = 0
const FADE_MS = 650

/**
 * Remove the item that finished fading, with its continuation lines. Only now does the file
 * change, in one step: undo gives the item back, unchecked.
 */
function removeFaded(view: EditorView, id: number): void {
  const { state } = view
  const f = state.field(fadingField, false)?.find((x) => x.id === id)
  if (!f) return // cancelled, or another file was loaded meanwhile
  const doc = state.doc
  const line = doc.lineAt(f.pos)
  const info = classify(line.text)
  if (info.kind !== 'task' || info.done || line.from !== f.pos) {
    view.dispatch({ effects: clearFading.of(id) })
    return
  }
  const { from, to } = itemSpan(doc.toJSON(), line.number - 1)
  const head = state.selection.main.head
  const last = from < line.from // nothing after the item: the line break before it goes instead
  const inside = head >= line.from && head <= (last ? to : to - 1)
  view.dispatch({
    changes: { from, to },
    // a caret left in the item goes to the end of the line above
    selection: inside ? EditorSelection.cursor(last ? from : Math.max(0, from - 1)) : undefined,
    effects: clearFading.of(id),
    userEvent: 'delete.done'
  })
}

/** Remove right away what is still fading (before saving, closing). */
export function settleFading(view: EditorView): void {
  for (const f of view.state.field(fadingField, false) ?? []) removeFaded(view, f.id)
}

/**
 * Check the task on the line containing `pos`: it fades out and is then removed from the file.
 * Clicking it again while it fades keeps it. A task that is already checked in the file
 * (written elsewhere) is unchecked.
 */
export function toggleAt(view: EditorView, pos: number): boolean {
  const line = view.state.doc.lineAt(pos)
  const info = classify(line.text)
  if (info.kind !== 'task') return false
  if (info.done) {
    const close = line.text.indexOf(']', info.box)
    view.dispatch({
      changes: { from: line.from + info.box + 1, to: line.from + close, insert: ' ' },
      userEvent: 'input.toggle'
    })
    return true
  }
  const pending = view.state.field(fadingField).find((f) => f.pos === line.from)
  if (pending) {
    view.dispatch({ effects: clearFading.of(pending.id) })
    return true
  }
  const id = ++fadeSeq
  view.dispatch({ effects: addFading.of({ id, pos: line.from }) })
  setTimeout(() => removeFaded(view, id), FADE_MS)
  return true
}

// ---------- widgets ----------

class CheckboxWidget extends WidgetType {
  constructor(
    readonly done: boolean,
    readonly indent: number
  ) {
    super()
  }
  eq(o: CheckboxWidget) {
    return o.done === this.done && o.indent === this.indent
  }
  toDOM(view: EditorView) {
    const el = document.createElement('span')
    el.className = 'cm-checkbox' + (this.done ? ' is-done' : '')
    if (this.indent) el.style.marginLeft = `${this.indent * 0.6}em`
    el.setAttribute('role', 'checkbox')
    el.setAttribute('aria-checked', String(this.done))
    el.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      toggleAt(view, view.posAtDOM(el))
    })
    return el
  }
  ignoreEvent() {
    return true
  }
}

export type DragStart = (view: EditorView, pos: number, e: MouseEvent) => void
let onDragStart: DragStart = () => {}
export const setDragStart = (fn: DragStart) => (onDragStart = fn)

/**
 * Shown in an empty group title. Besides hinting, it gives the caret a text node to sit
 * next to: with the "# " hidden and nothing else on the line, the caret would otherwise
 * stretch to the full height of the (padded) line.
 */
class PlaceholderWidget extends WidgetType {
  constructor(readonly text: string) {
    super()
  }
  eq(o: PlaceholderWidget) {
    return o.text === this.text
  }
  toDOM() {
    const el = document.createElement('span')
    el.className = 'cm-placeholder-text'
    el.textContent = this.text
    return el
  }
  ignoreEvent() {
    return false
  }
}

class HandleWidget extends WidgetType {
  constructor(readonly group: boolean) {
    super()
  }
  eq(o: HandleWidget) {
    return o.group === this.group
  }
  toDOM(view: EditorView) {
    const el = document.createElement('span')
    el.className = 'cm-handle' + (this.group ? ' is-group' : '')
    el.setAttribute('aria-hidden', 'true')
    el.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      onDragStart(view, view.posAtDOM(el), e)
    })
    return el
  }
  ignoreEvent() {
    return true
  }
}

// ---------- building decorations ----------

const hide = Decoration.replace({})
const groupLine = Decoration.line({ class: 'cm-group' })
const linkMark = Decoration.mark({ class: 'cm-link', attributes: { title: '⌘-click to open' } })
const rawLinkMark = Decoration.mark({ class: 'cm-link-raw' })

interface Built {
  deco: DecorationSet
  atomic: DecorationSet
}

function build(state: EditorState): Built {
  const ranges: Range<Decoration>[] = []
  const atomic: Range<Decoration>[] = []
  const fading = new Set(state.field(fadingField).map((f) => state.doc.lineAt(f.pos).from))
  const sel = state.selection.main
  const doc = state.doc

  const own = owners(doc.toJSON())

  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n)
    const info = classify(line.text)
    const ownerIdx = own[n - 1]
    // a continuation line looks like its task: struck or fading together with it
    const task = ownerIdx >= 0 ? doc.line(ownerIdx + 1) : info.kind === 'task' ? line : null
    const taskInfo = task === line ? info : task ? classify(task.text) : null
    const taskFading = !!task && fading.has(task.from)

    if (ownerIdx >= 0 && taskInfo) {
      const last = own[n] !== ownerIdx // next line is not part of the same item
      const cls =
        'cm-task-cont' + (last ? ' is-last' : '') + (taskInfo.done || taskFading ? ' cm-done' : '') + (taskFading ? ' cm-fading' : '')
      ranges.push(
        Decoration.line({
          class: cls,
          attributes: { style: `padding-left: calc(23px + ${taskInfo.indent.length * 0.6}em)` }
        }).range(line.from)
      )
      if (info.indent.length) {
        const indent = hide.range(line.from, line.from + info.indent.length)
        ranges.push(indent)
        atomic.push(indent)
      }
    } else if (info.kind !== 'blank') {
      ranges.push(Decoration.widget({ widget: new HandleWidget(info.kind === 'group'), side: -1 }).range(line.from))
    }

    if (info.kind === 'group') {
      ranges.push(groupLine.range(line.from))
      const prefix = hide.range(line.from, line.from + info.prefixLen)
      ranges.push(prefix)
      atomic.push(prefix)
      if (line.to === line.from + info.prefixLen)
        ranges.push(Decoration.widget({ widget: new PlaceholderWidget('Group name'), side: 1 }).range(line.to))
    } else if (info.kind === 'task') {
      const multi = own[n] === n - 1 // followed by continuation lines
      const done = info.done || taskFading
      const cls = 'cm-task' + (multi ? ' has-cont' : '') + (done ? ' cm-done' : '') + (taskFading ? ' cm-fading' : '')
      // hanging indent: wrapped lines align with the text after the checkbox, like ⇧↵ lines
      const hang = `calc(23px + ${info.indent.length * 0.6}em)`
      ranges.push(
        Decoration.line({ class: cls, attributes: { style: `padding-left: ${hang}; text-indent: calc(-1 * ${hang})` } }).range(
          line.from
        )
      )
      const box = Decoration.replace({ widget: new CheckboxWidget(done, info.indent.length) }).range(
        line.from,
        line.from + info.prefixLen
      )
      ranges.push(box)
      atomic.push(box)
    }

    for (const link of findLinks(line.text)) {
      if (link.from < info.prefixLen) continue
      const from = line.from + link.from
      const to = line.from + link.to
      if (!link.markdown) {
        ranges.push(linkMark.range(from, to))
        continue
      }
      const editing = sel.from <= to && sel.to >= from
      if (editing) {
        ranges.push(rawLinkMark.range(from, to))
      } else {
        ranges.push(hide.range(from, line.from + link.labelFrom))
        ranges.push(linkMark.range(line.from + link.labelFrom, line.from + link.labelTo))
        ranges.push(hide.range(line.from + link.labelTo, to))
      }
    }
  }
  return { deco: Decoration.set(ranges, true), atomic: Decoration.set(atomic, true) }
}

const decoField = StateField.define<Built>({
  create: build,
  update(value, tr) {
    const relevant = tr.docChanged || tr.selection || tr.effects.some((e) => e.is(addFading) || e.is(clearFading))
    return relevant ? build(tr.state) : value
  },
  provide: (f) => [
    EditorView.decorations.from(f, (v) => v.deco),
    EditorView.atomicRanges.of((view) => view.state.field(f).atomic)
  ]
})

export const decorations = [fadingField, decoField]
