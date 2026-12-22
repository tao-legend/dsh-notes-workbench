// Pure text transforms behind the Markdown formatting toolbar and shortcuts.
// Every helper takes the whole document plus a UTF-16 selection (`from`/`to`,
// the same units CodeMirror uses) and returns the next document together with
// the selection to apply. Nothing here touches the DOM, so the commands can be
// unit-tested directly.

const WORD_RE = /[\p{L}\p{N}_]/u

function isWordChar(char) {
  return typeof char === 'string' && char.length > 0 && WORD_RE.test(char)
}

export function toggleInline(text, from, to, open, close = open) {
  const source = String(text ?? '')
  let start = Math.max(0, Math.min(from ?? 0, source.length))
  let end = Math.max(start, Math.min(to ?? start, source.length))

  if (start === end) {
    // With no selection, prefer the word under the caret; otherwise insert an
    // empty pair and leave the caret between the markers.
    let a = start
    let b = end
    while (a > 0 && isWordChar(source[a - 1])) a -= 1
    while (b < source.length && isWordChar(source[b])) b += 1
    if (a !== b) {
      start = a
      end = b
    } else {
      const inserted = `${open}${close}`
      return {
        text: source.slice(0, start) + inserted + source.slice(end),
        from: start + open.length,
        to: start + open.length,
      }
    }
  }

  const selected = source.slice(start, end)

  // Markers around the selection, or surrounding only part of a wrapped span.
  const before = source.slice(0, start)
  const after = source.slice(end)
  if (before.endsWith(open) && after.startsWith(close)) {
    const stripped = source.slice(0, start - open.length) + selected + source.slice(end + close.length)
    return {
      text: stripped,
      from: start - open.length,
      to: end - open.length,
    }
  }

  // The selection itself includes the markers.
  if (selected.length >= open.length + close.length
    && selected.startsWith(open) && selected.endsWith(close)) {
    const inner = selected.slice(open.length, selected.length - close.length)
    return {
      text: source.slice(0, start) + inner + source.slice(end),
      from: start,
      to: start + inner.length,
    }
  }

  return {
    text: source.slice(0, start) + open + selected + close + source.slice(end),
    from: start + open.length,
    to: end + open.length,
  }
}

function lineRange(text, from, to) {
  const start = text.lastIndexOf('\n', Math.max(0, from - 1)) + 1
  let endProbe = to
  if (to > from && text[to - 1] === '\n') endProbe = to - 1
  let end = text.indexOf('\n', endProbe)
  if (end === -1) end = text.length
  return { start, end }
}

const HEADING_RE = /^(\s{0,3})#{1,6}[ \t]+/
const QUOTE_RE = /^ {0,3}> ?/
const TASK_RE = /^(\s*)[-*+][ \t]+\[[ xX]\][ \t]+/
const BULLET_RE = /^(\s*)[-*+][ \t]+/
const ORDERED_RE = /^(\s*)\d+[.)][ \t]+/

function hasHeading(line, level) {
  return new RegExp(`^\\s{0,3}#{${level}}[ \\t]+`).test(line)
}

function stripList(line) {
  return line.replace(TASK_RE, '$1').replace(BULLET_RE, '$1').replace(ORDERED_RE, '$1')
}

function withMarker(line, marker) {
  if (!line.trim()) return ''
  const indent = /^(\s*)/.exec(line)[1]
  return `${indent}${marker}${line.slice(indent.length)}`
}

function replaceBlock(text, start, end, nextBlock) {
  return {
    text: text.slice(0, start) + nextBlock + text.slice(end),
    from: start,
    to: start + nextBlock.length,
  }
}

