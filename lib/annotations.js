// Shared annotation validation and geometry helpers. Browser-safe: both the
// Host store and the packaged client import this file.

const COLOR_RE = /^#[0-9a-fA-F]{6}$/
const MAX_SHAPES = 500

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value))
}

function normalizeColor(value, fallback = '#ff3b30') {
  return typeof value === 'string' && COLOR_RE.test(value) ? value.toLowerCase() : fallback
}

function normalizeStroke(value) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return 3
  return Math.max(1, Math.min(24, Math.round(numeric * 2) / 2))
}

/**
 * Normalize untrusted annotation JSON into the compact shape persisted in the
 * `.annotations.json` sidecar. Throws on structurally invalid input; individual
 * malformed shapes are dropped.
 */
export function normalizeAnnotations(input) {
  if (!input || typeof input !== 'object') throw new Error('标注数据无效')
  const width = Number(input.width)
  const height = Number(input.height)
  if (!finite(width) || !finite(height) || width <= 0 || height <= 0 || width > 30000 || height > 30000) {
    throw new Error('图片尺寸无效')
  }
  if (input.shapes !== undefined && !Array.isArray(input.shapes)) throw new Error('标注列表无效')
  const rawShapes = Array.isArray(input.shapes) ? input.shapes : []
  if (rawShapes.length > MAX_SHAPES) throw new Error('标注数量过多')
  const shapes = []
  for (const raw of rawShapes) {
    if (!raw || typeof raw !== 'object') continue
    const color = normalizeColor(raw.color)
    if (raw.type === 'rect' || raw.type === 'ellipse') {
      if (![raw.x, raw.y, raw.w, raw.h].every(finite)) continue
      let x1 = clamp01(raw.x)
      let y1 = clamp01(raw.y)
      let x2 = clamp01(raw.x + raw.w)
      let y2 = clamp01(raw.y + raw.h)
      const x = Math.min(x1, x2)
      const y = Math.min(y1, y2)
      const w = Math.abs(x2 - x1)
      const h = Math.abs(y2 - y1)
      if (w < 0.002 || h < 0.002) continue
      shapes.push({ type: raw.type, x, y, w, h, color, strokeWidth: normalizeStroke(raw.strokeWidth) })
    } else if (raw.type === 'arrow') {
      if (![raw.x1, raw.y1, raw.x2, raw.y2].every(finite)) continue
      const x1 = clamp01(raw.x1)
      const y1 = clamp01(raw.y1)
      const x2 = clamp01(raw.x2)
      const y2 = clamp01(raw.y2)
      if (Math.abs(x2 - x1) < 0.002 && Math.abs(y2 - y1) < 0.002) continue
      shapes.push({ type: 'arrow', x1, y1, x2, y2, color, strokeWidth: normalizeStroke(raw.strokeWidth) })
    } else if (raw.type === 'text') {
      if (!finite(raw.x) || !finite(raw.y)) continue
      const text = String(raw.text ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 500)
      if (!text) continue
      const fontSize = Number(raw.fontSize)
      shapes.push({
        type: 'text',
        x: clamp01(raw.x),
        y: clamp01(raw.y),
        text,
        color,
        fontSize: Number.isFinite(fontSize) ? Math.max(8, Math.min(96, Math.round(fontSize))) : 18,
      })
    }
  }
  return {
    version: 1,
    width: Math.round(width),
    height: Math.round(height),
    shapes,
  }
}

/** Arrow head polygon points in natural image pixels. */
export function arrowHeadPoints(x1, y1, x2, y2, strokeWidth) {
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const size = Math.max(10, (Number(strokeWidth) || 3) * 3.2)
  const spread = Math.PI / 7
  const p1x = x2 - size * Math.cos(angle - spread)
  const p1y = y2 - size * Math.sin(angle - spread)
  const p2x = x2 - size * Math.cos(angle + spread)
  const p2y = y2 - size * Math.sin(angle + spread)
  return `${x2.toFixed(1)},${y2.toFixed(1)} ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}`
}
