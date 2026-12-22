import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

let definition
globalThis.window = {
  __ModuleLoader__: {
    load(value) {
      definition = value
    },
  },
}

await import('../client.js')

let activeHooks = null
const ReactStub = {
  Fragment: Symbol('dn-fragment'),
  createElement(type, props, ...children) {
    if (activeHooks) return activeHooks.createElement(type, props, ...children)
    return { type, props: props || {}, children }
  },
  useEffect(effect, deps) {
    if (activeHooks) return activeHooks.useEffect(effect, deps)
    return undefined
  },
  useMemo(factory) {
    return activeHooks ? activeHooks.useMemo(factory) : factory()
  },
  useRef(initial) {
    return activeHooks ? activeHooks.useRef(initial) : { current: initial }
  },
  useState(initial) {
    return activeHooks ? activeHooks.useState(initial) : [initial, () => {}]
  },
}
const plugin = definition.factory((id) => {
  if (id === 'react') return ReactStub
  throw new Error(`unexpected require: ${id}`)
})
const {
  zh, en, insertMarkdownBlock, findImages, parseMarkdownImageInput, parseHttpImageUrl,
  resolvePreviewImageSrc, renderMarkdown, snapshotOf, snapshotMatches, NotesWorkbench,
  SelectionExcerptAction, excerptBus,
} = plugin.__test

const STATE_DEFAULTS = [
  null, null, true, 0, '', '', null, null, null, false, null, null,
  false, false, 0, '', null, false, false, '', null, false, null, 'preview',
  0, false, 224, null,
]

function renderWorkbench(overrides = {}) {
  let stateIndex = 0
  activeHooks = {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children }
    },
    useState(initial) {
      const index = stateIndex
      stateIndex += 1
      const value = Object.prototype.hasOwnProperty.call(overrides, index)
        ? overrides[index]
        : (index < STATE_DEFAULTS.length ? STATE_DEFAULTS[index] : initial)
      return [value, () => {}]
    },
    useMemo(factory) {
      return factory()
    },
    useRef(initial) {
      return { current: initial }
    },
    useEffect() {},
  }
  try {
    const tree = NotesWorkbench({
      t: (key) => zh[key] ?? key,
      pickDirectory: async () => null,
      useTabInfo: () => ({ tab: { id: 'test-tab' } }),
    })
    return { tree, stateIndex }
  } finally {
    activeHooks = null
  }
}

function collect(tree, predicate, out = []) {
  if (tree === null || tree === undefined || typeof tree === 'boolean') return out
  if (Array.isArray(tree)) {
    for (const item of tree) collect(item, predicate, out)
    return out
  }
  if (typeof tree === 'string' || typeof tree === 'number') {
    if (predicate({ text: String(tree) })) out.push(String(tree))
    return out
  }
  if (typeof tree === 'object' && 'type' in tree) {
    if (predicate(tree)) out.push(tree)
    for (const child of tree.children || []) collect(child, predicate, out)
  }
  return out
}

test('client bundle registers the package id and expected services', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(definition.id, pkg.name)
  assert.equal(plugin.name, 'dsh-notes-workbench')
  assert.deepEqual(plugin.inject, ['slots', 'locale', 'layout', 'sidebarRight', 'sidebarRightTabs'])
  assert.equal(typeof plugin.apply, 'function')
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-sidebar-right'))
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-conversation'))
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-layout'))
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'))
  assert.match(pkg.engines.dsh, /0\.3\.0-rc\.3/)
  assert.equal(pkg.private, undefined)
  assert.equal(pkg.author, 'tao-legend')
  assert.equal(pkg.homepage, 'https://github.com/tao-legend/dsh-notes-workbench#readme')
  assert.equal(pkg.repository.url, 'git+https://github.com/tao-legend/dsh-notes-workbench.git')
  assert.equal(pkg.bugs.url, 'https://github.com/tao-legend/dsh-notes-workbench/issues')
  assert.ok(pkg.files.includes('LICENSE'))
  assert.ok(pkg.files.includes('THIRD_PARTY_NOTICES.md'))
  assert.ok(pkg.files.includes('assets'))
  assert.ok(pkg.files.includes('screenshots.json'))
})

