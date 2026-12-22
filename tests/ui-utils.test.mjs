import assert from 'node:assert/strict'
import test from 'node:test'

import {
  highlightSegments, parseOutline, annotationSvgInner, annotatedImageHtml,
  draftShapeToFinal, replaceImageTarget, escapeXml,
} from '../src/notes-ui-utils.js'

test('highlightSegments marks case-insensitive terms and escapes regex specials', () => {
  assert.deepEqual(highlightSegments('Notes about C++ and note', ['note', 'c++']), [
    { text: 'Note', match: true },
    { text: 's about ', match: false },
    { text: 'C++', match: true },
    { text: ' and ', match: false },
    { text: 'note', match: true },
  ])
  assert.deepEqual(highlightSegments('nothing', ['zzz']), [{ text: 'nothing', match: false }])
  assert.deepEqual(highlightSegments('', ['a']), [{ text: '', match: false }])
})

test('parseOutline lists headings and skips fenced code blocks', () => {
  const body = [
    '# Title',
    '',
    '## First',
    'text',
    '```md',
    '# not a heading',
    '```',
    '### Third ',
    '###### Six',
  ].join('\n')
  const outline = parseOutline(body)
  assert.deepEqual(outline.map((item) => [item.level, item.text, item.index]), [
    [1, 'Title', 0],
    [2, 'First', 1],
    [3, 'Third', 2],
    [6, 'Six', 3],
  ])
  assert.equal(body.slice(outline[1].from).startsWith('## First'), true)
  assert.deepEqual(parseOutline('plain text'), [])
})

test('annotationSvgInner renders all shape types and safely escapes text', () => {
  const html = annotationSvgInner({
    width: 200, height: 100,
    shapes: [
      { type: 'rect', x: 0.1, y: 0.2, w: 0.3, h: 0.4, color: '#ff3b30', strokeWidth: 4 },
      { type: 'ellipse', x: 0.5, y: 0.5, w: 0.2, h: 0.2, color: '#34c759', strokeWidth: 2 },
      { type: 'arrow', x1: 0.1, y1: 0.1, x2: 0.8, y2: 0.8, color: '#0a84ff', strokeWidth: 3 },
      { type: 'text', x: 0.2, y: 0.2, text: '<script>alert(1)</script> & "q"', color: '#ffffff', fontSize: 16 },
    ],
  })
  assert.match(html, /<rect x="20\.0" y="20\.0" width="60\.0" height="40\.0"[^>]*stroke="#ff3b30"/)
  assert.match(html, /<ellipse cx="120\.0" cy="60\.0" rx="20\.0" ry="10\.0"[^>]*stroke="#34c759"/)
  assert.match(html, /<line x1="20\.0" y1="10\.0" x2="160\.0" y2="80\.0"[^>]*stroke="#0a84ff"/)
  assert.match(html, /<polygon points="[^"]+" fill="#0a84ff"/)
  assert.match(html, /<text[^>]*>&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;q&quot;<\/text>/)
  assert.ok(!html.includes('<script>'))
  assert.equal(annotationSvgInner({ width: 1, height: 1, shapes: [] }), '')
  assert.equal(annotationSvgInner(null), '')
  const badColor = annotationSvgInner({ width: 10, height: 10, shapes: [{ type: 'rect', x: 0, y: 0, w: 0.5, h: 0.5, color: 'red"><script>' }] })
  assert.match(badColor, /stroke="#ff3b30"/)
  assert.ok(!badColor.includes('script'))
})

test('annotatedImageHtml wraps images only when annotation shapes exist', () => {
  const img = '<img src="x.png" alt="x">'
  assert.equal(annotatedImageHtml(img, { width: 10, height: 10, shapes: [] }, 'x.png'), img)
  assert.equal(annotatedImageHtml(img, null, 'x.png'), img)
  const wrapped = annotatedImageHtml(img, {
    width: 10, height: 10,
    shapes: [{ type: 'rect', x: 0.1, y: 0.1, w: 0.2, h: 0.2, color: '#ff3b30', strokeWidth: 2 }],
  }, 'image-1.png')
  assert.match(wrapped, /^<span class="dn-annotated" data-dn-file="image-1\.png"><img src="x\.png" alt="x">/)
  assert.match(wrapped, /<svg class="dn-annotation-overlay" viewBox="0 0 10 10"/)
  assert.ok(wrapped.endsWith('</svg></span>'))
})

test('draftShapeToFinal normalizes drags and rejects degenerate shapes', () => {
  const rect = draftShapeToFinal({
    type: 'rect', x1: 0.5, y1: 0.4, x2: 0.1, y2: 0.1, color: '#ff3b30', strokeWidth: 3,
  })
  assert.equal(rect.type, 'rect')
  assert.equal(rect.x, 0.1)
  assert.equal(rect.y, 0.1)
  assert.ok(Math.abs(rect.w - 0.4) < 1e-9)
  assert.ok(Math.abs(rect.h - 0.3) < 1e-9)
  assert.equal(rect.color, '#ff3b30')
  assert.equal(rect.strokeWidth, 3)
  assert.equal(draftShapeToFinal({ type: 'rect', x1: 0.1, y1: 0.1, x2: 0.1005, y2: 0.5, color: '#fff', strokeWidth: 3 }), null)
  assert.deepEqual(draftShapeToFinal({ type: 'arrow', x1: 0.1, y1: 0.2, x2: 0.6, y2: 0.3, color: '#000', strokeWidth: 2 }), {
    type: 'arrow', x1: 0.1, y1: 0.2, x2: 0.6, y2: 0.3, color: '#000', strokeWidth: 2,
  })
  assert.equal(draftShapeToFinal(null), null)
})

test('replaceImageTarget replaces only the matching note and file', () => {
  const body = [
    '![a](assets/n_test_123456/one.png)',
    '![b](assets/n_test_123456/one.png "title")',
    '![other](assets/n_other_123456/one.png)',
    '![two](assets/n_test_123456/two.png)',
  ].join('\n')
  const replaced = replaceImageTarget(body, 'n_test_123456', 'one.png', '![new](assets/n_test_123456/new.png)')
  assert.equal((replaced.match(/new\.png/g) || []).length, 2)
  assert.ok(replaced.includes('![other](assets/n_other_123456/one.png)'))
  assert.ok(replaced.includes('![two](assets/n_test_123456/two.png)'))
  assert.equal(escapeXml('<&>"\''), '&lt;&amp;&gt;&quot;&#39;')
})
