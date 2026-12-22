import { promises as fsp } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createHash, randomBytes } from 'node:crypto'
import { normalizeAnnotations } from './annotations.js'
import { normalizeAppearance } from './appearance.js'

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

// Optional provenance recorded when a note is created from a conversation
// selection. These fields are plain scalar front matter so the file stays
// readable and editable outside the plugin.
export function normalizeSourceSessionId(value) {
  if (typeof value !== 'string') return ''
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)
}

export function normalizeSourceSessionTitle(value) {
  if (typeof value !== 'string') return ''
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)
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
  if (note.pinned === true) lines.push('pinned: true')
  if (note.sourceSessionId) lines.push(`sourceSessionId: ${yamlString(note.sourceSessionId)}`)
  if (note.sourceSessionTitle) lines.push(`sourceSessionTitle: ${yamlString(note.sourceSessionTitle)}`)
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
  const note = {
    id: data.id,
    title: typeof data.title === 'string' ? data.title.trim() : '',
    created: typeof data.created === 'string' ? data.created : '',
    updated: typeof data.updated === 'string' ? data.updated : '',
    tags,
    body,
    pinned: data.pinned === 'true',
  }
  const sourceSessionId = normalizeSourceSessionId(data.sourceSessionId)
  const sourceSessionTitle = normalizeSourceSessionTitle(data.sourceSessionTitle)
  if (sourceSessionId) note.sourceSessionId = sourceSessionId
  if (sourceSessionTitle) note.sourceSessionTitle = sourceSessionTitle
  return note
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

// Foreign Markdown may carry its own YAML front matter. The plugin never
// interprets or rewrites it; these helpers only derive a friendly title and
// excerpt for the preview list.
function stripLeadingFrontMatter(raw) {
  const text = String(raw ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!text.startsWith('---\n')) return text
  const end = text.indexOf('\n---', 4)
  if (end < 0) return text
  return text.slice(end + 4).replace(/^\n+/, '')
}

