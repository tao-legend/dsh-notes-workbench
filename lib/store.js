import { promises as fsp } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createHash, randomBytes } from 'node:crypto'

export const NOTE_ID_RE = /^n_[A-Za-z0-9_-]{8,72}$/

const MAX_TITLE_LENGTH = 200
const MAX_TAG_LENGTH = 80
const MAX_NOTE_BYTES = 4 * 1024 * 1024
const MAX_BODY_CHARS = 1_000_000
const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const FETCH_TIMEOUT_MS = 15_000

const MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
}

export class NotesError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'NotesError'
    this.code = code
    this.status = status
  }
}

function invalid(message) {
  return new NotesError('invalid-input', message, 400)
}

function notFound(message = '没有找到这篇笔记；它可能已被移动或删除。') {
  return new NotesError('not-found', message, 404)
}

function nowIso() {
  return new Date().toISOString()
}

// The conflict token is the hash of the bytes on disk. It is stricter than the
// mtime-based revision: two external writes within the same millisecond, or a
// tool that preserves the timestamp while rewriting the file, still conflict.
export function contentHashOf(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

export function resolveDataDir() {
  const override = process.env.DSH_NOTES_DATA_DIR
  if (typeof override === 'string' && override.trim()) return path.resolve(override.trim())
  const home = process.env.DSH_HOME && process.env.DSH_HOME.trim()
    ? process.env.DSH_HOME.trim()
    : path.join(os.homedir(), '.dsh')
  return path.join(home, 'dsh-notes')
}

export function newDraftId() {
  return `n_${Date.now().toString(36)}_${randomBytes(6).toString('hex')}`
}

export function validateNoteId(value) {
  if (typeof value !== 'string' || !NOTE_ID_RE.test(value)) {
    throw invalid('笔记 ID 无效')
  }
  return value
}

function yamlString(value) {
  return JSON.stringify(String(value))
}

export function normalizeTitle(value) {
  if (typeof value !== 'string') throw invalid('标题必须是文本')
  const title = value.replace(/\s+/g, ' ').trim()
  if (!title) throw invalid('请填写标题')
  if (Array.from(title).length > MAX_TITLE_LENGTH) {
    throw invalid(`标题太长（最多 ${MAX_TITLE_LENGTH} 个字符）`)
  }
  return title
}

export function normalizeBody(value) {
  if (typeof value !== 'string') throw invalid('正文必须是文本')
  let body = value.replace(/\r\n?/g, '\n').replace(/^\n+/, '').replace(/\n+$/, '')
  if (!body.trim()) body = ''
  if (body.length > MAX_BODY_CHARS) throw invalid('正文超过 100 万字符，请拆分为多篇笔记')
  return body
}

export function normalizeTag(value) {
  if (typeof value !== 'string') return ''
  const tag = value.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim().replace(/^#+/, '').trim()
  if (!tag) return ''
  if (Array.from(tag).length > MAX_TAG_LENGTH) {
    throw invalid(`标签太长（最多 ${MAX_TAG_LENGTH} 个字符）`)
  }
  return tag
}

export function normalizeTags(value) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw invalid('标签必须是列表')
  const seen = new Set()
  const tags = []
  for (const raw of value) {
    const tag = normalizeTag(raw)
    if (!tag) continue
    const key = tag.toLocaleLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    tags.push(tag)
    if (tags.length > 200) throw invalid('标签过多（最多 200 个）')
  }
  return tags
}

export function serializeNote(note) {
  const lines = [
    '---',
    `id: ${yamlString(note.id)}`,
    `title: ${yamlString(note.title)}`,
    `created: ${yamlString(note.created)}`,
    `updated: ${yamlString(note.updated)}`,
  ]
  if (note.tags.length === 0) {
    lines.push('tags: []')
  } else {
    lines.push('tags:')
    for (const tag of note.tags) lines.push(`  - ${yamlString(tag)}`)
  }
  lines.push('---')
  const head = lines.join('\n')
  const body = note.body.replace(/\n+$/, '')
  return body ? `${head}\n\n${body}\n` : `${head}\n`
}

function parseScalar(value) {
  const text = String(value).trim()
  if (!text) return ''
  if (text.startsWith('"')) {
    try {
      const parsed = JSON.parse(text)
      return typeof parsed === 'string' ? parsed : String(parsed)
    } catch {
      return text.replace(/^"(.*)"$/s, '$1')
    }
  }
  if (text.startsWith("'") && text.endsWith("'") && text.length >= 2) {
    return text.slice(1, -1).replace(/''/g, "'")
  }
  return text
}

function parseFlowList(text) {
  const inner = text.trim().slice(1, -1).trim()
  if (!inner) return []
  const parts = []
  let current = ''
  let quote = ''
  let escaped = false
  for (let i = 0; i < inner.length; i += 1) {
    const char = inner[i]
    if (quote === '"') {
      current += char
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') quote = ''
      continue
    }
    if (quote === "'") {
      current += char
      if (char === "'") {
        if (inner[i + 1] === "'") {
          current += "'"
          i += 1
        } else {
          quote = ''
        }
      }
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      current += char
    } else if (char === ',') {
      parts.push(current)
      current = ''
    } else {
      current += char
    }
  }
  parts.push(current)
  return parts.map((part) => normalizeTag(parseScalar(part))).filter(Boolean)
}

/**
 * Parse the small, human-editable YAML subset this plugin writes. Unknown
 * scalar fields are tolerated; files without our plugin note id are ignored.
 */
export function parseNote(raw) {
  if (typeof raw !== 'string') return null
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const lines = text.split('\n')
  if (lines[0]?.trim() !== '---') return null
  let end = -1
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === '---') {
      end = i
      break
    }
  }
  if (end < 0) return null

  const data = { tags: [] }
  let currentKey = ''
  for (const line of lines.slice(1, end)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    if (/^\s*-\s+/.test(line) && currentKey) {
      if (currentKey === 'tags') {
        const tag = normalizeTag(parseScalar(line.replace(/^\s*-\s+/, '')))
        if (tag) data.tags.push(tag)
      }
      continue
    }

    const match = /^([A-Za-z0-9_-]+):(?:\s*(.*))?$/.exec(line)
    if (!match) {
      currentKey = ''
      continue
    }
    const key = match[1]
    const rest = (match[2] ?? '').trim()
    currentKey = ''
    if (key === 'tags') {
      if (!rest) {
        data.tags = []
        currentKey = 'tags'
      } else if (rest.startsWith('[') && rest.endsWith(']')) {
        data.tags = parseFlowList(rest)
      } else {
        const tag = normalizeTag(parseScalar(rest))
        data.tags = tag ? [tag] : []
      }
    } else if (!rest) {
      currentKey = key
      if (key === 'title') data.title = ''
    } else {
      data[key] = parseScalar(rest)
    }
  }

  if (typeof data.id !== 'string' || !NOTE_ID_RE.test(data.id)) return null
  const body = lines.slice(end + 1).join('\n').replace(/^\n+/, '').replace(/\n+$/, '')
  const tags = []
  const seen = new Set()
  for (const rawTag of Array.isArray(data.tags) ? data.tags : []) {
    let tag = ''
    try {
      tag = normalizeTag(String(rawTag))
    } catch {
      tag = ''
    }
    if (!tag) continue
    const key = tag.toLocaleLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    tags.push(tag)
  }
  return {
    id: data.id,
    title: typeof data.title === 'string' ? data.title.trim() : '',
    created: typeof data.created === 'string' ? data.created : '',
    updated: typeof data.updated === 'string' ? data.updated : '',
    tags,
    body,
  }
}

