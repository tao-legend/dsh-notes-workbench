import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { NotesError, NotesStore, newDraftId, parseNote, serializeNote } from '../lib/store.js'
import { normalizeAnnotations } from '../lib/annotations.js'
import { normalizeAppearance, paletteForBackground, appearanceCssVars } from '../lib/appearance.js'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl0+QAAAABJRU5ErkJggg==',
  'base64',
)

async function withStore(fn) {
  const root = await fsp.mkdtemp(path.join(tmpdir(), 'dsh-notes-features-'))
  const dataDir = path.join(root, 'data')
  const vault = path.join(root, 'vault')
  const store = new NotesStore({ dataDir })
  try {
    await store.setVaultPath(vault)
    await fn({ store, vault, dataDir, root })
  } finally {
    await fsp.rm(root, { recursive: true, force: true })
  }
}

test('pinned and source provenance fields round-trip and survive old-client updates', async () => {
  await withStore(async ({ store, vault }) => {
    const id = newDraftId()
    const created = await store.saveNote({
      mode: 'create', id, title: '摘录', body: '> 选中的话', tags: [],
      sourceSessionId: 'session-123', sourceSessionTitle: '对话标题',
    })
    assert.equal(created.pinned, false)
    assert.equal(created.sourceSessionId, 'session-123')
    let note = await store.getNote(id)
    assert.equal(note.sourceSessionTitle, '对话标题')
    const second = await store.saveNote({
      mode: 'update', id, title: '摘录', body: '> 选中的话', tags: [],
      expectedHash: created.contentHash, pinned: true, renameFile: false,
    })
    assert.equal(second.pinned, true)
    note = await store.getNote(id)
    assert.equal(note.pinned, true)
    assert.equal(note.sourceSessionId, 'session-123', 'source is kept when an older client omits it')
    // The pinned line is plain front matter.
    const listed = await store.list()
    assert.equal(listed.notes[0].pinned, true)
    const rawText = await fsp.readFile(path.join(vault, listed.notes.find((n) => n.id === id).filename), 'utf8')
    assert.match(rawText, /^pinned: true$/m)
    assert.match(rawText, /^sourceSessionId: "session-123"$/m)
    const other = await store.saveNote({ mode: 'create', title: '其他', body: 'x', tags: [] })
    const ordered = await store.list()
    assert.equal(ordered.notes[0].id, id, 'pinned notes sort first')
    assert.equal(ordered.notes[1].id, other.id)
    // Update without pinned keeps true.
    const third = await store.saveNote({
      mode: 'update', id, title: '摘录', body: '> 选中的话', tags: [], expectedHash: second.contentHash, renameFile: false,
    })
    assert.equal(third.pinned, true)
    const reread = parseNote(await fsp.readFile(path.join(vault, (await store.list()).notes.find((n) => n.id === id).filename), 'utf8'))
    assert.equal(reread.sourceSessionId, 'session-123')
    assert.equal(reread.pinned, true)
  })
})

test('sorting modes: created and title, with pinned first', async () => {
  await withStore(async ({ store }) => {
    const a = await store.saveNote({ mode: 'create', title: 'Bravo', body: 'one', tags: [] })
    await new Promise((resolve) => setTimeout(resolve, 15))
    const b = await store.saveNote({ mode: 'create', title: 'Alpha', body: 'two', tags: [] })
    const byTitle = await store.list({ sort: 'title' })
    assert.deepEqual(byTitle.notes.map((n) => n.title), ['Alpha', 'Bravo'])
    const byCreated = await store.list({ sort: 'created' })
    assert.equal(byCreated.notes[0].id, b.id)
    await store.saveNote({ mode: 'update', id: a.id, title: 'Bravo', body: 'one', tags: [], pinned: true, expectedHash: a.contentHash })
    const pinnedTitle = await store.list({ sort: 'title' })
    assert.equal(pinnedTitle.notes[0].id, a.id)
  })
})

