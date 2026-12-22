import { NotesError, NotesStore, newDraftId } from './lib/store.js'

export const name = 'dsh-notes-workbench'

const API_PREFIX = '/api/dsh-notes'

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

function success(body = {}) {
  return jsonResponse(200, { ok: true, ...body })
}

function failure(error) {
  if (error instanceof NotesError) {
    return jsonResponse(error.status, {
      ok: false,
      error: { code: error.code, message: error.message },
    })
  }
  const message = error instanceof Error ? error.message : String(error)
  return jsonResponse(500, {
    ok: false,
    error: { code: 'internal', message: `笔记服务出错：${message}` },
  })
}

async function readJson(request) {
  let text
  try {
    text = await request.text()
  } catch {
    throw new NotesError('invalid-input', '无法读取请求内容', 400)
  }
  if (!text) return {}
  if (text.length > 5_000_000) throw new NotesError('invalid-input', '请求内容过大', 413)
  try {
    return JSON.parse(text)
  } catch {
    throw new NotesError('invalid-input', '请求内容不是有效的 JSON', 400)
  }
}

function query(request) {
  return new URL(request.url).searchParams
}

/**
 * Host half of the notes workbench. It owns the on-disk Markdown store and
 * exposes a small authenticated API through the Host connection's fetch
 * routes for the Client half. It never calls a model.
 */
export function apply(ctx) {
  const store = new NotesStore({
    log: (message) => {
      try {
        ctx.logger.warn(`[dsh-notes] ${message}`)
      } catch {
        // Logging is best-effort and must never break a note operation.
      }
    },
  })

  const routes = []
  const add = (path, methods, handler) => {
    routes.push([path, methods, async (request) => {
      try {
        return await handler(request)
      } catch (error) {
        if (!(error instanceof NotesError)) {
          try {
            ctx.logger.error(`[dsh-notes] ${request.method} ${path}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
          } catch {
            // Keep the original failure.
          }
        }
        return failure(error)
      }
    }])
  }

  add('/overview', ['GET'], async (request) => {
    const params = query(request)
    const vaultPath = store.vaultPath
    if (!vaultPath) {
      return success({
        configured: false,
        vaultPath: '',
        notes: [],
        foreign: [],
        foreignTotal: 0,
        tags: [],
        total: 0,
        matching: 0,
        warnings: [],
        appearance: store.getAppearance(),
      })
    }
    try {
      const data = await store.list({
        q: params.get('q') ?? '',
        tag: params.get('tag') ?? '',
        sort: params.get('sort') ?? '',
      })
      return success({ configured: true, vaultPath, appearance: store.getAppearance(), ...data })
    } catch (error) {
      if (error instanceof NotesError && (error.code === 'vault-missing' || error.code === 'vault-read-failed')) {
        return success({
          configured: true,
          vaultPath,
          notes: [],
          foreign: [],
          foreignTotal: 0,
          tags: [],
          total: 0,
          matching: 0,
          warnings: [],
          appearance: store.getAppearance(),
          vaultError: error.message,
        })
      }
      throw error
    }
  })

  add('/settings', ['POST'], async (request) => {
    const body = await readJson(request)
    const vaultPath = await store.setVaultPath(body.vaultPath)
    return success({ vaultPath })
  })

  add('/appearance', ['POST'], async (request) => {
    const body = await readJson(request)
    const appearance = await store.setAppearance(body)
    return success({ appearance })
  })

  add('/draft-id', ['POST'], async () => success({
    id: newDraftId(),
    createdAt: new Date().toISOString(),
  }))

  add('/note', ['GET'], async (request) => {
    const id = query(request).get('id') ?? ''
    const note = await store.getNote(id)
    return success({ note })
  })

  add('/save', ['POST'], async (request) => {
    const body = await readJson(request)
    const note = await store.saveNote(body)
    return success({ note })
  })

  add('/delete', ['POST'], async (request) => {
    const body = await readJson(request)
    const result = await store.deleteNote(body.id)
    return success(result)
  })

  add('/trash', ['GET'], async () => success({ items: await store.listTrash() }))

  add('/trash-restore', ['POST'], async (request) => {
    const body = await readJson(request)
    return success(await store.restoreTrash(body.trashId))
  })

  add('/trash-purge', ['POST'], async (request) => {
    const body = await readJson(request)
    return success(await store.purgeTrash(body.trashId))
  })

  add('/foreign-note', ['GET'], async (request) => {
    const file = query(request).get('file') ?? ''
    return success({ file: await store.getForeignNote(file) })
  })

  add('/import-markdown', ['POST'], async (request) => {
    const body = await readJson(request)
    return success(await store.importForeignMarkdown(body.file, {
      mode: body.mode,
      expectedHash: body.expectedHash,
    }))
  })

  add('/annotations-map', ['GET'], async (request) => {
    const noteId = query(request).get('noteId') ?? ''
    return success({ annotations: await store.getAnnotationsMap(noteId) })
  })

  add('/annotations-save', ['POST'], async (request) => {
    const body = await readJson(request)
    const annotations = await store.saveAnnotations(body.noteId, body.file, body.annotations)
    return success({ annotations })
  })

  add('/upload-image', ['POST'], async (request) => {
    const params = query(request)
    const noteId = params.get('noteId') ?? ''
    const fileName = params.get('name') ?? 'image'
    const bytes = new Uint8Array(await request.arrayBuffer())
    const asset = await store.saveAsset(noteId, bytes, { name: fileName, signal: request.signal })
    return success({ asset })
  })

  add('/import-image', ['POST'], async (request) => {
    const body = await readJson(request)
    const asset = await store.importImage(body.noteId, body.url, body.alt, request.signal)
    return success({ asset })
  })

  add('/discard-draft', ['POST'], async (request) => {
    const body = await readJson(request)
    const result = await store.discardDraft(body.id)
    return success(result)
  })

  add('/asset', ['GET'], async (request) => {
    const params = query(request)
    const asset = await store.getAsset(params.get('noteId') ?? '', params.get('file') ?? '')
    return new Response(asset.data, {
      status: 200,
      headers: {
        'content-type': asset.mime,
        'content-length': String(asset.size),
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    })
  })

  add('/health', ['GET'], async () => success({ version: '0.3.0' }))

  ctx.inject(['connection'], (scope) => {
    const connection = scope.connection
    for (const [suffix, methods, handler] of routes) {
      const path = `${API_PREFIX}${suffix}`
      try {
        scope.effect(() => connection.fetch.register({
          path,
          methods,
          requestBody: 'buffered',
          fetch: handler,
        }), `dsh-notes route ${path}`)
      } catch (error) {
        ctx.logger.error(`[dsh-notes] 无法注册路由 ${path}：${error instanceof Error ? error.message : String(error)}`)
      }
    }
  })
}
