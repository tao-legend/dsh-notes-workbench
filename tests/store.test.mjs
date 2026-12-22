import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { promises as fsp } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { randomBytes } from 'node:crypto'

import {
  NotesError,
  NotesStore,
  makeExcerpt,
  newDraftId,
  parseNote,
  serializeNote,
} from '../lib/store.js'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl0+QAAAABJRU5ErkJggg==',
  'base64',
)

async function withStore(fn, configure = true) {
  const root = await fsp.mkdtemp(path.join(tmpdir(), 'dsh-notes-test-'))
  const dataDir = path.join(root, 'data')
  const vault = path.join(root, 'vault')
  const store = new NotesStore({ dataDir })
  try {
    if (configure) await store.setVaultPath(vault)
    await fn({ store, vault, dataDir, root })
  } finally {
    await fsp.rm(root, { recursive: true, force: true })
  }
}

test('starts unconfigured and requires a real directory', async () => {
  await withStore(async ({ store, vault, root }) => {
    assert.equal(store.vaultPath, '')
    await assert.rejects(() => store.list(), (error) => error instanceof NotesError && error.code === 'unconfigured')
    await assert.rejects(() => store.setVaultPath('relative/path'), /绝对路径/)
    const notDirectory = path.join(root, 'plain.txt')
    await fsp.writeFile(notDirectory, 'x')
    await assert.rejects(() => store.setVaultPath(notDirectory), /无法在这里创建或写入笔记库/)
    assert.equal(store.vaultPath, '')
    await store.setVaultPath(vault)
    assert.equal(store.vaultPath, vault)
    assert.equal((await store.list()).total, 0)
    const reloaded = new NotesStore({ dataDir: path.join(root, 'data') })
    assert.equal(reloaded.vaultPath, vault)
  }, false)
})

