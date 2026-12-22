// Presentation-only appearance preferences. They live in settings.json (not in
// the Markdown files) and are shared by the Host store and the browser client.

export const APPEARANCE_BACKGROUNDS = [
  { id: 'paper', color: '#f6f0e0' },
  { id: 'mint', color: '#edf6ef' },
  { id: 'sky', color: '#ecf2fb' },
  { id: 'lavender', color: '#f3eef9' },
  { id: 'dark', color: '#1a1d21' },
]

export const DEFAULT_APPEARANCE = Object.freeze({
  background: 'default',
  previewFontSize: 14,
  editorFontSize: 13,
  lineHeight: 1.75,
  contentWidth: 1080,
  highlightSyntax: true,
})

const HEX_RE = /^#[0-9a-fA-F]{6}$/

function clampNumber(value, min, max, fallback) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(max, Math.max(min, numeric))
}

/** Validate and fill a (possibly partial or untrusted) appearance object. */
export function normalizeAppearance(input) {
  const source = input && typeof input === 'object' ? input : {}
  let background = DEFAULT_APPEARANCE.background
  if (typeof source.background === 'string') {
    if (source.background === 'default') background = 'default'
    else if (HEX_RE.test(source.background)) background = source.background.toLowerCase()
  }
  return {
    background,
    previewFontSize: Math.round(clampNumber(source.previewFontSize, 12, 22, DEFAULT_APPEARANCE.previewFontSize)),
    editorFontSize: Math.round(clampNumber(source.editorFontSize, 11, 22, DEFAULT_APPEARANCE.editorFontSize)),
    lineHeight: Math.round(clampNumber(source.lineHeight, 1.4, 2.3, DEFAULT_APPEARANCE.lineHeight) * 100) / 100,
    contentWidth: Math.round(clampNumber(source.contentWidth, 600, 1800, DEFAULT_APPEARANCE.contentWidth) / 10) * 10,
    highlightSyntax: source.highlightSyntax === undefined ? DEFAULT_APPEARANCE.highlightSyntax : source.highlightSyntax !== false,
  }
}

function parseHex(hex) {
  const value = hex.replace('#', '')
  return [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16))
}

function toHex(rgb) {
  return `#${rgb.map((part) => Math.max(0, Math.min(255, Math.round(part))).toString(16).padStart(2, '0')).join('')}`
}

function mix(a, b, ratio) {
  const left = parseHex(a)
  const right = parseHex(b)
  return toHex(left.map((part, index) => part + (right[index] - part) * ratio))
}

export function relativeLuminance(hex) {
  if (typeof hex !== 'string' || !HEX_RE.test(hex)) return 0
  const channels = parseHex(hex).map((part) => {
    const value = part / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

/** Pick a readable palette for an arbitrary page background. */
export function paletteForBackground(background) {
  if (typeof background !== 'string' || !HEX_RE.test(background)) return null
  const dark = relativeLuminance(background) < 0.38
  const ink = dark ? '#eef1f5' : '#1f2328'
  const tint = dark ? '#ffffff' : '#000000'
  return {
    bg: background,
    text: ink,
    muted: dark ? '#a8b2bf' : '#5d6673',
    surface: mix(background, tint, dark ? 0.05 : 0.035),
    surface2: mix(background, tint, dark ? 0.1 : 0.07),
    border: mix(background, tint, dark ? 0.15 : 0.13),
    borderStrong: mix(background, tint, dark ? 0.26 : 0.24),
  }
}

/** Inline CSS custom properties consumed by the workbench stylesheet. */
export function appearanceCssVars(appearanceInput) {
  const appearance = normalizeAppearance(appearanceInput)
  const vars = {
    '--dn-preview-font-size': `${appearance.previewFontSize}px`,
    '--dn-editor-font-size': `${appearance.editorFontSize}px`,
    '--dn-line-height': String(appearance.lineHeight),
    '--dn-content-width': `${appearance.contentWidth}px`,
  }
  const palette = paletteForBackground(appearance.background)
  if (palette) {
    vars['--dn-bg'] = palette.bg
    vars['--dn-surface'] = palette.surface
    vars['--dn-surface-2'] = palette.surface2
    vars['--dn-text'] = palette.text
    vars['--dn-muted'] = palette.muted
    vars['--dn-border'] = palette.border
    vars['--dn-border-strong'] = palette.borderStrong
  }
  return vars
}
