import { EditorState, Prec, Transaction } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { decorations, settleFading } from './decorations'
import {
  arrowReplace,
  caretGuard,
  domHandlers,
  headingSpace,
  editorKeymap,
  groupTrigger,
  linkCaret,
  linkDelete,
  taskTrigger
} from './commands'
import { linkPopup } from './linkPopup'
import { installDragDrop } from './dragdrop'

export interface EditorHooks {
  onChange: () => void
  newFile: () => void
  openLink: (url: string) => void
}

const external = Transaction.userEvent

/** Overrides CodeMirror's base theme (monospace, tight padding) for a TextEdit-like look. */
const theme = EditorView.theme({
  '&': { height: '100%' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: '1.6' },
  // narrow left margin; the drag handle lives in the right margin
  '.cm-content': { padding: '14px 40px 24px 16px' },
  '.cm-line': { padding: '1px 0' }
})

export function createEditor(parent: HTMLElement, hooks: EditorHooks) {
  installDragDrop()

  const extensions = () => [
    history(),
    EditorView.lineWrapping,
    theme,
    EditorView.contentAttributes.of({ 'aria-label': 'Text' }),
    Prec.high(keymap.of(editorKeymap({ newFile: hooks.newFile }))),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    taskTrigger,
    groupTrigger,
    caretGuard,
    // filters run last to first: the caret is settled after a deletion was adjusted
    linkCaret,
    linkDelete,
    arrowReplace,
    headingSpace,
    domHandlers({ openLink: hooks.openLink }),
    linkPopup({ openLink: hooks.openLink }),
    decorations,
    EditorView.updateListener.of((u) => {
      if (u.docChanged && !u.transactions.every((t) => t.annotation(external) === 'external')) hooks.onChange()
    })
  ]

  const makeState = (doc: string) => EditorState.create({ doc, extensions: extensions() })

  const view = new EditorView({ parent, state: makeState('') })

  return {
    view,
    load(doc: string) {
      view.setState(makeState(doc))
      view.focus()
    },
    /** Apply a change made outside the app, preserving the cursor as best we can. */
    replaceExternal(doc: string) {
      const old = view.state.doc.toString()
      if (old === doc) return
      let start = 0
      const max = Math.min(old.length, doc.length)
      while (start < max && old[start] === doc[start]) start++
      let eo = old.length
      let en = doc.length
      while (eo > start && en > start && old[eo - 1] === doc[en - 1]) {
        eo--
        en--
      }
      view.dispatch({
        changes: { from: start, to: eo, insert: doc.slice(start, en) },
        annotations: [external.of('external'), Transaction.addToHistory.of(false)]
      })
    },
    /** Remove right away the items checked a moment ago, without waiting for the fade (before saving on close). */
    settle: () => settleFading(view),
    text: () => view.state.doc.toString()
  }
}