test('creates, reads, updates, renames, and rejects a stale update', async () => {
  await withStore(async ({ store, vault }) => {
    const id = newDraftId()
    const created = await store.saveNote({
      mode: 'create',
      id,
      title: 'TS 类型入门',
      body: '## 结论\n\n`unknown` 比 `any` 更安全。\n\n```ts\nlet a: unknown\n```',
      tags: ['typescript', '#类型', 'TypeScript'],
    })
    assert.equal(created.id, id)
    assert.deepEqual(created.tags, ['typescript', '类型'])
    assert.match(created.filename, /^\d{4}-\d{2}-\d{2}-TS 类型入门\.md$/)
    const raw = await fsp.readFile(path.join(vault, created.filename), 'utf8')
    assert.match(raw, new RegExp(`id: "${id}"`))
    assert.match(raw, /tags:\n  - "typescript"\n  - "类型"/)
    assert.match(raw, /## 结论/)

    const list = await store.list()
    assert.equal(list.total, 1)
    assert.equal(list.notes[0].imageCount, 0)
    const tagPairs = list.tags.map((tag) => [tag.name, tag.count]).sort((a, b) => a[0].localeCompare(b[0]))
    assert.deepEqual(tagPairs, [['typescript', 1], ['类型', 1]].sort((a, b) => a[0].localeCompare(b[0])))
    const loaded = await store.getNote(id)
    assert.match(loaded.body, /let a: unknown/)
    assert.equal(loaded.revision, created.revision)

    await new Promise((resolve) => setTimeout(resolve, 5))
    const updated = await store.saveNote({
      mode: 'update',
      id,
      title: 'TS 类型进阶',
      body: '外部术语保留：类型收窄。',
      tags: ['typescript', 'narrowing'],
      expectedRevision: created.revision,
    })
    assert.notEqual(updated.filename, created.filename)
    assert.match(updated.filename, /TS 类型进阶\.md$/)
    await assert.rejects(() => fsp.access(path.join(vault, created.filename)))
    assert.equal((await store.getNote(id)).title, 'TS 类型进阶')

    await assert.rejects(
      () => store.saveNote({
        mode: 'update', id, title: '不该写入', body: '不该写入', tags: [],
        expectedRevision: created.revision,
      }),
      (error) => error instanceof NotesError && error.code === 'conflict',
    )
    assert.equal((await store.getNote(id)).title, 'TS 类型进阶')
  })
})

test('uses content hashes for conflicts and can defer title-based renaming', async () => {
  await withStore(async ({ store, vault }) => {
    const created = await store.saveNote({ mode: 'create', title: '哈希冲突', body: '一', tags: [] })
    assert.match(created.contentHash, /^[0-9a-f]{64}$/)
    assert.equal((await store.getNote(created.id)).contentHash, created.contentHash)

    const deferred = await store.saveNote({
      mode: 'update', id: created.id, title: '改名但先不重命名', body: '二', tags: [],
      expectedHash: created.contentHash, renameFile: false,
    })
    assert.equal(deferred.filename, created.filename)
    assert.notEqual(deferred.contentHash, created.contentHash)

    const renamed = await store.saveNote({
      mode: 'update', id: created.id, title: '改名但先不重命名', body: '二', tags: [],
      expectedHash: deferred.contentHash, renameFile: true,
    })
    assert.notEqual(renamed.filename, created.filename)
    assert.match(renamed.filename, /改名但先不重命名\.md$/)
    assert.notEqual(renamed.contentHash, deferred.contentHash)

    // Rewrite externally while preserving the timestamp: the hash still conflicts.
    const file = path.join(vault, renamed.filename)
    const before = await fsp.stat(file)
    const raw = await fsp.readFile(file, 'utf8')
    await fsp.writeFile(file, raw.replace('二', '三'), 'utf8')
    await fsp.utimes(file, before.atime, before.mtime)
    await assert.rejects(
      () => store.saveNote({
        mode: 'update', id: created.id, title: 'x', body: 'y', tags: [], expectedHash: renamed.contentHash,
      }),
      (error) => error instanceof NotesError && error.code === 'conflict',
    )

    // Omitting the precondition is the explicit "overwrite with mine" path.
    const overwritten = await store.saveNote({
      mode: 'update', id: created.id, title: '改名但先不重命名', body: '四', tags: [], renameFile: false,
    })
    assert.equal(overwritten.filename, renamed.filename)
  })
})

test('handles duplicate title collisions, inline tags, and malformed notes', async () => {
  await withStore(async ({ store, vault }) => {
    const a = await store.saveNote({ mode: 'create', title: '同名', body: '甲', tags: [] })
    const b = await store.saveNote({ mode: 'create', title: '同名', body: '乙', tags: [] })
    assert.notEqual(a.filename, b.filename)
    assert.match(b.filename, /\(2\)\.md$/)
    assert.equal((await store.list()).total, 2)

    const externalId = 'n_external_1234'
    const external = serializeNote({
      id: externalId,
      title: '外部编辑的笔记',
      created: '2026-01-02T03:04:05.000Z',
      updated: '2026-01-02T03:04:05.000Z',
      tags: ['外部', 'quoted tag'],
      body: '从 VS Code 写入。',
    })
    await fsp.writeFile(path.join(vault, 'external.md'), external)
    const inlineId = 'n_inline_12345'
    await fsp.writeFile(path.join(vault, 'inline.md'), [
      '---',
      `id: ${inlineId}`,
      'title: 行内标签',
      'created: 2026-01-03T03:04:05.000Z',
      'updated: 2026-01-03T03:04:05.000Z',
      'tags: [alpha, "beta gamma"]',
      '---',
      '',
      '正文 with searchable words',
      '',
    ].join('\n'))
    await fsp.writeFile(path.join(vault, 'not-ours.md'), '# 不属于插件\n')
    await fsp.writeFile(path.join(vault, 'broken.md'), '---\nid: "n_broken_1234"\ntitle: "oops"\nbody without closing delimiter')

    const list = await store.list()
    assert.equal(list.total, 4)
    assert.ok(list.notes.some((note) => note.id === externalId && note.tags.includes('quoted tag')))
    assert.ok(list.notes.some((note) => note.id === inlineId && note.tags.includes('beta gamma')))
    assert.ok(list.warnings.some((warning) => warning.includes('broken.md')))
    assert.equal((await store.list({ tag: 'beta gamma' })).notes.length, 1)
    assert.equal((await store.list({ q: '外部 编辑' })).notes.length, 1)
    assert.equal((await store.list({ q: 'searchable words' })).notes.length, 1)
    assert.equal((await store.list({ q: '不存在的词' })).notes.length, 0)
  })
})

test('ignores foreign markdown and exports readable excerpts', () => {
  assert.equal(parseNote('---\ntitle: no id\n---\nbody'), null)
  assert.equal(parseNote('# hello'), null)
  const parsed = parseNote('---\nid: "n_test_external_1"\ntitle: T\ntags: []\n---\nBody')
  assert.equal(parsed.id, 'n_test_external_1')
  assert.equal(parsed.title, 'T')
  assert.equal(parsed.body, 'Body')
  const excerpt = makeExcerpt('# 标题\n\n![图](assets/a.png)\n\n```js\nconsole.log(1)\n```\n\n正文 **重点**')
  assert.match(excerpt, /标题/)
  assert.match(excerpt, /\[图片\]/)
  assert.match(excerpt, /\[代码\]/)
  assert.match(excerpt, /重点/)
  assert.ok(!excerpt.includes('assets/a.png'))
})

test('stores image assets and serves only safe image paths', async () => {
  await withStore(async ({ store, vault }) => {
    const note = await store.saveNote({ mode: 'create', title: '图片笔记', body: '文字', tags: [] })
    const asset = await store.saveAsset(note.id, PNG, { name: 'diagram.png', alt: '架构[图]' })
    assert.match(asset.path, new RegExp(`^assets/${note.id}/image-.*\\.png$`))
    assert.match(asset.markdown, /^!\[架构 图\]\(assets\//)
    const disk = await fsp.readFile(path.join(vault, asset.path))
    assert.deepEqual(disk, PNG)
    const served = await store.getAsset(note.id, asset.filename)
    assert.equal(served.mime, 'image/png')
    assert.deepEqual(served.data, PNG)

    await assert.rejects(() => store.saveAsset(note.id, Buffer.from('not an image')), /只支持 PNG/)
    await assert.rejects(() => store.saveAsset(note.id, Buffer.alloc(20 * 1024 * 1024 + 1, 1)), /20 MB/)
    await assert.rejects(() => store.getAsset(note.id, '..\\settings.json'), /图片文件名无效/)
    await assert.rejects(() => store.getAsset(note.id, 'file.txt'), /图片不存在/)
    await assert.rejects(() => store.getAsset('n_bad', asset.filename), /笔记 ID 无效/)

    const saved = await store.saveNote({
      mode: 'update', id: note.id, title: note.title,
      body: `看这张图：\n\n${asset.markdown}`, tags: ['image'],
      expectedRevision: note.revision,
    })
    const summary = (await store.list()).notes.find((item) => item.id === note.id)
    assert.equal(summary.imageCount, 1)
    assert.match((await store.getNote(note.id)).body, /assets\//)
    assert.equal(saved.title, '图片笔记')
  })
})

test('imports a remote image and surfaces fetch failures', async () => {
  await withStore(async ({ store }) => {
    const note = await store.saveNote({ mode: 'create', title: '远程图', body: '正文', tags: [] })
    const server = createServer((request, response) => {
      if (request.url === '/pic.png') {
        response.writeHead(200, { 'content-type': 'image/png', 'content-length': PNG.length })
        response.end(PNG)
      } else {
        response.writeHead(404)
        response.end('missing')
      }
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()
    try {
      const result = await store.importImage(note.id, `http://127.0.0.1:${port}/pic.png`, '示意图')
      assert.match(result.markdown, /!\[示意图\]\(assets\//)
      assert.equal((await store.getAsset(note.id, result.filename)).mime, 'image/png')
      await assert.rejects(() => store.importImage(note.id, `http://127.0.0.1:${port}/missing.png`), /HTTP 404/)
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
    await assert.rejects(() => store.importImage(note.id, 'file:///etc/passwd'), /只支持 http/)
    await assert.rejects(() => store.importImage(note.id, 'not a url'), /URL 格式不正确/)
  })
})

test('honors an AbortSignal while downloading and before saving an asset', async () => {
  await withStore(async ({ store, vault }) => {
    const note = await store.saveNote({ mode: 'create', title: '取消下载', body: '正文', tags: [] })
    const server = createServer((request, response) => {
      if (request.url === '/slow.png') {
        setTimeout(() => {
          if (response.destroyed) return
          response.writeHead(200, { 'content-type': 'image/png', 'content-length': PNG.length })
          response.end(PNG)
        }, 200)
      } else {
        response.writeHead(404)
        response.end('missing')
      }
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()
    try {
      const controller = new AbortController()
      const pending = store.importImage(note.id, `http://127.0.0.1:${port}/slow.png`, '慢图', controller.signal)
      setTimeout(() => controller.abort(), 30)
      await assert.rejects(pending, (error) => error instanceof NotesError && error.code === 'aborted')
      await new Promise((resolve) => setTimeout(resolve, 280))
      await assert.rejects(() => fsp.access(path.join(vault, 'assets', note.id)))
      server.closeAllConnections?.()
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }

    const alreadyAborted = new AbortController()
    alreadyAborted.abort()
    await assert.rejects(
      () => store.saveAsset(note.id, PNG, { name: 'x.png', signal: alreadyAborted.signal }),
      (error) => error instanceof NotesError && error.code === 'aborted',
    )
    await assert.rejects(() => fsp.access(path.join(vault, 'assets', note.id)))
  })
})

test('deletes notes with their assets, and cleans up abandoned drafts', async () => {
  await withStore(async ({ store, vault }) => {
    const note = await store.saveNote({ mode: 'create', title: '要删除', body: '正文', tags: [] })
    const asset = await store.saveAsset(note.id, PNG, { name: 'a.png' })
    await store.deleteNote(note.id)
    await assert.rejects(() => fsp.access(path.join(vault, note.filename)))
    await assert.rejects(() => fsp.access(path.join(vault, 'assets', note.id)))
    await assert.rejects(() => store.getNote(note.id), /没有找到/)

    const draftId = newDraftId()
    await store.saveAsset(draftId, PNG, { name: 'draft.png' })
    assert.equal((await store.discardDraft(draftId)).removed, true)
    await assert.rejects(() => fsp.access(path.join(vault, 'assets', draftId)))

    const saved = await store.saveNote({ mode: 'create', id: draftId, title: '已保存草稿', body: '正文', tags: [] })
    assert.equal((await store.discardDraft(saved.id)).removed, false)
  })
})

test('rejects oversized bodies and malformed update input', async () => {
  await withStore(async ({ store }) => {
    await assert.rejects(() => store.saveNote({ mode: 'create', title: '', body: 'x', tags: [] }), /请填写标题/)
    await assert.rejects(() => store.saveNote({ mode: 'create', title: 'x', body: 'x', tags: 'abc' }), /标签必须是列表/)
    await assert.rejects(
      () => store.saveNote({ mode: 'create', title: 'x', body: 'x'.repeat(1_000_001), tags: [] }),
      /正文超过 100 万字符/
    )
    await assert.rejects(
      () => store.saveNote({ mode: 'update', id: 'n_missing_12345', title: 'x', body: 'x', tags: [] }),
      /已不存在/,
    )
  })
})

test('allows a note whose body is empty or whitespace-only', async () => {
  await withStore(async ({ store, vault }) => {
    const created = await store.saveNote({ mode: 'create', title: '只有标题', body: '', tags: ['only-title'] })
    assert.equal(created.body, '')
    const raw = await fsp.readFile(path.join(vault, created.filename), 'utf8')
    assert.match(raw, /---\n$/)
    assert.equal((await store.getNote(created.id)).body, '')
    const summary = (await store.list()).notes.find((note) => note.id === created.id)
    assert.equal(summary.excerpt, '')
    assert.equal(summary.imageCount, 0)

    const whitespace = await store.saveNote({ mode: 'create', title: '空白正文', body: ' \n\t  ', tags: [] })
    assert.equal(whitespace.body, '')

    const withBody = await store.saveNote({
      mode: 'update', id: created.id, title: created.title, body: '临时正文', tags: ['only-title'],
      expectedRevision: created.revision,
    })
    const emptiedAgain = await store.saveNote({
      mode: 'update', id: created.id, title: created.title, body: '', tags: [],
      expectedRevision: withBody.revision,
    })
    assert.equal(emptiedAgain.body, '')
    assert.equal((await store.getNote(created.id)).body, '')
  })
})

test('random draft ids are URL and filename safe', () => {
  for (let i = 0; i < 20; i += 1) {
    const id = newDraftId()
    assert.match(id, /^n_[a-z0-9]+_[a-f0-9]{12}$/)
    assert.ok(!id.includes('/') && !id.includes('\\') && !id.includes('..'))
  }
})