test('client apply registers a right-sidebar tab and a header action, not a main page', () => {
  const defs = []
  const registrations = new Map()
  const openedTabs = []
  const ctx = {
    effect(fn) {
      fn()
      return () => {}
    },
    locale: {
      register() { return () => {} },
      bind() { return (key) => key },
    },
    slots: {
      inject(name, callback) { callback() },
      register(options) {
        if (!registrations.has(options.name)) registrations.set(options.name, [])
        registrations.get(options.name).push(options)
        return () => {}
      },
    },
    sidebarRightTabs: {
      register(definition) { defs.push(definition); return () => {} },
    },
    sidebarRight: {
      openTab(kind) { openedTabs.push(kind) },
    },
    layout: {
      panelInfo: { getSnapshot: () => ({ activePanelId: 'conversation' }) },
      selectPanel() { throw new Error('should not change the main panel') },
    },
    logger: { warn() {} },
  }
  plugin.apply(ctx)
  assert.equal(defs.length, 1)
  assert.equal(defs[0].id, 'dsh-notes-workbench:tab')
  assert.equal(defs[0].kind, 'dsh-notes-workbench')
  assert.equal(defs[0].keepMounted, true)
  assert.equal(defs[0].guide.length, 1)
  assert.ok(registrations.has('sidebar.right.pane.tab'))
  assert.equal(registrations.get('sidebar.right.pane.tab')[0].key, 'dsh-notes-workbench:tab')
  assert.ok(registrations.has('conversation.chat.selection-actions'))
  const excerptSlot = registrations.get('conversation.chat.selection-actions')[0]
  assert.equal(excerptSlot.id, 'dsh-notes-workbench:excerpt')
  assert.equal(typeof excerptSlot.inject().saveExcerpt, 'function')
  assert.ok(!registrations.has('main'))
  assert.ok(!registrations.has('sidebar.panellist'))
  const header = registrations.get('conversation.session.header.actions')[0]
  header.inject().openNotes()
  assert.deepEqual(openedTabs, ['dsh-notes-workbench'])
})

