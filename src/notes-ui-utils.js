// Browser-safe UI helpers shared by the workbench client and plain-Node tests.

import { arrowHeadPoints } from '../lib/annotations.js'

export function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]))
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Split text into plain / matched segments for <mark> highlighting. */
export function highlightSegments(text, terms) {
  const source = String(text ?? '')
  const unique = Array.from(new Set((Array.isArray(terms) ? terms : [])
    .map((term) => String(term ?? '').trim()).filter(Boolean)))
    .sort((a, b) => b.length - a.length)
  if (!source || unique.length === 0) return [{ text: source, match: false }]
  const pattern = new RegExp(`(${unique.map(escapeRegExp).join('|')})`, 'gi')
  const parts = source.split(pattern)
  const segments = []
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]
    if (!part) continue
    segments.push({ text: part, match: index % 2 === 1 })
  }
  return segments.length > 0 ? segments : [{ text: source, match: false }]
}

/** Turn `# heading` lines into a simple outline, skipping fenced code blocks. */
export function parseOutline(body) {
  const source = String(body ?? '')
  const lines = source.split('\n')
  const outline = []
  let offset = 0
  let fence = ''
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex]
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line)
    if (fenceMatch) {
      const marker = fenceMatch[1][0]
      if (!fence) fence = marker
      else if (fence === marker) fence = ''
    } else if (!fence) {
      const headingMatch = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line)
      if (headingMatch) {
        const text = headingMatch[2]
          .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
          .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
          .replace(/[*_`~]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
        if (text) {
          outline.push({
            index: outline.length,
            level: headingMatch[1].length,
            text: Array.from(text).slice(0, 120).join(''),
            line: lineIndex,
            from: offset,
          })
        }
      }
    }
    offset += line.length + 1
  }
  return outline
}

function num(value) {
  return Number.isFinite(Number(value)) ? Number(value) : 0
}

/**
 * SVG markup for the annotation shapes of one image, in natural pixel
 * coordinates. The caller places it over the image with a matching viewBox.
 */
export function annotationSvgInner(annotations) {
  if (!annotations || !Array.isArray(annotations.shapes) || annotations.shapes.length === 0) return ''
  const width = num(annotations.width)
  const height = num(annotations.height)
  if (width <= 0 || height <= 0) return ''
  const html = []
  for (const shape of annotations.shapes) {
    if (!shape || typeof shape !== 'object') continue
    const color = typeof shape.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(shape.color) ? shape.color : '#ff3b30'
    const strokeWidth = Math.max(1, Math.min(24, num(shape.strokeWidth) || 3))
    if (shape.type === 'rect') {
      html.push(`<rect x="${(num(shape.x) * width).toFixed(1)}" y="${(num(shape.y) * height).toFixed(1)}" width="${(num(shape.w) * width).toFixed(1)}" height="${(num(shape.h) * height).toFixed(1)}" fill="none" stroke="${color}" stroke-width="${strokeWidth}"/>`)
    } else if (shape.type === 'ellipse') {
      html.push(`<ellipse cx="${((num(shape.x) + num(shape.w) / 2) * width).toFixed(1)}" cy="${((num(shape.y) + num(shape.h) / 2) * height).toFixed(1)}" rx="${(num(shape.w) * width / 2).toFixed(1)}" ry="${(num(shape.h) * height / 2).toFixed(1)}" fill="none" stroke="${color}" stroke-width="${strokeWidth}"/>`)
    } else if (shape.type === 'arrow') {
      const x1 = num(shape.x1) * width
      const y1 = num(shape.y1) * height
      const x2 = num(shape.x2) * width
      const y2 = num(shape.y2) * height
      html.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round"/>`)
      html.push(`<polygon points="${arrowHeadPoints(x1, y1, x2, y2, strokeWidth)}" fill="${color}"/>`)
    } else if (shape.type === 'text') {
      const fontSize = Math.max(8, Math.min(96, num(shape.fontSize) || 18))
      html.push(`<text x="${(num(shape.x) * width).toFixed(1)}" y="${(num(shape.y) * height + fontSize).toFixed(1)}" fill="${color}" font-size="${fontSize}" font-weight="600" font-family="-apple-system, 'Segoe UI', 'Microsoft YaHei', sans-serif">${escapeXml(shape.text)}</text>`)
    }
  }
  return html.join('')
}