export function makeExcerpt(body, max = 180) {
  let text = String(body ?? '')
    .replace(/```[\s\S]*?```/g, ' [代码] ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' [图片] ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`>~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (Array.from(text).length > max) text = `${Array.from(text).slice(0, max).join('')}…`
  return text
}

function safeTitleForFile(title) {
  let safe = Array.from(String(title).normalize('NFC'))
    .map((char) => /[<>:"/\\|?*\u0000-\u001f]/.test(char) ? ' ' : char)
    .join('')
  safe = safe.replace(/\s+/g, ' ').replace(/[. ]+$/g, '').trim()
  const chars = Array.from(safe)
  if (chars.length > 60) safe = chars.slice(0, 60).join('').trim()
  if (!safe) safe = 'note'
  return safe
}

export function filenameFor(title, created) {
  const date = new Date(created)
  const valid = !Number.isNaN(date.getTime())
  const datePrefix = valid
    ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    : 'undated'
  return `${datePrefix}-${safeTitleForFile(title)}.md`
}

function dateValue(value) {
  const time = Date.parse(String(value ?? ''))
  return Number.isNaN(time) ? 0 : time
}

function detectImage(buffer) {
  if (buffer.length >= 8
    && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
    && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a) {
    return { ext: 'png', mime: 'image/png' }
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' }
  }
  if (buffer.length >= 6 && (buffer.subarray(0, 6).toString('ascii') === 'GIF87a' || buffer.subarray(0, 6).toString('ascii') === 'GIF89a')) {
    return { ext: 'gif', mime: 'image/gif' }
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp', mime: 'image/webp' }
  }
  if (buffer.length >= 2 && buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return { ext: 'bmp', mime: 'image/bmp' }
  }
  return null
}

export function sanitizeAlt(value, fallback = '图片') {
  const text = String(value ?? '').replace(/[\r\n]+/g, ' ').replace(/[\[\]]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!text) return fallback
  return Array.from(text).slice(0, 80).join('')
}

export function assetUrl(noteId, filename) {
  return `./api/dsh-notes/asset?noteId=${encodeURIComponent(noteId)}&file=${encodeURIComponent(filename)}`
}

export class NotesStore {
  constructor(options = {}) {
    this.dataDir = options.dataDir ? path.resolve(options.dataDir) : resolveDataDir()
    this.settingsFile = path.join(this.dataDir, 'settings.json')
    this.log = typeof options.log === 'function' ? options.log : () => {}
    this.settings = this._loadSettings()
  }

  _loadSettings() {
    try {
      const parsed = JSON.parse(fsReadFileSync(this.settingsFile))
      if (parsed && typeof parsed.vaultPath === 'string') {
        return { version: 1, vaultPath: parsed.vaultPath }
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') this.log(`无法读取设置：${error instanceof Error ? error.message : String(error)}`)
    }
    return { version: 1, vaultPath: '' }
  }

  get vaultPath() {
    return typeof this.settings.vaultPath === 'string' ? this.settings.vaultPath : ''
  }

  _requireVault() {
    if (!this.vaultPath) {
      throw new NotesError('unconfigured', '请先在笔记工作台里设置笔记库文件夹', 400)
    }
    return this.vaultPath
  }

  async _writeSettings() {
    await fsp.mkdir(this.dataDir, { recursive: true })
    const tmp = `${this.settingsFile}.${process.pid}.${Date.now()}.tmp`
    await fsp.writeFile(tmp, `${JSON.stringify(this.settings, null, 2)}\n`, 'utf8')
    try {
      await fsp.rename(tmp, this.settingsFile)
    } catch (error) {
      await fsp.rm(tmp, { force: true }).catch(() => {})
      throw error
    }
  }

  async setVaultPath(input) {
    if (typeof input !== 'string') throw invalid('笔记库路径必须是文本')
    let value = input.trim()
    if (!value) throw invalid('请填写笔记库的绝对路径')
    if (value === '~') value = os.homedir()
    else if (value.startsWith('~/') || value.startsWith('~\\')) value = path.join(os.homedir(), value.slice(2))
    if (value.includes('\0')) throw invalid('路径包含无效字符')
    if (!path.isAbsolute(value)) {
      throw invalid('请填写绝对路径，例如 D:\\notes 或 /home/me/notes')
    }
    const resolved = path.resolve(value)
    try {
      await fsp.mkdir(resolved, { recursive: true })
      const stat = await fsp.stat(resolved)
      if (!stat.isDirectory()) throw invalid('这个路径不是文件夹')
      const probe = path.join(resolved, `.dsh-notes-write-test-${randomBytes(4).toString('hex')}`)
      await fsp.writeFile(probe, 'ok', { flag: 'wx' })
      await fsp.rm(probe, { force: true })
    } catch (error) {
      if (error instanceof NotesError) throw error
      throw new NotesError('vault-unwritable', `无法在这里创建或写入笔记库：${error.message}`, 400)
    }
    const next = { version: 1, vaultPath: resolved }
    const previous = this.settings
    this.settings = next
    try {
      await this._writeSettings()
    } catch (error) {
      this.settings = previous
      throw new NotesError('settings-write-failed', `无法保存设置：${error.message}`, 500)
    }
    return resolved
  }

  async _scan() {
    const vault = this._requireVault()
    let entries
    try {
      entries = await fsp.readdir(vault, { withFileTypes: true })
    } catch (error) {
      if (error?.code === 'ENOENT') {
        throw new NotesError('vault-missing', `笔记库文件夹不存在：${vault}`, 409)
      }
      if (error?.code === 'ENOTDIR') {
        throw new NotesError('vault-missing', `笔记库路径不是文件夹：${vault}`, 409)
      }
      throw new NotesError('vault-read-failed', `无法读取笔记库：${error.message}`, 500)
    }

    const notes = []
    const warnings = []
    for (const entry of entries) {
      if (!entry.isFile() || !/\.md$/i.test(entry.name)) continue
      const full = path.join(vault, entry.name)
      try {
        const stat = await fsp.stat(full)
        if (stat.size > MAX_NOTE_BYTES) {
          warnings.push(`${entry.name} 超过 4 MB，已跳过`)
          continue
        }
        const raw = await fsp.readFile(full, 'utf8')
        const parsed = parseNote(raw)
        if (!parsed) {
          if (/\bid:\s*["']?n_[A-Za-z0-9_-]+/.test(raw)) warnings.push(`${entry.name} 的元数据无法解析，已跳过`)
          continue
        }
        const fallback = stat.mtime.toISOString()
        parsed.filename = entry.name
        parsed.revision = Math.round(stat.mtimeMs)
        parsed.contentHash = contentHashOf(raw)
        if (!parsed.created) parsed.created = fallback
        if (!parsed.updated) parsed.updated = fallback
        if (!parsed.title) parsed.title = entry.name.replace(/\.md$/i, '')
        notes.push(parsed)
      } catch (error) {
        warnings.push(`${entry.name}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    const byId = new Map()
    for (const note of notes) {
      const previous = byId.get(note.id)
      if (!previous) {
        byId.set(note.id, note)
      } else if (note.revision > previous.revision) {
        warnings.push(`发现重复的笔记 ID（${note.id}），已采用较新的 ${note.filename}`)
        byId.set(note.id, note)
      } else {
        warnings.push(`发现重复的笔记 ID（${note.id}），已忽略 ${note.filename}`)
      }
    }
    return { notes: Array.from(byId.values()), warnings }
  }

  async list(options = {}) {
    const { notes, warnings } = await this._scan()
    const q = typeof options.q === 'string' ? options.q.trim() : ''
    const tag = typeof options.tag === 'string' ? options.tag.trim() : ''
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean)
    const tagLower = tag.toLocaleLowerCase()

    const matched = notes.filter((note) => {
      if (tagLower && !note.tags.some((item) => item.toLocaleLowerCase() === tagLower)) return false
      if (terms.length === 0) return true
      const haystack = `${note.title}\n${note.body}\n${note.tags.join(' ')}`.toLowerCase()
      return terms.every((term) => haystack.includes(term))
    })
    matched.sort((a, b) => {
      const timeDelta = dateValue(b.updated) - dateValue(a.updated)
      if (timeDelta !== 0) return timeDelta
      return (b.revision ?? 0) - (a.revision ?? 0) || a.title.localeCompare(b.title)
    })

    const tagCounts = new Map()
    for (const note of notes) {
      for (const item of note.tags) {
        const key = item.toLocaleLowerCase()
        const previous = tagCounts.get(key)
        if (previous) previous.count += 1
        else tagCounts.set(key, { name: item, count: 1 })
      }
    }
    const tags = Array.from(tagCounts.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))

    return {
      notes: matched.map((note) => ({
        id: note.id,
        title: note.title,
        tags: note.tags,
        created: note.created,
        updated: note.updated,
        revision: note.revision,
        filename: note.filename,
        excerpt: makeExcerpt(note.body),
        imageCount: countMarkdownImages(note.body),
      })),
      tags,
      total: notes.length,
      matching: matched.length,
      warnings: warnings.slice(0, 30),
    }
  }

  async getNote(id) {
    validateNoteId(id)
    const { notes } = await this._scan()
    const note = notes.find((item) => item.id === id)
    if (!note) throw notFound()
    return publicNote(note)
  }

  async _availableFilename(desiredBase, vault, ignoreFilename = '') {
    const ext = path.extname(desiredBase) || '.md'
    const stem = desiredBase.slice(0, -ext.length)
    for (let index = 1; index < 10_000; index += 1) {
      const candidate = index === 1 ? desiredBase : `${stem} (${index})${ext}`
      if (candidate === ignoreFilename) return candidate
      try {
        await fsp.access(path.join(vault, candidate))
      } catch (error) {
        if (error?.code === 'ENOENT') return candidate
        throw error
      }
    }
    throw new NotesError('name-conflict', '找不到可用的文件名', 409)
  }

  async saveNote(input) {
    if (!input || typeof input !== 'object') throw invalid('请求内容无效')
    if (input.mode !== 'create' && input.mode !== 'update') throw invalid('保存模式无效')
    const vault = this._requireVault()
    const id = input.id === undefined ? newDraftId() : validateNoteId(input.id)
    const title = normalizeTitle(input.title)
    const body = normalizeBody(input.body)
    const tags = normalizeTags(input.tags)
    const now = nowIso()

    if (input.mode === 'create') {
      const existing = await this._scan()
      if (existing.notes.some((note) => note.id === id)) {
        throw new NotesError('conflict', '这篇笔记已经存在，请刷新后重试。', 409)
      }
      try {
        await fsp.mkdir(vault, { recursive: true })
      } catch (error) {
        throw new NotesError('vault-unwritable', `无法访问笔记库：${error.message}`, 400)
      }
      const note = { id, title, created: now, updated: now, tags, body }
      const content = serializeNote(note)
      if (Buffer.byteLength(content, 'utf8') > MAX_NOTE_BYTES) {
        throw invalid('笔记文件超过 4 MB，请拆分为多篇笔记')
      }
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const desired = filenameFor(title, note.created)
        const filename = await this._availableFilename(desired, vault)
        const full = path.join(vault, filename)
        try {
          await fsp.writeFile(full, content, { encoding: 'utf8', flag: 'wx' })
          const stat = await fsp.stat(full)
          return { ...note, filename, revision: Math.round(stat.mtimeMs), contentHash: contentHashOf(content) }
        } catch (error) {
          if (error?.code === 'EEXIST' && attempt < 4) continue
          throw new NotesError('write-failed', `保存失败：${error.message}`, 500)
        }
      }
      throw new NotesError('write-failed', '保存失败：无法创建笔记文件', 500)
    }

    const { notes } = await this._scan()
    const existing = notes.find((note) => note.id === id)
    if (!existing) throw notFound('这篇笔记已不存在，可能已被移动或删除。')
    if (typeof input.expectedHash === 'string' && input.expectedHash) {
      if (input.expectedHash !== existing.contentHash) {
        throw new NotesError('conflict', '这篇笔记已在外部被修改。请重新载入后再保存，以免覆盖别人的修改。', 409)
      }
    } else if (input.expectedRevision !== undefined && input.expectedRevision !== null) {
      const expected = Math.round(Number(input.expectedRevision))
      if (!Number.isFinite(expected) || expected !== existing.revision) {
        throw new NotesError('conflict', '这篇笔记已在外部被修改。请重新载入后再保存，以免覆盖别人的修改。', 409)
      }
    }

    const note = { id, title, created: existing.created, updated: now, tags, body }
    const serialized = serializeNote(note)
    if (Buffer.byteLength(serialized, 'utf8') > MAX_NOTE_BYTES) {
      throw invalid('笔记文件超过 4 MB，请拆分为多篇笔记')
    }
    const oldPath = path.join(vault, existing.filename)
    const tmp = path.join(vault, `.dsh-notes-${id}-${randomBytes(4).toString('hex')}.tmp`)
    try {
      await fsp.writeFile(tmp, serialized, 'utf8')
      await fsp.rename(tmp, oldPath)
    } catch (error) {
      await fsp.rm(tmp, { force: true }).catch(() => {})
      throw new NotesError('write-failed', `保存失败：${error.message}`, 500)
    }

    let filename = existing.filename
    let warning = ''
    // Autosave sends renameFile:false while the title is still being typed.
    // The rename is applied on blur / an explicit save instead, so pausing in
    // the middle of a title does not churn the file name on disk.
    if (input.renameFile !== false) {
      const desired = filenameFor(title, existing.created)
      if (desired !== existing.filename) {
        try {
          const candidate = await this._availableFilename(desired, vault, existing.filename)
          if (candidate !== existing.filename) {
            await fsp.rename(oldPath, path.join(vault, candidate))
            filename = candidate
          }
        } catch (error) {
          warning = `内容已保存，但无法重命名文件：${error.message}`
          this.log(warning)
        }
      }
    }

    const stat = await fsp.stat(path.join(vault, filename))
    const result = { ...note, filename, revision: Math.round(stat.mtimeMs), contentHash: contentHashOf(serialized) }
    if (warning) result.warning = warning
    return result
  }

  async deleteNote(id) {
    validateNoteId(id)
    const vault = this._requireVault()
    const { notes } = await this._scan()
    const existing = notes.find((note) => note.id === id)
    if (!existing) throw notFound()
    try {
      await fsp.unlink(path.join(vault, existing.filename))
    } catch (error) {
      throw new NotesError('delete-failed', `删除失败：${error.message}`, 500)
    }
    let warnings = []
    try {
      await fsp.rm(path.join(vault, 'assets', id), { recursive: true, force: true })
    } catch (error) {
      warnings = [`笔记已删除，但图片附件未能全部清理：${error.message}`]
    }
    return { id, warnings }
  }

  async discardDraft(id) {
    validateNoteId(id)
    const vault = this._requireVault()
    const { notes } = await this._scan()
    if (notes.some((note) => note.id === id)) return { removed: false }
    await fsp.rm(path.join(vault, 'assets', id), { recursive: true, force: true })
    return { removed: true }
  }

  async saveAsset(noteId, bytes, options = {}) {
    validateNoteId(noteId)
    const vault = this._requireVault()
    const signal = options.signal
    if (signal && signal.aborted) {
      throw new NotesError('aborted', '图片保存已取消', 499)
    }
    const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
    if (buffer.length === 0) throw invalid('图片是空的')
    if (buffer.length > MAX_IMAGE_BYTES) {
      throw new NotesError('image-too-large', '图片超过 20 MB 上限，请压缩后再插入', 413)
    }
    const info = detectImage(buffer)
    if (!info) {
      throw new NotesError('unsupported-image', '只支持 PNG、JPEG、GIF、WebP、BMP 图片', 415)
    }
    const dir = path.join(vault, 'assets', noteId)
    await fsp.mkdir(dir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
    const filename = `image-${stamp}-${randomBytes(3).toString('hex')}.${info.ext}`
    const destination = path.join(dir, filename)
    await fsp.writeFile(destination, buffer, { flag: 'wx' })
    if (signal && signal.aborted) {
      await fsp.rm(destination, { force: true }).catch(() => {})
      throw new NotesError('aborted', '图片保存已取消', 499)
    }
    const alt = sanitizeAlt(options.alt ?? options.name?.replace(/\.[^.]+$/, '') ?? '', '图片')
    return {
      path: `assets/${noteId}/${filename}`,
      filename,
      markdown: `![${alt}](assets/${noteId}/${filename})`,
      mime: info.mime,
      size: buffer.length,
    }
  }

  async importImage(noteId, url, alt, signal) {
    validateNoteId(noteId)
    if (typeof url !== 'string' || !url.trim()) throw invalid('请填写图片 URL')
    let parsed
    try {
      parsed = new URL(url.trim())
    } catch {
      throw invalid('图片 URL 格式不正确')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw invalid('图片 URL 只支持 http 或 https')
    }
    if (signal && signal.aborted) {
      throw new NotesError('aborted', '图片下载已取消', 499)
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
    const onAbort = () => controller.abort()
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    try {
      const response = await fetch(parsed, {
        signal: controller.signal,
        redirect: 'follow',
        headers: { 'user-agent': 'dsh-notes-workbench/0.1' },
      })
      if (!response.ok) {
        throw new NotesError('image-fetch-failed', `图片下载失败（HTTP ${response.status}）`, 502)
      }
      const length = Number(response.headers.get('content-length') ?? 0)
      if (length > MAX_IMAGE_BYTES) {
        throw new NotesError('image-too-large', '图片超过 20 MB 上限，请压缩后再插入', 413)
      }
      const buffer = Buffer.from(await response.arrayBuffer())
      if (signal && signal.aborted) {
        throw new NotesError('aborted', '图片下载已取消', 499)
      }
      let name = 'remote-image'
      try {
        name = decodeURIComponent(path.basename(parsed.pathname)) || 'remote-image'
      } catch {
        // Keep the default when the URL contains malformed percent escapes.
      }
      return await this.saveAsset(noteId, buffer, { name, alt: alt || name.replace(/\.[^.]+$/, ''), signal })
    } catch (error) {
      if (signal && signal.aborted) {
        throw new NotesError('aborted', '图片下载已取消', 499)
      }
      if (error instanceof NotesError) throw error
      const detail = error?.name === 'AbortError' ? '下载超时' : error?.message ?? String(error)
      throw new NotesError('image-fetch-failed', `图片下载失败：${detail}`, 502)
    } finally {
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
    }
  }

  async getAsset(noteId, filename) {
    validateNoteId(noteId)
    if (typeof filename !== 'string' || !filename || filename.length > 200) {
      throw invalid('图片文件名无效')
    }
    if (filename !== path.basename(filename) || /[\\/\0]/.test(filename) || filename.startsWith('.')) {
      throw invalid('图片文件名无效')
    }
    const ext = path.extname(filename).slice(1).toLowerCase()
    const mime = MIME_BY_EXT[ext]
    if (!mime) throw notFound('图片不存在。')
    const dir = path.resolve(this._requireVault(), 'assets', noteId)
    const full = path.resolve(dir, filename)
    if (path.dirname(full) !== dir) throw invalid('图片路径无效')
    try {
      const data = await fsp.readFile(full)
      return { data, mime, filename, size: data.length }
    } catch (error) {
      if (error?.code === 'ENOENT') throw notFound('图片不存在。')
      throw new NotesError('asset-read-failed', `无法读取图片：${error.message}`, 500)
    }
  }
}

function publicNote(note) {
  return {
    id: note.id,
    title: note.title,
    tags: note.tags,
    created: note.created,
    updated: note.updated,
    body: note.body,
    filename: note.filename,
    revision: note.revision,
    contentHash: note.contentHash,
  }
}

function countMarkdownImages(body) {
  const matches = String(body ?? '').match(/!\[[^\]]*\]\([^)]*\)/g)
  return matches ? matches.length : 0
}

// Kept separate so the rest of the module can stay promise-based.
import { readFileSync as fsReadFileSync } from 'node:fs'