// Toggle a block-level Markdown construct on every non-empty line covered by
// the selection (or the caret's line). `kind` is one of:
//   heading1..heading6, quote, ul, ol, task
export function toggleLinePrefix(text, from, to, kind) {
  const source = String(text ?? '')
  const startInput = Math.max(0, Math.min(from ?? 0, source.length))
  const endInput = Math.max(startInput, Math.min(to ?? startInput, source.length))
  const { start, end } = lineRange(source, startInput, endInput)
  const lines = source.slice(start, end).split('\n')
  const headingMatch = /^heading([1-6])$/.exec(kind)
  const filled = lines.filter((line) => line.trim() !== '')
  const scope = filled.length > 0 ? filled : [lines[0] ?? '']
  let nextLines

  if (headingMatch) {
    const level = Number(headingMatch[1])
    const allTarget = scope.every((line) => hasHeading(line, level))
    if (allTarget) {
      nextLines = lines.map((line) => line.replace(HEADING_RE, ''))
    } else {
      nextLines = lines.map((line) => {
        if (!line.trim()) return line
        const bare = line.replace(HEADING_RE, '')
        return `${'#'.repeat(level)} ${bare.trimStart()}`
      })
    }
  } else if (kind === 'quote') {
    const allQuoted = scope.every((line) => QUOTE_RE.test(line))
    if (allQuoted) {
      nextLines = lines.map((line) => line.replace(QUOTE_RE, ''))
    } else {
      nextLines = lines.map((line) => {
        if (!line.trim()) return line
        const indent = /^(\s*)/.exec(line)[1]
        return `${indent}> ${line.slice(indent.length)}`
      })
    }
  } else if (kind === 'ul') {
    const allBullets = scope.every((line) => BULLET_RE.test(line) && !TASK_RE.test(line))
    if (allBullets) {
      nextLines = lines.map((line) => stripList(line))
    } else {
      nextLines = lines.map((line) => withMarker(stripList(line), '- '))
    }
  } else if (kind === 'task') {
    const allTasks = scope.every((line) => TASK_RE.test(line))
    if (allTasks) {
      nextLines = lines.map((line) => line.replace(TASK_RE, '$1- '))
    } else {
      nextLines = lines.map((line) => withMarker(stripList(line), '- [ ] '))
    }
  } else if (kind === 'ol') {
    const allOrdered = scope.every((line) => ORDERED_RE.test(line))
    if (allOrdered) {
      nextLines = lines.map((line) => stripList(line))
    } else {
      let index = 0
      nextLines = lines.map((line) => {
        const stripped = stripList(line)
        if (!stripped.trim()) return stripped
        index += 1
        return withMarker(stripped, `${index}. `)
      })
    }
  } else {
    return null
  }

  return replaceBlock(source, start, end, nextLines.join('\n'))
}

// Wrap the selected lines in a fenced code block, or remove the fence lines
// when the selection already covers a complete ``` fenced block.
export function toggleCodeBlock(text, from, to) {
  const source = String(text ?? '')
  const startInput = Math.max(0, Math.min(from ?? 0, source.length))
  const endInput = Math.max(startInput, Math.min(to ?? startInput, source.length))
  if (startInput === endInput) return null
  const { start, end } = lineRange(source, startInput, endInput)
  const block = source.slice(start, end)
  const lines = block.split('\n')

  if (lines.length >= 2
    && /^\s*```[a-zA-Z0-9_+-]*\s*$/.test(lines[0])
    && /^\s*```\s*$/.test(lines[lines.length - 1])) {
    const inner = lines.slice(1, -1).join('\n')
    return {
      text: source.slice(0, start) + inner + source.slice(end),
      from: start,
      to: start + inner.length,
    }
  }

  const fenced = `\`\`\`\n${block}\n\`\`\``
  return {
    text: source.slice(0, start) + fenced + source.slice(end),
    from: start + 4,
    to: start + 4 + block.length,
  }
}

export function normalizeLinkUrl(input) {
  const raw = String(input ?? '').trim()
  if (!raw) return ''
  if (/^(javascript|data|vbscript|file):/i.test(raw)) return ''
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return raw
  if (/^(\/|#|\.\/|\.\.\/)/.test(raw)) return raw
  return `https://${raw}`
}

function escapeLinkLabel(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/\[/g, '\\[').replace(/\]/g, '\\]')
}

export function insertLink(text, from, to, label, rawUrl) {
  const source = String(text ?? '')
  const start = Math.max(0, Math.min(from ?? 0, source.length))
  const end = Math.max(start, Math.min(to ?? start, source.length))
  const url = normalizeLinkUrl(rawUrl)
  if (!url) return null
  const href = url.replace(/\s+/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29')
  const selected = source.slice(start, end)
  const labelInput = String(label ?? '').replace(/\s+/g, ' ').trim()
  const finalLabel = escapeLinkLabel(labelInput || selected || url)
  const snippet = `[${finalLabel}](${href})`
  return {
    text: source.slice(0, start) + snippet + source.slice(end),
    from: start + snippet.length,
    to: start + snippet.length,
  }
}

// Minimal single-range change that turns `current` into `next`. Used when a
// value changes outside the CodeMirror view (draft restore, image insertion)
// so the view can be patched without replacing the whole document.
export function diffChange(current, next) {
  const before = String(current ?? '')
  const after = String(next ?? '')
  let start = 0
  const max = Math.min(before.length, after.length)
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start += 1
  let oldEnd = before.length
  let newEnd = after.length
  while (oldEnd > start && newEnd > start
    && before.charCodeAt(oldEnd - 1) === after.charCodeAt(newEnd - 1)) {
    oldEnd -= 1
    newEnd -= 1
  }
  return { from: start, to: oldEnd, insert: after.slice(start, newEnd) }
}

// Word count helper shared by the footer and tests.
export function countWords(text) {
  const words = String(text ?? '').trim().match(/[\p{L}\p{N}_]+/gu)
  return words ? words.length : 0
}