test('Chinese and English dictionaries cover every used key and the same placeholder keys', async () => {
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  const zhPlaceholders = Object.fromEntries(Object.entries(zh).map(([key, value]) => [key, [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()]))
  const enPlaceholders = Object.fromEntries(Object.entries(en).map(([key, value]) => [key, [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()]))
  assert.deepEqual(zhPlaceholders, enPlaceholders)

  const source = await readFile(new URL('../src/client.js', import.meta.url), 'utf8')
  const used = new Set()
  for (const match of source.matchAll(/\bt\('([^']+)'\)/g)) used.add(match[1])
  for (const match of source.matchAll(/\btr\(t, '([^']+)'/g)) used.add(match[1])
  for (const match of source.matchAll(/t\(isFiltered \? '([^']+)' : '([^']+)'\)/g)) {
    used.add(match[1])
    used.add(match[2])
  }
  const missing = [...used].filter((key) => !(key in zh))
  assert.deepEqual(missing, [])
  for (const key of used) assert.ok(key in en, `en is missing ${key}`)
})

test('image insertion keeps paragraph boundaries and returns a usable caret', () => {
  const image = '![pic](assets/n_test_123456/image.png)'
  const empty = insertMarkdownBlock('', 0, 0, image)
  assert.equal(empty.body, image)
  assert.equal(empty.caret, image.length)

  const after = insertMarkdownBlock('abc', 3, 3, image)
  assert.equal(after.body, `abc\n\n${image}`)
  assert.equal(after.caret, after.body.length)

  const before = insertMarkdownBlock('abc', 0, 0, image)
  assert.equal(before.body, `${image}\n\nabc`)
  assert.equal(before.caret, image.length)

  const between = insertMarkdownBlock('one\n\ntwo', 5, 5, image)
  assert.equal(between.body, `one\n\n${image}\n\ntwo`)

  const first = insertMarkdownBlock('', 0, 0, image)
  const second = insertMarkdownBlock(first.body, first.caret, first.caret, image)
  assert.equal(second.body, `${image}\n\n${image}`)
})

test('image discovery maps local asset links to the asset endpoint and keeps remote links', () => {
  const id = 'n_test_123456'
  const body = [
    `![first](assets/${id}/image-1.png)`,
    '![remote](https://example.com/pic.png "title")',
    '![other](assets/n_other_123456/secret.png)',
    'text only',
  ].join('\n')
  const images = findImages(id, body)
  assert.equal(images.length, 2)
  assert.match(images[0].src, /api\/dsh-notes\/asset\?noteId=n_test_123456&file=image-1\.png/)
  assert.equal(images[1].src, 'https://example.com/pic.png')
  assert.equal(images[1].remote, true)

  assert.deepEqual(parseMarkdownImageInput('![alt](https://example.com/x.png)'), { alt: 'alt', url: 'https://example.com/x.png' })
  assert.equal(parseMarkdownImageInput('https://example.com/x.png'), null)
})

test('http image URLs are normalized and unsafe Markdown delimiters are encoded', () => {
  const parsed = parseHttpImageUrl('https://example.com/a (1).png')
  assert.equal(parsed.href, 'https://example.com/a%20(1).png')
  assert.equal(parsed.markdown, 'https://example.com/a%20%281%29.png')
  const images = findImages('n_test_123456', `![x](${parsed.markdown})`)
  assert.equal(images.length, 1)
  assert.equal(images[0].src, 'https://example.com/a%20%281%29.png')
  assert.equal(parseHttpImageUrl('javascript:alert(1)'), null)
  assert.equal(parseHttpImageUrl('not a url'), null)
  assert.equal(parseHttpImageUrl('file:///tmp/a.png'), null)
})

test('preview renders Markdown safely and resolves note-local images', () => {
  const id = 'n_test_123456'
  assert.equal(
    resolvePreviewImageSrc(`assets/${id}/image-1.png`, id),
    `./api/dsh-notes/asset?noteId=${id}&file=image-1.png`,
  )
  assert.equal(resolvePreviewImageSrc('assets/n_other_123456/secret.png', id), '')
  assert.equal(resolvePreviewImageSrc('https://example.com/pic.png', id), 'https://example.com/pic.png')
  assert.equal(resolvePreviewImageSrc('data:image/png;base64,AAAA', id), '')

  const html = renderMarkdown([
    '# 标题',
    '',
    '**重点** [链接](https://example.com)',
    '',
    '- one',
    '- two',
    '',
    '> quoted',
    '',
    '| A | B |',
    '|---|---|',
    '| 1 | 2 |',
    '',
    '```js',
    'console.log(1)',
    '```',
    '',
    '<script>alert(1)</script>',
    '',
    '[bad](javascript:alert(1))',
    '',
    `![图](assets/${id}/image-1.png)`,
    '',
    '![外链](https://example.com/pic.png)',
    '',
    '![丢失的图](assets/n_other_123456/secret.png)',
  ].join('\n'), id, '图片')

  assert.match(html, /<h1[^>]*>标题<\/h1>/)
  assert.match(html, /<strong>重点<\/strong>/)
  assert.match(html, /<a href="https:\/\/example\.com"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/)
  assert.match(html, /<ul>/)
  assert.match(html, /<blockquote>/)
  assert.match(html, /<table>/)
  assert.match(html, /<pre><code class="language-js">console\.log\(1\)/)
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.ok(!html.includes('<script>alert(1)</script>'))
  assert.ok(!/href="javascript:/i.test(html))
  assert.match(html, /<img src="\.\/api\/dsh-notes\/asset\?noteId=n_test_123456&amp;file=image-1\.png"/)
  assert.match(html, /<img src="https:\/\/example\.com\/pic\.png"/)
  assert.match(html, /class="dn-preview-missing-image">丢失的图<\/span>/)
})

test('dirty snapshots compare text and tag order deterministically', () => {
  const editor = { title: 'T', body: 'B', tags: ['a', 'b'], filename: 'x.md', revision: 1 }
  const baseline = snapshotOf(editor)
  assert.equal(snapshotMatches(editor, baseline), true)
  assert.equal(snapshotMatches({ ...editor, tags: ['b', 'a'] }, baseline), false)
  assert.equal(snapshotMatches({ ...editor, body: 'B2' }, baseline), false)
  assert.equal(snapshotMatches(editor, null), true)
})

test('render smoke: loading, onboarding, and configured-empty views build without errors', () => {
  const loading = renderWorkbench({})
  assert.equal(loading.stateIndex, 43)
  assert.ok(collect(loading.tree, (node) => typeof node.text === 'string' && node.text.includes(zh.loading)).length > 0)

  const onboarding = renderWorkbench({
    0: { configured: false, vaultPath: '', notes: [], tags: [], total: 0, matching: 0, warnings: [] },
    2: false,
  })
  assert.equal(onboarding.stateIndex, 43)
  assert.ok(collect(onboarding.tree, (node) => node.text === zh.setupTitle).length === 1)
  assert.ok(collect(onboarding.tree, (node) => typeof node.text === 'string' && node.text.includes('Markdown + YAML front matter')).length > 0)

  const empty = renderWorkbench({
    0: { configured: true, vaultPath: 'D:\\notes', notes: [], tags: [], total: 0, matching: 0, warnings: [] },
    2: false,
  })
  assert.equal(empty.stateIndex, 43)
  assert.ok(collect(empty.tree, (node) => node.text === zh.emptyListTitle).length === 1)
  assert.ok(collect(empty.tree, (node) => node.text === zh.emptyEditorTitle).length === 1)
})

test('render smoke: a note with tags and images, the settings dialog, and image preview', () => {
  const id = 'n_test_123456'
  const editor = {
    id,
    title: 'TypeScript 笔记',
    body: `## 标题\n\n正文\n\n![图](assets/${id}/image-1.png)`,
    tags: ['typescript', 'async'],
    created: '2026-12-18T05:20:00.000Z',
    updated: '2026-12-18T05:21:00.000Z',
    filename: '2026-12-18-TypeScript 笔记.md',
    revision: 123,
    isNew: false,
  }
  const overview = {
    configured: true,
    vaultPath: 'D:\\notes',
    notes: [{
      id, title: editor.title, tags: editor.tags, created: editor.created, updated: editor.updated,
      revision: editor.revision, filename: editor.filename, excerpt: '标题 正文 图', imageCount: 1,
    }],
    tags: [{ name: 'typescript', count: 1 }, { name: 'async', count: 1 }],
    total: 1,
    matching: 1,
    warnings: [],
  }

  const { tree, stateIndex } = renderWorkbench({
    0: overview, 2: false, 7: editor, 8: snapshotOf(editor),
  })
  assert.equal(stateIndex, 43)
  assert.ok(collect(tree, (node) => typeof node.text === 'string' && node.text.startsWith(zh.saved)).length === 1)
  assert.equal(collect(tree, (node) => node.type === 'textarea').length, 0)
  const previewHosts = collect(tree, (node) => node.props && node.props.dangerouslySetInnerHTML)
  assert.equal(previewHosts.length, 1)
  const previewHtml = previewHosts[0].props.dangerouslySetInnerHTML.__html
  assert.match(previewHtml, /<h2[^>]*>标题<\/h2>/)
  assert.match(previewHtml, /api\/dsh-notes\/asset\?noteId=n_test_123456&amp;file=image-1\.png/)
  const activeMode = collect(tree, (node) => node.type === 'button'
    && typeof node.props.className === 'string' && node.props.className.includes('dn-mode-btn')
    && node.props['aria-pressed'] === true)
  assert.equal(activeMode.length, 1)
  assert.ok(collect(tree, (node) => typeof node.text === 'string' && node.text.includes('TypeScript 笔记')).length >= 1)

  const editing = renderWorkbench({
    0: overview, 2: false, 7: editor, 8: snapshotOf(editor), 23: 'markdown',
  })
  assert.equal(editing.stateIndex, 43)
  assert.ok(collect(editing.tree, (node) => typeof node.type === 'function'
    && node.type.name === 'MarkdownEditor' && node.props.value === editor.body).length === 1)
  assert.equal(collect(editing.tree, (node) => node.type === 'textarea').length, 0)
  assert.ok(collect(editing.tree, (node) => node.props && node.props.role === 'toolbar'
    && node.props['aria-label'] === zh.formatTools).length === 1)
  assert.equal(collect(editing.tree, (node) => node.props && node.props.dangerouslySetInnerHTML).length, 0)

  const withSettings = renderWorkbench({
    0: overview, 2: false, 7: editor, 8: snapshotOf(editor),
    18: true, 19: 'D:\\notes',
  })
  assert.equal(withSettings.stateIndex, 43)
  assert.ok(collect(withSettings.tree, (node) => node.props && node.props.role === 'dialog').length >= 1)
  assert.ok(collect(withSettings.tree, (node) => typeof node.type === 'function' && node.type.name === 'VaultFields').length === 1)

  const withPreview = renderWorkbench({
    0: overview, 2: false, 7: editor, 8: snapshotOf(editor),
    22: { src: 'https://example.com/pic.png', alt: '示意图' },
  })
  assert.equal(withPreview.stateIndex, 43)
  assert.ok(collect(withPreview.tree, (node) => node.type === 'img' && node.props.src === 'https://example.com/pic.png').length === 1)
})

test('pinned is part of the dirty snapshot', () => {
  const editor = { title: 'T', body: 'B', tags: [], pinned: true }
  const baseline = snapshotOf({ ...editor, pinned: false })
  assert.equal(baseline.pinned, false)
  assert.equal(snapshotMatches(editor, baseline), false)
  assert.equal(snapshotMatches(editor, snapshotOf(editor)), true)
})

test('preview renders ==mark== only when enabled and overlays annotations safely', () => {
  const marked = renderMarkdown('==高亮==', 'n_test_123456', '图片', { enableMark: true })
  assert.match(marked, /<mark>高亮<\/mark>/)
  const plain = renderMarkdown('==高亮==', 'n_test_123456', '图片')
  assert.ok(!plain.includes('<mark>'))
  assert.ok(plain.includes('==高亮=='))

  const annotations = {
    'image-1.png': {
      width: 200, height: 100,
      shapes: [
        { type: 'rect', x: 0.1, y: 0.2, w: 0.3, h: 0.4, color: '#ff3b30', strokeWidth: 3 },
        { type: 'text', x: 0.2, y: 0.2, text: '<b>note</b>', color: '#ffffff', fontSize: 16 },
      ],
    },
  }
  const html = renderMarkdown('![pic](assets/n_test_123456/image-1.png)', 'n_test_123456', '图片', { annotations })
  assert.match(html, /<span class="dn-annotated" data-dn-file="image-1\.png">/)
  assert.match(html, /<svg class="dn-annotation-overlay" viewBox="0 0 200 100"/)
  assert.match(html, /<rect x="20\.0" y="20\.0"/)
  assert.ok(html.includes('&lt;b&gt;note&lt;/b&gt;'))
  assert.ok(!html.includes('<b>note</b>'))
  assert.match(html, /data-dn-file="image-1\.png"/)
})

test('selection excerpt action hands the text, session id and title to the plugin', () => {
  const calls = { saved: null, cleared: 0, dismissed: 0 }
  const state = { byId: { s1: { displayTitle: '会话标题' } } }
  const button = SelectionExcerptAction({
    t: (key) => zh[key] ?? key,
    sessionId: 's1',
    readText: () => '第一行\n第二行',
    clearSelection: () => { calls.cleared += 1 },
    dismiss: () => { calls.dismissed += 1 },
    useSessions: (selector) => selector(state),
    saveExcerpt: (payload) => { calls.saved = payload; return true },
  })
  assert.equal(button.type, 'button')
  assert.equal(button.children[0] ?? button.props.children, zh.excerptAdd)
  button.props.onClick()
  assert.deepEqual(calls.saved, { text: '第一行\n第二行', sessionId: 's1', sessionTitle: '会话标题' })
  assert.equal(calls.cleared, 1)
  assert.equal(calls.dismissed, 1)

  // A refused save leaves the selection and pill untouched.
  calls.cleared = 0
  calls.dismissed = 0
  const refused = SelectionExcerptAction({
    t: (key) => zh[key] ?? key, sessionId: 's1', readText: () => 'x',
    clearSelection: () => { calls.cleared += 1 }, dismiss: () => { calls.dismissed += 1 },
    useSessions: (selector) => selector(state), saveExcerpt: () => false,
  })
  refused.props.onClick()
  assert.equal(calls.cleared, 0)
  assert.equal(calls.dismissed, 0)

  excerptBus.pending = null
  excerptBus.publish({ text: 'x', sessionId: 's1' })
  assert.equal(excerptBus.takeFor('other'), null)
  assert.equal(excerptBus.pending.sessionId, 's1')
  assert.equal(excerptBus.takeFor('s1').text, 'x')
  assert.equal(excerptBus.pending, null)
})
