import assert from 'node:assert/strict'
import test from 'node:test'
import {
  toggleInline, toggleLinePrefix, toggleCodeBlock, normalizeLinkUrl, insertLink, countWords,
} from '../src/markdown-commands.js'

test('toggleInline wraps, unwraps and inserts a pair at a plain caret', () => {
  const wrapped = toggleInline('hello world', 0, 5, '**')
  assert.equal(wrapped.text, '**hello** world')
  assert.deepEqual([wrapped.from, wrapped.to], [2, 7])

  const removed = toggleInline(wrapped.text, wrapped.from, wrapped.to, '**')
  assert.equal(removed.text, 'hello world')
  assert.deepEqual([removed.from, removed.to], [0, 5])

  // Selection that already includes its markers.
  const unwrapped = toggleInline('**hello** world', 0, 9, '**')
  assert.equal(unwrapped.text, 'hello world')
  assert.deepEqual([unwrapped.from, unwrapped.to], [0, 5])

  // No selection: the word under the caret is wrapped.
  const word = toggleInline('hello world', 8, 8, '*')
  assert.equal(word.text, 'hello *world*')
  assert.deepEqual([word.from, word.to], [7, 12])

  // No word at the caret: insert an empty pair with the caret in the middle.
  const empty = toggleInline('', 0, 0, '**')
  assert.equal(empty.text, '****')
  assert.deepEqual([empty.from, empty.to], [2, 2])
})

test('toggleInline supports different open and close markers', () => {
  const result = toggleInline('code here', 0, 4, '`', '`')
  assert.equal(result.text, '`code` here')
  const strike = toggleInline('drop this', 5, 9, '~~')
  assert.equal(strike.text, 'drop ~~this~~')
})

test('heading toggles between levels and back to paragraph', () => {
  const h2 = toggleLinePrefix('Title\nsecond line', 0, 0, 'heading2')
  assert.equal(h2.text, '## Title\nsecond line')
  const h1 = toggleLinePrefix(h2.text, 0, 0, 'heading1')
  assert.equal(h1.text, '# Title\nsecond line')
  const plain = toggleLinePrefix(h1.text, 0, 0, 'heading1')
  assert.equal(plain.text, 'Title\nsecond line')
})

test('multi-line heading selection applies to every non-empty line', () => {
  const result = toggleLinePrefix('one\n\ntwo', 0, 8, 'heading3')
  assert.equal(result.text, '### one\n\n### two')
})

test('quote toggles on and off', () => {
  const quoted = toggleLinePrefix('first\nsecond', 0, 12, 'quote')
  assert.equal(quoted.text, '> first\n> second')
  const plain = toggleLinePrefix(quoted.text, 0, quoted.text.length, 'quote')
  assert.equal(plain.text, 'first\nsecond')
})

test('bullet list toggles and preserves indentation', () => {
  const list = toggleLinePrefix('alpha\n  beta', 0, 14, 'ul')
  assert.equal(list.text, '- alpha\n  - beta')
  const plain = toggleLinePrefix(list.text, 0, list.text.length, 'ul')
  assert.equal(plain.text, 'alpha\n  beta')
})

test('ordered list numbers non-empty lines', () => {
  const list = toggleLinePrefix('alpha\n\nbeta', 0, 12, 'ol')
  assert.equal(list.text, '1. alpha\n\n2. beta')
  const plain = toggleLinePrefix(list.text, 0, list.text.length, 'ol')
  assert.equal(plain.text, 'alpha\n\nbeta')
})

test('task list toggles checkbox and drops back to bullets', () => {
  const tasks = toggleLinePrefix('alpha\nbeta', 0, 10, 'task')
  assert.equal(tasks.text, '- [ ] alpha\n- [ ] beta')
  const bullets = toggleLinePrefix(tasks.text, 0, tasks.text.length, 'task')
  assert.equal(bullets.text, '- alpha\n- beta')
})

test('changing list kind replaces the previous marker', () => {
  const ordered = toggleLinePrefix('- alpha\n- beta', 0, 14, 'ol')
  assert.equal(ordered.text, '1. alpha\n2. beta')
  const tasks = toggleLinePrefix(ordered.text, 0, ordered.text.length, 'task')
  assert.equal(tasks.text, '- [ ] alpha\n- [ ] beta')
})

test('code block wraps the selected lines and unwraps when selected whole', () => {
  const wrapped = toggleCodeBlock('before\nline one\nline two\nafter', 7, 24)
  assert.equal(wrapped.text, 'before\n```\nline one\nline two\n```\nafter')
  assert.equal(wrapped.text.slice(wrapped.from, wrapped.to), 'line one\nline two')
  const fenceFrom = wrapped.text.indexOf('```')
  const fenceTo = wrapped.text.lastIndexOf('```') + 3
  const unwrapped = toggleCodeBlock(wrapped.text, fenceFrom, fenceTo)
  assert.equal(unwrapped.text, 'before\nline one\nline two\nafter')
  assert.equal(toggleCodeBlock('plain', 0, 0), null)
})

test('link URL normalization rejects unsafe schemes and fills https', () => {
  assert.equal(normalizeLinkUrl('example.com/docs'), 'https://example.com/docs')
  assert.equal(normalizeLinkUrl('https://example.com/a b'), 'https://example.com/a b')
  assert.equal(normalizeLinkUrl('mailto:a@b.c'), 'mailto:a@b.c')
  assert.equal(normalizeLinkUrl('/docs/page.md'), '/docs/page.md')
  assert.equal(normalizeLinkUrl('#section'), '#section')
  assert.equal(normalizeLinkUrl('javascript:alert(1)'), '')
  assert.equal(normalizeLinkUrl('  '), '')
})

test('insertLink uses the selection as label and escapes brackets', () => {
  const result = insertLink('see docs', 4, 8, '', 'example.com/a b')
  assert.equal(result.text, 'see [docs](https://example.com/a%20b)')
  assert.equal(result.from, result.text.length)
  const escaped = insertLink('', 0, 0, 'a [b]', 'https://x.test/(y)')
  assert.equal(escaped.text, '[a \\[b\\]](https://x.test/%28y%29)')
  assert.equal(insertLink('x', 0, 0, 'x', 'javascript:alert(1)'), null)
})

test('countWords handles cjk and latin tokens', () => {
  assert.equal(countWords('你好 world 测试'), 3)
  assert.equal(countWords('   '), 0)
})