export function foreignTitleFor(raw, filename) {
  const full = String(raw ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (full.startsWith('---\n')) {
    const close = full.indexOf('\n---', 4)
    if (close > 0) {
      const titleMatch = /^title:\s*(.+)$/m.exec(full.slice(4, close))
      if (titleMatch) {
        const title = parseScalar(titleMatch[1]).replace(/\s+/g, ' ').trim()
        if (title) return Array.from(title).slice(0, 120).join('')
      }
    }
  }
  const text = stripLeadingFrontMatter(raw)
  const match = /^#\s+(.+?)\s*#*\s*$/m.exec(text)
  if (match) {
    const title = match[1].replace(/[*_`[\]]/g, '').replace(/\s+/g, ' ').trim()
    if (title) return Array.from(title).slice(0, 120).join('')
  }
  return path.basename(String(filename ?? ''), path.extname(String(filename ?? ''))).trim() || 'Untitled'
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
    this._scanCache = new Map()
  }

  _loadSettings() {
    let parsed = null
    try {
      parsed = JSON.parse(fsReadFileSync(this.settingsFile))
    } catch (error) {
      if (error?.code !== 'ENOENT') this.log(`无法读取设置：${error instanceof Error ? error.message : String(error)}`)
    }
    return {
      version: 1,
      vaultPath: parsed && typeof parsed.vaultPath === 'string' ? parsed.vaultPath : '',
      ui: normalizeAppearance(parsed && typeof parsed === 'object' ? parsed.ui : undefined),
    }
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
    const next = { ...this.settings, version: 1, vaultPath: resolved, ui: normalizeAppearance(this.settings.ui) }
    const previous = this.settings
    this.settings = next
    try {
      await this._writeSettings()
    } catch (error) {
      this.settings = previous
      throw new NotesError('settings-write-failed', `无法保存设置：${error.message}`, 500)
    }
    this._invalidateScanCache()
    return resolved
  }

  getAppearance() {
    return normalizeAppearance(this.settings.ui)
  }

  async setAppearance(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid('外观设置无效')
    const next = {
      ...this.settings,
      version: 1,
      ui: normalizeAppearance({ ...normalizeAppearance(this.settings.ui), ...input }),
    }
    const previous = this.settings
    this.settings = next
    try {
      await this._writeSettings()
    } catch (error) {
      this.settings = previous
      throw new NotesError('settings-write-failed', `无法保存设置：${error.message}`, 500)
    }
    return next.ui
  }

  _invalidateScanCache() {
    this._scanCache.clear()
  }

  // Parsing is cached per file fingerprint (mtime + size + ctime). `fresh`
  // skips cached records and is used by reads/writes that need the latest
  // bytes (opening a note, conflict checks, deletes); list/search uses cache.
  async _scan(options = {}) {
    const vault = this._requireVault()
    const fresh = options.fresh === true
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
    const foreign = []
    const warnings = []
    const seen = new Set()
    for (const entry of entries) {
      if (!entry.isFile() || !/\.md$/i.test(entry.name)) continue
      seen.add(entry.name)
      const full = path.join(vault, entry.name)
      try {
        const stat = await fsp.stat(full)
        if (stat.size > MAX_NOTE_BYTES) {
          warnings.push(`${entry.name} 超过 4 MB，已跳过`)
          this._scanCache.delete(entry.name)
          continue
        }
        const fingerprint = `${stat.mtimeMs}:${stat.size}:${stat.ctimeMs}`
        let record = fresh ? null : this._scanCache.get(entry.name)
        if (!record || record.fingerprint !== fingerprint) {
          const raw = await fsp.readFile(full, 'utf8')
          const parsed = parseNote(raw)
          if (parsed) {
            const fallback = stat.mtime.toISOString()
            parsed.filename = entry.name
            parsed.revision = Math.round(stat.mtimeMs)
            parsed.contentHash = contentHashOf(raw)
            if (!parsed.created) parsed.created = fallback
            if (!parsed.updated) parsed.updated = fallback
            if (!parsed.title) parsed.title = entry.name.replace(/\.md$/i, '')
            record = { fingerprint, kind: 'note', value: parsed }
          } else if (/\bid:\s*["']?n_[A-Za-z0-9_-]+/.test(raw)) {
            warnings.push(`${entry.name} 的元数据无法解析，已跳过`)
            this._scanCache.delete(entry.name)
            continue
          } else {
            const updated = stat.mtime.toISOString()
            const created = Number.isFinite(stat.birthtimeMs) && stat.birthtimeMs > 0
              ? stat.birthtime.toISOString()
              : updated
            const value = {
              file: entry.name,
              filename: entry.name,
              title: foreignTitleFor(raw, entry.name),
              excerpt: makeExcerpt(stripLeadingFrontMatter(raw)),
              text: stripLeadingFrontMatter(raw).toLowerCase(),
              size: stat.size,
              created,
              updated,
              revision: Math.round(stat.mtimeMs),
              hash: contentHashOf(raw),
            }
            record = { fingerprint, kind: 'foreign', value }
          }
          this._scanCache.set(entry.name, record)
        }
        if (record.kind === 'note') notes.push(record.value)
        else foreign.push(record.value)
      } catch (error) {
        warnings.push(`${entry.name}: ${error instanceof Error ? error.message : String(error)}`)
        this._scanCache.delete(entry.name)
      }
    }
    for (const name of this._scanCache.keys()) {
      if (!seen.has(name)) this._scanCache.delete(name)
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
    return { notes: Array.from(byId.values()), foreign, warnings }
  }

  async list(options = {}) {
    const { notes, foreign, warnings } = await this._scan()
    const q = typeof options.q === 'string' ? options.q.trim() : ''
    const tag = typeof options.tag === 'string' ? options.tag.trim() : ''
    const sort = options.sort === 'created' || options.sort === 'title' ? options.sort : 'updated'
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean)
    const tagLower = tag.toLocaleLowerCase()

    const matched = notes.filter((note) => {
      if (tagLower && !note.tags.some((item) => item.toLocaleLowerCase() === tagLower)) return false
      if (terms.length === 0) return true
      const haystack = `${note.title}\n${note.body}\n${note.tags.join(' ')}`.toLowerCase()
      return terms.every((term) => haystack.includes(term))
    })
    matched.sort((a, b) => {
      const pinDelta = Number(!!b.pinned) - Number(!!a.pinned)
      if (pinDelta !== 0) return pinDelta
      if (sort === 'title') {
        const titleDelta = a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' })
        if (titleDelta !== 0) return titleDelta
      } else if (sort === 'created') {
        const createdDelta = dateValue(b.created) - dateValue(a.created)
        if (createdDelta !== 0) return createdDelta
      }
      const timeDelta = dateValue(b.updated) - dateValue(a.updated)
      if (timeDelta !== 0) return timeDelta
      return (b.revision ?? 0) - (a.revision ?? 0) || a.title.localeCompare(b.title)
    })
    const matchedForeign = foreign
      .filter((item) => {
        if (tagLower) return false
        if (terms.length === 0) return true
        const haystack = `${item.title}\n${item.text}\n${item.file}`.toLowerCase()
        return terms.every((term) => haystack.includes(term))
      })
      .sort((a, b) => dateValue(b.updated) - dateValue(a.updated) || a.title.localeCompare(b.title))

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
        pinned: !!note.pinned,
        excerpt: makeExcerpt(note.body),
        imageCount: countMarkdownImages(note.body),
      })),
      foreign: matchedForeign.map((item) => ({
        file: item.file,
        filename: item.filename,
        title: item.title,
        excerpt: item.excerpt,
        size: item.size,
        created: item.created,
        updated: item.updated,
        hash: item.hash,
      })),
      foreignTotal: foreign.length,
      tags,
      total: notes.length,
      matching: matched.length,
      warnings: warnings.slice(0, 30),
    }
  }

  async getNote(id) {
    validateNoteId(id)
    const { notes } = await this._scan({ fresh: true })
    const note = notes.find((item) => item.id === id)
    if (!note) throw notFound()
    return publicNote(note)
  }

  _foreignFilePath(vault, filename) {
    if (typeof filename !== 'string' || !filename || path.basename(filename) !== filename
      || filename.startsWith('.') || !/\.md$/i.test(filename)) {
      throw invalid('Markdown 文件名无效')
    }
    return path.join(vault, filename)
  }

  async getForeignNote(filename) {
    const vault = this._requireVault()
    const full = this._foreignFilePath(vault, filename)
    let raw
    try {
      raw = await fsp.readFile(full, 'utf8')
    } catch (error) {
      if (error?.code === 'ENOENT') throw notFound('这个 Markdown 文件已不存在。')
      throw new NotesError('foreign-read-failed', `无法读取 Markdown 文件：${error.message}`, 500)
    }
    if (parseNote(raw)) {
      throw new NotesError('conflict', '这个 Markdown 文件已经被笔记工作台管理。', 409)
    }
    let stat
    try {
      stat = await fsp.stat(full)
    } catch (error) {
      throw new NotesError('foreign-read-failed', `无法读取 Markdown 文件：${error.message}`, 500)
    }
    const updated = stat.mtime.toISOString()
    const created = Number.isFinite(stat.birthtimeMs) && stat.birthtimeMs > 0
      ? stat.birthtime.toISOString()
      : updated
    return {
      file: filename,
      filename,
      title: foreignTitleFor(raw, filename),
      body: raw,
      excerpt: makeExcerpt(stripLeadingFrontMatter(raw)),
      size: stat.size,
      created,
      updated,
      hash: contentHashOf(raw),
    }
  }

  /**
   * Bring an ordinary Markdown file into the plugin's managed set.
   * `copy` (the safe default) creates a new note and leaves the original file
   * untouched. `adopt` prepends the plugin's front matter to the original file
   * (after writing a backup) and leaves its body text untouched.
   */
  async importForeignMarkdown(filename, options = {}) {
    const vault = this._requireVault()
    const mode = options.mode === 'adopt' ? 'adopt' : options.mode === 'copy' ? 'copy' : 'copy'
    const full = this._foreignFilePath(vault, filename)
    let raw
    let stat
    try {
      raw = await fsp.readFile(full, 'utf8')
      stat = await fsp.stat(full)
    } catch (error) {
      if (error?.code === 'ENOENT') throw notFound('这个 Markdown 文件已不存在。')
      throw new NotesError('foreign-read-failed', `无法读取 Markdown 文件：${error.message}`, 500)
    }
    if (parseNote(raw)) {
      throw new NotesError('conflict', '这个 Markdown 文件已经被笔记工作台管理。', 409)
    }
    if (typeof options.expectedHash === 'string' && options.expectedHash && options.expectedHash !== contentHashOf(raw)) {
      throw new NotesError('conflict', '这个 Markdown 文件在预览期间已被修改，请刷新后重试。', 409)
    }
    const title = foreignTitleFor(raw, filename)
    if (mode === 'copy') {
      const note = await this.saveNote({
        mode: 'create',
        id: newDraftId(),
        title,
        body: raw,
        tags: [],
      })
      return { mode, note }
    }

    const backupDir = path.join(vault, '.dsh-notes', 'backups')
    const backupName = `${Date.now()}-${randomBytes(3).toString('hex')}-${filename}`
    const backupPath = path.join(backupDir, backupName)
    await fsp.mkdir(backupDir, { recursive: true })
    await fsp.copyFile(full, backupPath)
    const created = Number.isFinite(stat.birthtimeMs) && stat.birthtimeMs > 0
      ? stat.birthtime.toISOString()
      : stat.mtime.toISOString()
    const note = {
      id: newDraftId(),
      title,
      created,
      updated: stat.mtime.toISOString(),
      tags: [],
      body: raw,
      pinned: false,
    }
    const content = serializeNote(note)
    if (Buffer.byteLength(content, 'utf8') > MAX_NOTE_BYTES) {
      throw invalid('接管后文件将超过 4 MB 上限，请改用复制导入或拆分文件')
    }
    const tmp = path.join(vault, `.dsh-notes-adopt-${randomBytes(4).toString('hex')}.tmp`)
    try {
      await fsp.writeFile(tmp, content, 'utf8')
      await fsp.rename(tmp, full)
    } catch (error) {
      await fsp.rm(tmp, { force: true }).catch(() => {})
      throw new NotesError('adopt-failed', `就地接管失败：${error.message}`, 500)
    }
    this._invalidateScanCache()
    const saved = await this.getNote(note.id)
    return {
      mode,
      note: saved,
      backup: `.dsh-notes/backups/${backupName}`,
    }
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
    const pinned = input.pinned === true
    const sourceSessionId = normalizeSourceSessionId(input.sourceSessionId)
    const sourceSessionTitle = normalizeSourceSessionTitle(input.sourceSessionTitle)
    const now = nowIso()

    if (input.mode === 'create') {
      const existing = await this._scan({ fresh: true })
      if (existing.notes.some((note) => note.id === id)) {
        throw new NotesError('conflict', '这篇笔记已经存在，请刷新后重试。', 409)
      }
      try {
        await fsp.mkdir(vault, { recursive: true })
      } catch (error) {
        throw new NotesError('vault-unwritable', `无法访问笔记库：${error.message}`, 400)
      }
      const note = { id, title, created: now, updated: now, tags, body, pinned }
      if (sourceSessionId) note.sourceSessionId = sourceSessionId
      if (sourceSessionTitle) note.sourceSessionTitle = sourceSessionTitle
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
          this._invalidateScanCache()
          return { ...note, filename, revision: Math.round(stat.mtimeMs), contentHash: contentHashOf(content) }
        } catch (error) {
          if (error?.code === 'EEXIST' && attempt < 4) continue
          throw new NotesError('write-failed', `保存失败：${error.message}`, 500)
        }
      }
      throw new NotesError('write-failed', '保存失败：无法创建笔记文件', 500)
    }

    const { notes } = await this._scan({ fresh: true })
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

    const nextPinned = typeof input.pinned === 'boolean' ? input.pinned : !!existing.pinned
    const nextSourceSessionId = input.sourceSessionId !== undefined
      ? normalizeSourceSessionId(input.sourceSessionId)
      : (existing.sourceSessionId || '')
    const nextSourceSessionTitle = input.sourceSessionTitle !== undefined
      ? normalizeSourceSessionTitle(input.sourceSessionTitle)
      : (existing.sourceSessionTitle || '')
    const note = { id, title, created: existing.created, updated: now, tags, body, pinned: nextPinned }
    if (nextSourceSessionId) note.sourceSessionId = nextSourceSessionId
    if (nextSourceSessionTitle) note.sourceSessionTitle = nextSourceSessionTitle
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
    this._invalidateScanCache()
    const result = { ...note, filename, revision: Math.round(stat.mtimeMs), contentHash: contentHashOf(serialized) }
    if (warning) result.warning = warning
    return result
  }

  async deleteNote(id) {
    validateNoteId(id)
    const vault = this._requireVault()
    const { notes } = await this._scan({ fresh: true })
    const existing = notes.find((note) => note.id === id)
    if (!existing) throw notFound()
    const trashRoot = path.join(vault, '.dsh-notes', 'trash')
    const trashId = `t_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`
    const dir = path.join(trashRoot, trashId)
    let movedNote = false
    let movedAssets = false
    const warnings = []
    try {
      await fsp.mkdir(dir, { recursive: true })
      await fsp.rename(path.join(vault, existing.filename), path.join(dir, 'note.md'))
      movedNote = true
      const assetsSrc = path.join(vault, 'assets', id)
      let hasAssets = false
      try {
        const stat = await fsp.stat(assetsSrc)
        hasAssets = stat.isDirectory()
      } catch (error) {
        if (error?.code !== 'ENOENT') warnings.push(`无法检查图片附件：${error.message}`)
      }
      if (hasAssets) {
        await fsp.rename(assetsSrc, path.join(dir, 'assets'))
        movedAssets = true
      }
      await fsp.writeFile(path.join(dir, 'meta.json'), `${JSON.stringify({
        id: existing.id,
        title: existing.title,
        filename: existing.filename,
        tags: existing.tags,
        created: existing.created,
        updated: existing.updated,
        pinned: !!existing.pinned,
        deletedAt: nowIso(),
        hasAssets,
        excerpt: makeExcerpt(existing.body),
      }, null, 2)}\n`, 'utf8')
    } catch (error) {
      // Roll back as much as possible so a failed move never loses a note.
      if (movedAssets) {
        await fsp.rename(path.join(dir, 'assets'), path.join(vault, 'assets', id)).catch(() => {})
      }
      if (movedNote) {
        await fsp.rename(path.join(dir, 'note.md'), path.join(vault, existing.filename)).catch(() => {})
      }
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {})
      throw new NotesError('delete-failed', `删除失败：${error.message}`, 500)
    }
    this._invalidateScanCache()
    return { id, trashed: true, trashId, warnings }
  }

  _trashEntryDir(vault, trashId) {
    if (typeof trashId !== 'string' || !/^t_[A-Za-z0-9_-]{4,60}$/.test(trashId)) {
      throw invalid('回收站条目无效')
    }
    return path.join(vault, '.dsh-notes', 'trash', trashId)
  }

  async listTrash() {
    const vault = this._requireVault()
    const root = path.join(vault, '.dsh-notes', 'trash')
    let entries
    try {
      entries = await fsp.readdir(root, { withFileTypes: true })
    } catch (error) {
      if (error?.code === 'ENOENT') return []
      throw new NotesError('trash-read-failed', `无法读取回收站：${error.message}`, 500)
    }
    const items = []
    for (const entry of entries) {
      if (!entry.isDirectory() || !/^t_[A-Za-z0-9_-]{4,60}$/.test(entry.name)) continue
      try {
        const meta = JSON.parse(await fsp.readFile(path.join(root, entry.name, 'meta.json'), 'utf8'))
        if (!meta || typeof meta !== 'object' || typeof meta.id !== 'string') continue
        items.push({
          trashId: entry.name,
          id: meta.id,
          title: typeof meta.title === 'string' ? meta.title : '',
          filename: typeof meta.filename === 'string' ? meta.filename : '',
          tags: Array.isArray(meta.tags) ? meta.tags.filter((tag) => typeof tag === 'string') : [],
          deletedAt: typeof meta.deletedAt === 'string' ? meta.deletedAt : '',
          hasAssets: !!meta.hasAssets,
          excerpt: typeof meta.excerpt === 'string' ? meta.excerpt : '',
        })
      } catch {
        // A damaged trash entry is ignored rather than hiding the others.
      }
    }
    items.sort((a, b) => dateValue(b.deletedAt) - dateValue(a.deletedAt))
    return items
  }

  async restoreTrash(trashId) {
    const vault = this._requireVault()
    const dir = this._trashEntryDir(vault, trashId)
    let meta
    try {
      meta = JSON.parse(await fsp.readFile(path.join(dir, 'meta.json'), 'utf8'))
    } catch (error) {
      if (error?.code === 'ENOENT') throw notFound('回收站里没有这条笔记。')
      throw new NotesError('trash-read-failed', `无法读取回收站条目：${error.message}`, 500)
    }
    if (!meta || typeof meta.id !== 'string' || !NOTE_ID_RE.test(meta.id)) {
      throw new NotesError('trash-corrupt', '回收站条目的元数据无效', 409)
    }
    const { notes } = await this._scan({ fresh: true })
    if (notes.some((note) => note.id === meta.id)) {
      throw new NotesError('conflict', '笔记库里已经有同一 ID 的笔记，无法恢复。', 409)
    }
    let filename = typeof meta.filename === 'string' && meta.filename && path.basename(meta.filename) === meta.filename
      ? meta.filename
      : `${meta.id}.md`
    try {
      await fsp.access(path.join(vault, filename))
      filename = await this._availableFilename(filename, vault)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw new NotesError('restore-failed', `恢复失败：${error.message}`, 500)
    }
    try {
      await fsp.rename(path.join(dir, 'note.md'), path.join(vault, filename))
    } catch (error) {
      throw new NotesError('restore-failed', `恢复失败：${error.message}`, 500)
    }
    const warnings = []
    const assetsSrc = path.join(dir, 'assets')
    try {
      await fsp.rename(assetsSrc, path.join(vault, 'assets', meta.id))
    } catch (error) {
      if (error?.code !== 'ENOENT') warnings.push(`笔记已恢复，但图片附件未能还原：${error.message}`)
    }
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {})
    this._invalidateScanCache()
    const note = await this.getNote(meta.id)
    return { trashId, filename, note, warnings }
  }

  async purgeTrash(trashId) {
    const vault = this._requireVault()
    const dir = this._trashEntryDir(vault, trashId)
    try {
      await fsp.stat(dir)
    } catch (error) {
      if (error?.code === 'ENOENT') throw notFound('回收站里没有这条笔记。')
      throw error
    }
    try {
      await fsp.rm(dir, { recursive: true, force: true })
    } catch (error) {
      throw new NotesError('purge-failed', `彻底删除失败：${error.message}`, 500)
    }
    return { trashId, removed: true }
  }

  async discardDraft(id) {
    validateNoteId(id)
    const vault = this._requireVault()
    const { notes } = await this._scan({ fresh: true })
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

  _annotationPaths(noteId, filename) {
    validateNoteId(noteId)
    if (typeof filename !== 'string' || !filename || filename.length > 200
      || filename !== path.basename(filename) || /[\\/\0]/.test(filename) || filename.startsWith('.')) {
      throw invalid('图片文件名无效')
    }
    const ext = path.extname(filename).slice(1).toLowerCase()
    if (!MIME_BY_EXT[ext]) throw invalid('图片文件名无效')
    const dir = path.resolve(this._requireVault(), 'assets', noteId)
    return {
      dir,
      image: path.join(dir, filename),
      sidecar: path.join(dir, `${filename}.annotations.json`),
    }
  }

  async getAnnotations(noteId, filename) {
    const { sidecar } = this._annotationPaths(noteId, filename)
    try {
      const raw = await fsp.readFile(sidecar, 'utf8')
      return normalizeAnnotations(JSON.parse(raw))
    } catch (error) {
      if (error?.code === 'ENOENT') return null
      this.log(`无法读取 ${filename} 的标注：${error instanceof Error ? error.message : String(error)}`)
      return null
    }
  }

  /** Return `{ [imageFilename]: annotations }` for every sidecar of a note. */
  async getAnnotationsMap(noteId) {
    validateNoteId(noteId)
    const dir = path.join(this._requireVault(), 'assets', noteId)
    let entries
    try {
      entries = await fsp.readdir(dir)
    } catch (error) {
      if (error?.code === 'ENOENT') return {}
      throw new NotesError('annotation-read-failed', `无法读取标注：${error.message}`, 500)
    }
    const map = {}
    for (const entry of entries) {
      if (!entry.endsWith('.annotations.json')) continue
      const imageFile = entry.slice(0, -'.annotations.json'.length)
      if (!imageFile) continue
      try {
        const parsed = normalizeAnnotations(JSON.parse(await fsp.readFile(path.join(dir, entry), 'utf8')))
        if (parsed.shapes.length > 0) map[imageFile] = parsed
      } catch {
        // A damaged sidecar never hides the note or its other images.
      }
    }
    return map
  }

  async saveAnnotations(noteId, filename, input) {
    const { image, sidecar } = this._annotationPaths(noteId, filename)
    try {
      await fsp.access(image)
    } catch (error) {
      if (error?.code === 'ENOENT') throw notFound('图片不存在。')
      throw error
    }
    let annotations
    try {
      annotations = normalizeAnnotations(input)
    } catch (error) {
      throw invalid(error instanceof Error ? error.message : String(error))
    }
    if (annotations.shapes.length === 0) {
      await fsp.rm(sidecar, { force: true }).catch(() => {})
      return annotations
    }
    const payload = `${JSON.stringify(annotations)}\n`
    if (Buffer.byteLength(payload, 'utf8') > 512 * 1024) throw invalid('标注数据过大')
    const tmp = `${sidecar}.${randomBytes(4).toString('hex')}.tmp`
    try {
      await fsp.writeFile(tmp, payload, 'utf8')
      await fsp.rename(tmp, sidecar)
    } catch (error) {
      await fsp.rm(tmp, { force: true }).catch(() => {})
      throw new NotesError('annotation-write-failed', `标注保存失败：${error.message}`, 500)
    }
    return annotations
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
    pinned: !!note.pinned,
    ...(note.sourceSessionId ? { sourceSessionId: note.sourceSessionId } : {}),
    ...(note.sourceSessionTitle ? { sourceSessionTitle: note.sourceSessionTitle } : {}),
  }
}

function countMarkdownImages(body) {
  const matches = String(body ?? '').match(/!\[[^\]]*\]\([^)]*\)/g)
  return matches ? matches.length : 0
}

// Kept separate so the rest of the module can stay promise-based.
import { readFileSync as fsReadFileSync } from 'node:fs'