test('foreign Markdown is listed, searchable, and copy-imported without touching the original', async () => {
  await withStore(async ({ store, vault }) => {
    const original = '# 外部笔记\n\n这是 **普通** Markdown 正文，含关键词 filter-me。\n'
    await fsp.writeFile(path.join(vault, 'external.md'), original, 'utf8')
    let data = await store.list()
    assert.equal(data.total, 0)
    assert.equal(data.foreignTotal, 1)
    assert.equal(data.foreign[0].file, 'external.md')
    assert.equal(data.foreign[0].title, '外部笔记')
    assert.match(data.foreign[0].excerpt, /filter-me/)
    assert.equal((await store.list({ q: 'filter-me' })).foreign.length, 1)
    assert.equal((await store.list({ q: 'not-there' })).foreign.length, 0)

    const preview = await store.getForeignNote('external.md')
    assert.equal(preview.body, original)
    assert.match(preview.hash, /^[0-9a-f]{64}$/)
    await assert.rejects(() => store.getForeignNote('../external.md'), (error) => error instanceof NotesError)

    const imported = await store.importForeignMarkdown('external.md', { mode: 'copy', expectedHash: preview.hash })
    assert.equal(imported.mode, 'copy')
    assert.equal(imported.note.title, '外部笔记')
    assert.match(imported.note.body, /filter-me/)
    assert.equal(await fsp.readFile(path.join(vault, 'external.md'), 'utf8'), original, 'copy import leaves the original untouched')
    data = await store.list()
    assert.equal(data.total, 1)
    assert.equal(data.foreignTotal, 1, 'copy import keeps the original foreign file')
    assert.equal(data.foreign[0].file, 'external.md')
    const managed = await store.getNote(imported.note.id)
    assert.match(managed.body, /\*\*普通\*\*/)
  })
})

