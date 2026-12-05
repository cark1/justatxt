import { describe, expect, it } from 'vitest'
import { classify, cleanUrl, findLinks, linkSafeDelete, isUrl, itemSpan, moveGroup, moveItem, owners, snapItemDrop, toggleTask } from './model'

const doc = (s: string) => s.split('\n')
const text = (ls: string[]) => ls.join('\n')

describe('classify', () => {
  it('recognises groups, tasks, text', () => {
    expect(classify('# Work').kind).toBe('group')
    expect(classify('#Title')).toMatchObject({ kind: 'group', prefixLen: 1 })
    expect(classify('#')).toMatchObject({ kind: 'group', prefixLen: 1 })
    expect(classify('####### too many').kind).toBe('text')
    expect(classify('- [ ] a')).toMatchObject({ kind: 'task', done: false, prefixLen: 6 })
    expect(classify('- [x] a')).toMatchObject({ kind: 'task', done: true })
    expect(classify('[] a')).toMatchObject({ kind: 'task', prefixLen: 3 })
    expect(classify('[ ] a').kind).toBe('task')
    expect(classify('- [ ]').kind).toBe('task')
    expect(classify('[link](http://x.y) after').kind).toBe('text')
    expect(classify('[x](http://x.y)').kind).toBe('text')
    expect(classify('   ').kind).toBe('blank')
  })
})

describe('toggleTask', () => {
  it('toggles only the mark', () => {
    expect(toggleTask('- [ ] a [b](c)')).toBe('- [x] a [b](c)')
    expect(toggleTask('- [X] a')).toBe('- [ ] a')
    expect(toggleTask('[] a')).toBe('[x] a')
    expect(toggleTask('  - [ ] a')).toBe('  - [x] a')
  })
})

describe('links', () => {
  it('finds markdown and bare links', () => {
    const l = findLinks('read [article](https://a.com/x) and https://b.com.')
    expect(l.map((x) => x.url)).toEqual(['https://a.com/x', 'https://b.com'])
    expect(l[0]).toMatchObject({ from: 5, labelFrom: 6, labelTo: 13, markdown: true })
  })
  it('isUrl', () => {
    expect(isUrl('https://x.com/a?b=1')).toBe(true)
    expect(isUrl('www.x.com')).toBe(true)
    expect(isUrl('hello world')).toBe(false)
  })
})

const D = `# A
- [ ] a1
- [ ] a2

# B
- [ ] b1
`

describe('moveItem', () => {
  it('swaps within a group', () => {
    const r = moveItem(doc(D), 2, -1)!
    expect(text(r.lines)).toBe(`# A\n- [ ] a2\n- [ ] a1\n\n# B\n- [ ] b1\n`)
    expect(r.index).toBe(1)
  })
  it('moves up across a header to end of previous group', () => {
    const r = moveItem(doc(D), 5, -1)!
    expect(text(r.lines)).toBe(`# A\n- [ ] a1\n- [ ] a2\n- [ ] b1\n\n# B\n`)
    expect(r.index).toBe(3)
  })
  it('moves down across blank+header to top of next group', () => {
    const r = moveItem(doc(D), 2, 1)!
    expect(text(r.lines)).toBe(`# A\n- [ ] a1\n\n# B\n- [ ] a2\n- [ ] b1\n`)
    expect(r.index).toBe(4)
  })
  it('stops at the top', () => {
    expect(moveItem(doc(D), 1, -1)).toBeNull()
  })
})

describe('groups', () => {
  it('moves a group up and normalises separators', () => {
    const r = moveGroup(doc(D), 4, -1)!
    expect(text(r.lines)).toBe(`# B\n- [ ] b1\n\n# A\n- [ ] a1\n- [ ] a2\n`)
    expect(r.index).toBe(0)
  })
  it('moves a group down', () => {
    const r = moveGroup(doc(D), 0, 1)!
    expect(text(r.lines)).toBe(`# B\n- [ ] b1\n\n# A\n- [ ] a1\n- [ ] a2\n`)
    expect(r.index).toBe(3)
  })
  it('no-op at edges', () => {
    expect(moveGroup(doc(D), 0, -1)).toBeNull()
    expect(moveGroup(doc(D), 4, 1)).toBeNull()
  })
  it('snaps item drops above separators', () => {
    expect(snapItemDrop(doc(D), 4)).toBe(3)
  })
})