/** Wrap the standard rendered `<img>` in an overlay wrapper when annotations exist. */
export function annotatedImageHtml(imgHtml, annotations, file) {
  const inner = annotationSvgInner(annotations)
  if (!inner) return imgHtml
  const width = Math.max(1, Math.round(Number(annotations.width) || 1))
  const height = Math.max(1, Math.round(Number(annotations.height) || 1))
  return `<span class="dn-annotated" data-dn-file="${escapeXml(file || '')}">${imgHtml}`
    + `<svg class="dn-annotation-overlay" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true" focusable="false">${inner}</svg></span>`
}

/** Convert annotation shapes into the canonical normalized shape objects used by the editor. */
export function draftShapeToFinal(draft) {
  if (!draft) return null
  if (draft.type === 'arrow') {
    if (![draft.x1, draft.y1, draft.x2, draft.y2].every((value) => Number.isFinite(value))) return null
    if (Math.abs(draft.x2 - draft.x1) < 0.002 && Math.abs(draft.y2 - draft.y1) < 0.002) return null
    return { type: 'arrow', x1: draft.x1, y1: draft.y1, x2: draft.x2, y2: draft.y2, color: draft.color, strokeWidth: draft.strokeWidth }
  }
  if (draft.type === 'rect' || draft.type === 'ellipse') {
    if (![draft.x1, draft.y1, draft.x2, draft.y2].every((value) => Number.isFinite(value))) return null
    const x = Math.min(draft.x1, draft.x2)
    const y = Math.min(draft.y1, draft.y2)
    const w = Math.abs(draft.x2 - draft.x1)
    const h = Math.abs(draft.y2 - draft.y1)
    if (w < 0.002 || h < 0.002) return null
    return { type: draft.type, x, y, w, h, color: draft.color, strokeWidth: draft.strokeWidth }
  }
  return null
}

/** Build the final SVG of an annotated image on a canvas: shapes drawn in order. */
export function drawAnnotationsOnCanvas(ctx, annotations, width, height) {
  for (const shape of annotations && Array.isArray(annotations.shapes) ? annotations.shapes : []) {
    if (!shape || typeof shape !== 'object') continue
    ctx.save()
    ctx.strokeStyle = shape.color || '#ff3b30'
    ctx.fillStyle = shape.color || '#ff3b30'
    ctx.lineWidth = Math.max(1, Math.min(24, Number(shape.strokeWidth) || 3))
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (shape.type === 'rect') {
      const x = (shape.x || 0) * width
      const y = (shape.y || 0) * height
      const w = (shape.w || 0) * width
      const h = (shape.h || 0) * height
      ctx.strokeRect(x, y, w, h)
    } else if (shape.type === 'ellipse') {
      const cx = ((shape.x || 0) + (shape.w || 0) / 2) * width
      const cy = ((shape.y || 0) + (shape.h || 0) / 2) * height
      const rx = (shape.w || 0) * width / 2
      const ry = (shape.h || 0) * height / 2
      ctx.beginPath()
      ctx.ellipse(cx, cy, Math.max(0, rx), Math.max(0, ry), 0, 0, Math.PI * 2)
      ctx.stroke()
    } else if (shape.type === 'arrow') {
      const x1 = (shape.x1 || 0) * width
      const y1 = (shape.y1 || 0) * height
      const x2 = (shape.x2 || 0) * width
      const y2 = (shape.y2 || 0) * height
      const angle = Math.atan2(y2 - y1, x2 - x1)
      const size = Math.max(10, (Number(shape.strokeWidth) || 3) * 3.2)
      const spread = Math.PI / 7
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(x2, y2)
      ctx.lineTo(x2 - size * Math.cos(angle - spread), y2 - size * Math.sin(angle - spread))
      ctx.lineTo(x2 - size * Math.cos(angle + spread), y2 - size * Math.sin(angle + spread))
      ctx.closePath()
      ctx.fill()
    } else if (shape.type === 'text') {
      const fontSize = Math.max(8, Math.min(96, Number(shape.fontSize) || 18))
      ctx.font = `600 ${fontSize}px -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif`
      ctx.textBaseline = 'top'
      ctx.fillText(String(shape.text || ''), (shape.x || 0) * width, (shape.y || 0) * height)
    }
    ctx.restore()
  }
}

/** Replace one Markdown image reference (local target) with a new snippet. */
export function replaceImageTarget(body, noteId, filename, replacementMarkdown) {
  const escaped = String(noteId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const escapedFile = String(filename).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`!\\[[^\\]]*\\]\\(assets/${escaped}/${escapedFile}(?:\\s+["'][^)]*["'])?\\)`, 'g')
  return String(body).replace(re, () => replacementMarkdown)
}