test('in-place adopt inserts only the plugin front matter, keeps a backup, and rejects stale hashes', async () => {
  await withStore(async ({ store, vault }) => {
    const original = '---\ntitle: External\ncustom: keep\n---\n\n# Heading\n\nBody with **bold** text.\n'
    await fsp.writeFile(path.join(vault, 'foreign.md'), original, 'utf8')
    await fsp.writeFile(path.join(vault, 'other.md'), '# Other\n', 'utf8')
    const preview = await store.getForeignNote('foreign.md')
    await assert.rejects(
      () => store.importForeignMarkdown('foreign.md', { mode: 'adopt', expectedHash: '0'.repeat(64) }),
      (error) => error instanceof NotesError && error.code === 'conflict',
    )
    const adopted = await store.importForeignMarkdown('foreign.md', { mode: 'adopt', expectedHash: preview.hash })
    assert.equal(adopted.mode, 'adopt')
    assert.match(adopted.backup, /^\.dsh-notes\/backups\//)
    const backup = await fsp.readFile(path.join(vault, ...adopted.backup.split('/')), 'utf8')
    assert.equal(backup, original)
    assert.equal((await fsp.stat(path.join(vault, 'foreign.md'))).isFile(), true, 'the original filename is kept for in-place adoption')
    const raw = await fsp.readFile(path.join(vault, 'foreign.md'), 'utf8')
    assert.ok(raw.startsWith('---\nid: "n_'))
    assert.ok(raw.includes('title: "External"'), 'title comes from the existing front matter heading/filename heuristics')
    const note = await store.getNote(adopted.note.id)
    assert.ok(note.body.includes('custom: keep'), 'unknown front matter stays in the body text, untouched')
    assert.ok(note.body.includes('Body with **bold** text.'))
    const scanned = await store.list()
    assert.equal(scanned.total, 1)
    assert.equal(scanned.foreignTotal, 1, 'other.md is still foreign')
    assert.equal(scanned.foreign[0].file, 'other.md')
  })
})

test('delete moves a note and its assets to the trash; restore and purge work', async () => {
  await withStore(async ({ store, vault }) => {
    const id = newDraftId()
    await store.saveAsset(id, PNG, { name: 'diagram.png' })
    const created = await store.saveNote({
      mode: 'create', id, title: '待删除笔记', tags: ['trash-test'],
      body: '正文内容\n\n![diagram](assets/ID/image.png)'.replace('ID', id),
    })
    const assetDir = path.join(vault, 'assets', id)
    const assetFiles = await fsp.readdir(assetDir)
    assert.ok(assetFiles.some((name) => /\.png$/.test(name)))

    const removed = await store.deleteNote(id)
    assert.equal(removed.trashed, true)
    assert.match(removed.trashId, /^t_/)
    await assert.rejects(() => store.getNote(id), (error) => error instanceof NotesError && error.code === 'not-found')
    assert.equal((await store.list()).total, 0)
    await assert.rejects(() => fsp.access(assetDir))
    assert.equal((await fsp.readdir(vault)).filter((name) => name.endsWith('.md')).length, 0)
    const trash = await store.listTrash()
    assert.equal(trash.length, 1)
    assert.equal(trash[0].id, id)
    assert.equal(trash[0].title, '待删除笔记')
    assert.equal(trash[0].hasAssets, true)
    assert.match(trash[0].excerpt, /正文内容/)

    const restored = await store.restoreTrash(removed.trashId)
    assert.equal(restored.note.id, id)
    assert.equal(restored.filename, created.filename)
    assert.match((await store.getNote(id)).body, /正文内容/)
    assert.ok((await fsp.readdir(assetDir)).length >= 1)
    const asset = await fsp.readdir(assetDir)
    const served = await store.getAsset(id, asset.find((name) => name.endsWith('.png')))
    assert.equal(served.size, PNG.length)
    assert.equal((await store.listTrash()).length, 0)

    await store.deleteNote(id)
    const second = await store.listTrash()
    const purged = await store.purgeTrash(second[0].trashId)
    assert.equal(purged.removed, true)
    assert.equal((await store.listTrash()).length, 0)
    await assert.rejects(() => store.purgeTrash(second[0].trashId))
  })
})

test('annotations validate, persist per image, and clear when emptied', async () => {
  await withStore(async ({ store, vault }) => {
    const id = newDraftId()
    const asset = await store.saveAsset(id, PNG, { name: 'diagram.png' })
    const annotations = {
      width: 1, height: 1,
      shapes: [
        { type: 'rect', x: 0.1, y: 0.2, w: 0.4, h: 0.3, color: '#FF3B30', strokeWidth: 4 },
        { type: 'ellipse', x: 0.5, y: 0.5, w: 0.2, h: 0.2, color: '#0a84ff', strokeWidth: 2 },
        { type: 'arrow', x1: 0.1, y1: 0.1, x2: 0.8, y2: 0.9, color: '#34c759', strokeWidth: 3 },
        { type: 'text', x: 0.2, y: 0.3, text: '重点 <here>', color: '#ffffff', fontSize: 18 },
        { type: 'bogus', x: 0 },
      ],
    }
    const saved = await store.saveAnnotations(id, asset.filename, annotations)
    assert.equal(saved.shapes.length, 4)
    assert.equal(saved.shapes[0].color, '#ff3b30')
    const map = await store.getAnnotationsMap(id)
    assert.equal(map[asset.filename].shapes.length, 4)
    assert.equal(map[asset.filename].shapes[3].text, '重点 <here>')
    assert.equal((await store.getAnnotations(id, asset.filename)).shapes.length, 4)
    assert.ok((await fsp.readdir(path.join(vault, 'assets', id))).includes(`${asset.filename}.annotations.json`))

    await assert.rejects(
      () => store.saveAnnotations(id, asset.filename, { width: 0, height: 1, shapes: [] }),
      (error) => error instanceof NotesError && error.code === 'invalid-input',
    )
    await assert.rejects(
      () => store.saveAnnotations(id, 'missing.png', annotations),
      (error) => error instanceof NotesError && error.code === 'not-found',
    )
    await assert.rejects(
      () => store.saveAnnotations(id, '../x.png', annotations),
      (error) => error instanceof NotesError && error.code === 'invalid-input',
    )

    const cleared = await store.saveAnnotations(id, asset.filename, { width: 1, height: 1, shapes: [] })
    assert.equal(cleared.shapes.length, 0)
    assert.deepEqual(await store.getAnnotationsMap(id), {})
    assert.equal((await fsp.readdir(path.join(vault, 'assets', id))).includes(`${asset.filename}.annotations.json`), false)
  })
})

test('normalizeAnnotations clamps values, drops malformed shapes, and rejects structural junk', () => {
  const result = normalizeAnnotations({
    width: 800.4, height: 600.6,
    shapes: [
      { type: 'rect', x: -0.5, y: 0.2, w: 2, h: 0.3, color: 'red', strokeWidth: 99 },
      { type: 'text', x: 0.1, y: 0.2, text: ' hi\nthere ', fontSize: 999 },
      null, { type: 'rect', x: 'x', y: 0, w: 1, h: 1 },
    ],
  })
  assert.equal(result.width, 800)
  assert.equal(result.height, 601)
  assert.equal(result.shapes.length, 2)
  assert.equal(result.shapes[0].color, '#ff3b30')
  assert.equal(result.shapes[0].strokeWidth, 24)
  assert.equal(result.shapes[0].x, 0)
  assert.equal(result.shapes[0].w, 1)
  assert.equal(result.shapes[1].text, 'hi there')
  assert.equal(result.shapes[1].fontSize, 96)
  assert.throws(() => normalizeAnnotations({ width: 0, height: 1, shapes: [] }))
  assert.throws(() => normalizeAnnotations({ width: 1, height: 1, shapes: 'no' }))
})

test('appearance preferences validate, persist in settings.json and survive vault changes', async () => {
  await withStore(async ({ store, vault, dataDir }) => {
    const defaults = store.getAppearance()
    assert.equal(defaults.background, 'default')
    assert.equal(defaults.previewFontSize, 14)
    const updated = await store.setAppearance({
      background: '#F3EEF9', previewFontSize: 99, editorFontSize: 4, lineHeight: 9,
      contentWidth: 5, highlightSyntax: false, bogus: 'x',
    })
    assert.equal(updated.background, '#f3eef9')
    assert.equal(updated.previewFontSize, 22)
    assert.equal(updated.editorFontSize, 11)
    assert.equal(updated.lineHeight, 2.3)
    assert.equal(updated.contentWidth, 600)
    assert.equal(updated.highlightSyntax, false)
    assert.equal(Object.prototype.hasOwnProperty.call(updated, 'bogus'), false)

    const settings = JSON.parse(await fsp.readFile(path.join(dataDir, 'settings.json'), 'utf8'))
    assert.equal(settings.ui.background, '#f3eef9')
    const reopened = new NotesStore({ dataDir })
    assert.equal(reopened.getAppearance().highlightSyntax, false)
    await reopened.setVaultPath(vault)
    assert.equal(reopened.getAppearance().background, '#f3eef9')
    await store.setAppearance({ background: 'not-a-color' })
    assert.equal(store.getAppearance().background, 'default')
  })
})

test('appearance palette derives readable text from luminance', () => {
  const dark = paletteForBackground('#1a1d21')
  assert.ok(dark.text.length === 7)
  const light = paletteForBackground('#f6f0e0')
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722
  }
  assert.ok(lum(dark.bg) < lum(dark.text))
  assert.ok(lum(light.bg) > lum(light.text))
  assert.equal(paletteForBackground('default'), null)
  const vars = appearanceCssVars({ background: '#f6f0e0', previewFontSize: 16 })
  assert.equal(vars['--dn-bg'], '#f6f0e0')
  assert.equal(vars['--dn-preview-font-size'], '16px')
})