describe('continuation lines', () => {
  const C = `# A
- [ ] one
  second line
  third line
- [ ] two
  indented free text? no: it continues two

note`
  it('detects owners', () => {
    expect(owners(doc(C))).toEqual([-1, -1, 1, 1, -1, 4, -1, -1])
    expect(owners(doc('- [ ] a\nnot indented'))).toEqual([-1, -1])
  })
  it('moves a multi-line item as a block', () => {
    const r = moveItem(doc(C), 4, -1)!
    expect(text(r.lines).split('\n').slice(0, 6)).toEqual([
      '# A',
      '- [ ] two',
      '  indented free text? no: it continues two',
      '- [ ] one',
      '  second line',
      '  third line'
    ])
    expect(r.index).toBe(1)
  })
  it('moving from a continuation line moves the whole item and keeps the cursor line', () => {
    const r = moveItem(doc(C), 3, 1)!
    expect(text(r.lines).split('\n').slice(1, 6)).toEqual([
      '- [ ] two',
      '  indented free text? no: it continues two',
      '- [ ] one',
      '  second line',
      '  third line'
    ])
    expect(r.index).toBe(5)
  })
})

describe('fresh continuation line', () => {
  it('a whitespace-only line right after shift+enter belongs to the item', () => {
    expect(owners(['- [ ] a', '  '])).toEqual([-1, 0])
    expect(owners(['- [ ] a', ''])).toEqual([-1, -1])
  })
})

describe('removing a checked item', () => {
  const without = (s: string, i: number) => {
    const { from, to } = itemSpan(doc(s), i)
    return s.slice(0, from) + s.slice(to)
  }
  it('removes an item in the middle', () => {
    expect(without('# A\n- [ ] a\n- [ ] b\n- [ ] c', 2)).toBe('# A\n- [ ] a\n- [ ] c')
  })
  it('removes the continuation lines too, from any of its lines', () => {
    const s = '- [ ] a\n- [ ] b\n  more\n  again\n- [ ] c'
    expect(without(s, 1)).toBe('- [ ] a\n- [ ] c')
    expect(without(s, 3)).toBe('- [ ] a\n- [ ] c')
  })
  it('removes the last line without leaving an empty one', () => {
    expect(without('# A\n- [ ] a\n- [ ] b', 2)).toBe('# A\n- [ ] a')
    expect(without('- [ ] a\n- [ ] b\n  more', 1)).toBe('- [ ] a')
  })
  it('keeps the final line break of the file', () => {
    expect(without('# A\n- [ ] a\n', 1)).toBe('# A\n')
  })
  it('empties a file made of that item only', () => {
    expect(without('- [ ] a', 0)).toBe('')
  })
  it('leaves the blank line before the next group', () => {
    expect(without('# A\n- [ ] a\n\n# B', 1)).toBe('# A\n\n# B')
  })
})

describe('deleting around a link', () => {
  const T = 'see [docs](https://a.b) now' // "[" at 4, label 5..9, link ends at 23
  const del = (from: number, to: number) => {
    const r = linkSafeDelete(T, from, to)
    if (!r) return T.slice(0, from) + T.slice(to)
    return r.reduceRight((t, x) => t.slice(0, x.from) + t.slice(x.to), T)
  }
  it('leaves plain deletions alone', () => {
    expect(linkSafeDelete(T, 0, 3)).toBeNull()
    expect(linkSafeDelete(T, 6, 8)).toBeNull()
    expect(linkSafeDelete(T, 2, 25)).toBeNull()
  })
  it('deletes only the visible letters when the selection ends past the link', () => {
    expect(del(7, 25)).toBe('see [do](https://a.b)ow')
  })
  it('deletes only the visible letters when the selection starts before the link', () => {
    expect(del(2, 7)).toBe('se[cs](https://a.b) now')
  })
  it('removes the whole link with its last letter', () => {
    expect(linkSafeDelete('a [x](https://a.b) b', 3, 4)).toEqual([{ from: 2, to: 18 }])
    expect(del(5, 9)).toBe('see  now')
    expect(del(5, 25)).toBe('see ow')
  })
  it('does not delete the hidden part on its own', () => {
    expect(linkSafeDelete(T, 9, 23)).toEqual([])
  })
})

describe('cleanUrl', () => {
  it('accepts urls and completes bare domains', () => {
    expect(cleanUrl(' https://a.b/c ')).toBe('https://a.b/c')
    expect(cleanUrl('www.a.b')).toBe('https://www.a.b')
    expect(cleanUrl('example.com/x')).toBe('https://example.com/x')
    expect(cleanUrl('mailto:me@a.b')).toBe('mailto:me@a.b')
  })
  it('refuses what cannot be a link', () => {
    expect(cleanUrl('')).toBeNull()
    expect(cleanUrl('two words')).toBeNull()
    expect(cleanUrl('a.b/(x)')).toBeNull()
    expect(cleanUrl('hello')).toBeNull()
  })
})
