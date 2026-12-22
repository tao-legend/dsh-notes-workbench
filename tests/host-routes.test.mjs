import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { apply } from '../index.js'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl0+QAAAABJRU5ErkJggg==',
  'base64',
)

async function withRoutes(fn) {
  const root = await fsp.mkdtemp(path.join(tmpdir(), 'dsh-notes-routes-'))
  const dataDir = path.join(root, 'data')
  const vault = path.join(root, 'vault')
  const previous = process.env.DSH_NOTES_DATA_DIR
  process.env.DSH_NOTES_DATA_DIR = dataDir
  const routes = new Map()
  const errors = []
  const ctx = {
    logger: {
      warn() {},
      error(message) { errors.push(String(message)) },
    },
    inject(names, callback) {
      const connection = {
        fetch: {
          register(route) {
            assert.equal(routes.has(route.path), false, `duplicate route ${route.path}`)
            routes.set(route.path, route)
            return async () => {}
          },
        },
      }
      const scope = {
        connection,
        effect(fn) {
          fn()
          return () => {}
        },
      }
      if (names.includes('connection')) callback(scope)
    },
  }
  try {
    apply(ctx)
    assert.ok(routes.size >= 10)
    const call = async (suffix, options = {}) => {
      const url = new URL(`http://127.0.0.1:7039/api/dsh-notes${suffix}`)
      const route = routes.get(url.pathname)
      assert.ok(route, `missing route for ${url.pathname}`)
      const method = options.method ?? 'GET'
      assert.ok(route.methods.includes(method), `${method} not registered for ${url.pathname}`)
      const request = new Request(url, {
        method,
        headers: options.headers,
        body: options.body,
      })
      return route.fetch(request)
    }
    const json = async (suffix, options) => {
      const response = await call(suffix, options)
      return { status: response.status, body: await response.json() }
    }
    const post = (suffix, body) => json(suffix, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    await fn({ call, json, post, vault, dataDir, root, errors })
  } finally {
    if (previous === undefined) delete process.env.DSH_NOTES_DATA_DIR
    else process.env.DSH_NOTES_DATA_DIR = previous
    await fsp.rm(root, { recursive: true, force: true })
  }
}

test('host routes cover settings, notes, assets, validation, conflicts, and deletion', async () => {
  await withRoutes(async ({ call, json, post, vault }) => {
    const health = await json('/health')
    assert.equal(health.status, 200)
    assert.equal(health.body.ok, true)

    const unconfigured = await json('/overview')
    assert.equal(unconfigured.body.configured, false)
    assert.deepEqual(unconfigured.body.notes, [])

    const badSettings = await post('/settings', { vaultPath: 'relative-path' })
    assert.equal(badSettings.status, 400)
    assert.equal(badSettings.body.ok, false)
    assert.match(badSettings.body.error.message, /绝对路径/)

    const settings = await post('/settings', { vaultPath: vault })
    assert.equal(settings.status, 200)
    assert.equal(settings.body.vaultPath, vault)
    assert.equal((await json('/overview')).body.configured, true)

    const draft = await post('/draft-id', {})
    assert.equal(draft.status, 200)
    const id = draft.body.id
    assert.match(id, /^n_/)

    const uploadResponse = await call(`/upload-image?noteId=${encodeURIComponent(id)}&name=diagram.png`, {
      method: 'POST',
      headers: { 'content-type': 'image/png' },
      body: PNG,
    })
    assert.equal(uploadResponse.status, 200)
    const uploaded = await uploadResponse.json()
    assert.equal(uploaded.ok, true)
    assert.match(uploaded.asset.path, new RegExp(`^assets/${id}/`))

    const create = await post('/save', {
      mode: 'create', id,
      title: '路由测试笔记',
      body: `这张图很重要：\n\n${uploaded.asset.markdown}`,
      tags: ['route-test', 'TypeScript'],
    })
    assert.equal(create.status, 200)
    assert.equal(create.body.note.id, id)
    assert.match(create.body.note.filename, /路由测试笔记\.md$/)
    const revision = create.body.note.revision

    const overview = await json('/overview?q=路由&tag=route-test')
    assert.equal(overview.body.total, 1)
    assert.equal(overview.body.notes.length, 1)
    assert.equal(overview.body.notes[0].imageCount, 1)
    assert.equal(overview.body.notes[0].title, '路由测试笔记')
    assert.equal((await json('/overview?tag=missing')).body.notes.length, 0)

    const note = await json(`/note?id=${encodeURIComponent(id)}`)
    assert.equal(note.status, 200)
    assert.match(note.body.note.body, /assets\//)
    const assetResponse = await call(`/asset?noteId=${encodeURIComponent(id)}&file=${encodeURIComponent(uploaded.asset.filename)}`)
    assert.equal(assetResponse.status, 200)
    assert.equal(assetResponse.headers.get('content-type'), 'image/png')
    assert.deepEqual(Buffer.from(await assetResponse.arrayBuffer()), PNG)

    const badAsset = await call(`/asset?noteId=${encodeURIComponent(id)}&file=..%2F..%2Fsettings.json`)
    assert.equal(badAsset.status, 400)

    const update = await post('/save', {
      mode: 'update', id,
      title: '路由测试笔记（更新）',
      body: '更新后的正文。',
      tags: ['route-test'],
      expectedRevision: revision,
    })
    assert.equal(update.status, 200)
    assert.match(update.body.note.filename, /（更新）.md$/)
    const newRevision = update.body.note.revision

    const conflict = await post('/save', {
      mode: 'update', id,
      title: '冲突', body: '冲突', tags: [],
      expectedRevision: revision,
    })
    assert.equal(conflict.status, 409)
    assert.equal(conflict.body.error.code, 'conflict')
    assert.equal((await json(`/note?id=${encodeURIComponent(id)}`)).body.note.title, '路由测试笔记（更新）')

    const malformed = await call('/save', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{broken',
    })
    assert.equal(malformed.status, 400)
    assert.equal((await malformed.json()).error.code, 'invalid-input')

    assert.equal((await json('/note?id=n_missing_12345')).status, 404)
    assert.equal((await post('/save', { mode: 'update', id: 'n_missing_12345', title: 'x', body: 'x', tags: [] })).status, 404)

    const removed = await post('/delete', { id })
    assert.equal(removed.status, 200)
    assert.equal((await json('/note?id=' + id)).status, 404)
    assert.equal((await json('/overview')).body.total, 0)
    assert.equal(newRevision > 0, true)
  })
})

test('host routes report unreadable vaults without hiding the settings entry', async () => {
  await withRoutes(async ({ json, post, vault, root }) => {
    await post('/settings', { vaultPath: vault })
    await fsp.rm(vault, { recursive: true, force: true })
    const overview = await json('/overview')
    assert.equal(overview.status, 200)
    assert.equal(overview.body.configured, true)
    assert.match(overview.body.vaultError, /不存在/)
    assert.deepEqual(overview.body.notes, [])

    const draft = await post('/draft-id', {})
    const upload = await json(`/upload-image?noteId=${draft.body.id}&name=own`, { method: 'POST', body: PNG })
    assert.equal(upload.status, 200)
    const discarded = await post('/discard-draft', { id: draft.body.id })
    assert.equal(discarded.body.removed, true)
    await assert.rejects(() => fsp.access(path.join(vault, 'assets', draft.body.id)))
    assert.equal((await fsp.readdir(path.join(root))).includes('vault'), true)
  })
})

test('host save route accepts a note with an empty body', async () => {
  await withRoutes(async ({ post, json, vault }) => {
    await post('/settings', { vaultPath: vault })
    const create = await post('/save', {
      mode: 'create',
      title: '只有标题',
      body: '',
      tags: [],
    })
    assert.equal(create.status, 200)
    assert.equal(create.body.note.body, '')
    const id = create.body.note.id
    const loaded = await json(`/note?id=${encodeURIComponent(id)}`)
    assert.equal(loaded.status, 200)
    assert.equal(loaded.body.note.body, '')
    const overview = await json('/overview')
    assert.equal(overview.body.total, 1)
    assert.equal(overview.body.notes[0].title, '只有标题')
    assert.equal(overview.body.notes[0].excerpt, '')
  })
})

test('host routes expose appearance, foreign Markdown, trash and annotation APIs', async () => {
  await withRoutes(async ({ post, json, call, vault }) => {
    await post('/settings', { vaultPath: vault })

    const appearance = await post('/appearance', {
      background: '#1a1d21', previewFontSize: 18, editorFontSize: 15,
      lineHeight: 1.9, contentWidth: 900, highlightSyntax: false,
    })
    assert.equal(appearance.status, 200)
    assert.equal(appearance.body.appearance.background, '#1a1d21')
    assert.equal((await json('/overview')).body.appearance.previewFontSize, 18)

    await fsp.writeFile(path.join(vault, 'plain.md'), '# Plain\n\nbody filter-me', 'utf8')
    const overview = await json('/overview?q=filter-me')
    assert.equal(overview.body.foreign.length, 1)
    assert.equal(overview.body.foreign[0].file, 'plain.md')
    const preview = await json('/foreign-note?file=plain.md')
    assert.match(preview.body.file.body, /body filter-me/)
    assert.match(preview.body.file.hash, /^[0-9a-f]{64}$/)
    const imported = await post('/import-markdown', {
      file: 'plain.md', mode: 'copy', expectedHash: preview.body.file.hash,
    })
    assert.equal(imported.status, 200)
    assert.equal(imported.body.note.title, 'Plain')
    assert.equal((await json('/overview')).body.foreign.length, 1, 'copy import keeps the original file')
    const badForeign = await json('/foreign-note?file=..%2Fsettings.json')
    assert.equal(badForeign.status, 400)

    const draft = await post('/draft-id', {})
    const id = draft.body.id
    const uploadResponse = await call(`/upload-image?noteId=${encodeURIComponent(id)}&name=pic.png`, {
      method: 'POST',
      headers: { 'content-type': 'image/png' },
      body: PNG,
    })
    const uploaded = await uploadResponse.json()
    const created = await post('/save', {
      mode: 'create', id, title: 'API 测试笔记', body: `![pic](${uploaded.asset.path})`, tags: [],
    })
    assert.equal(created.status, 200)
    const file = uploaded.asset.filename
    const annotations = {
      width: 100, height: 80,
      shapes: [{ type: 'rect', x: 0.1, y: 0.1, w: 0.2, h: 0.2, color: '#ff3b30', strokeWidth: 3 }],
    }
    const savedAnnotations = await post('/annotations-save', { noteId: id, file, annotations })
    assert.equal(savedAnnotations.status, 200)
    assert.equal(savedAnnotations.body.annotations.shapes.length, 1)
    const annotationMap = await json(`/annotations-map?noteId=${encodeURIComponent(id)}`)
    assert.equal(annotationMap.body.annotations[file].shapes[0].type, 'rect')
    const badAnnotations = await post('/annotations-save', { noteId: id, file, annotations: { width: 0, height: 1, shapes: [] } })
    assert.equal(badAnnotations.status, 400)

    const removed = await post('/delete', { id })
    assert.equal(removed.status, 200)
    assert.equal(removed.body.trashed, true)
    const trash = await json('/trash')
    assert.equal(trash.body.items.length, 1)
    assert.equal(trash.body.items[0].id, id)
    assert.equal(trash.body.items[0].hasAssets, true)
    const restored = await post('/trash-restore', { trashId: removed.body.trashId })
    assert.equal(restored.status, 200)
    assert.equal(restored.body.note.id, id)
    assert.equal((await json(`/note?id=${encodeURIComponent(id)}`)).status, 200)

    const removedAgain = await post('/delete', { id })
    const trashAgain = await json('/trash')
    assert.equal(trashAgain.body.items.length, 1)
    assert.equal(trashAgain.body.items[0].trashId, removedAgain.body.trashId)
    const purged = await post('/trash-purge', { trashId: removedAgain.body.trashId })
    assert.equal(purged.status, 200)
    assert.equal(purged.body.removed, true)
    assert.equal((await json('/trash')).body.items.length, 0)
  })
})