test('scan cache reflects external edits and write operations', async () => {
  await withStore(async ({ store, vault }) => {
    const created = await store.saveNote({ mode: 'create', title: '缓存一', body: '第一版', tags: [] })
    assert.equal((await store.list()).notes[0].title, '缓存一')
    assert.equal((await store.list()).notes[0].title, '缓存一')
    const file = path.join(vault, created.filename)
    // External rewrite (new mtime/size) must be visible without a restart.
    const raw = await fsp.readFile(file, 'utf8')
    await fsp.writeFile(file, raw.replace('title: "缓存一"', 'title: "外部改名"'), 'utf8')
    const afterExternal = await store.getNote(created.id)
    assert.equal(afterExternal.title, '外部改名')
    assert.equal((await store.list()).notes[0].title, '外部改名')
    // Our own write invalidates the cache.
    await store.saveNote({ mode: 'update', id: created.id, title: '再次改名', body: '新正文', tags: [], expectedHash: afterExternal.contentHash, renameFile: false })
    assert.equal((await store.list()).notes[0].title, '再次改名')
    assert.equal((await store.list()).total, 1)
    // The cache still parses valid fields after round-trip.
    const parsed = parseNote(serializeNote({ ...parseNote(raw), title: 'X' }))
    assert.equal(parsed.title, 'X')
  })
})
