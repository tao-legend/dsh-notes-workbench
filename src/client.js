import MarkdownIt from 'markdown-it'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import {
  defaultKeymap, history, historyKeymap, indentLess, indentMore, redo, undo,
} from '@codemirror/commands'
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { openSearchPanel, search, searchKeymap } from '@codemirror/search'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags as highlightTags } from '@lezer/highlight'
import {
  diffChange, insertLink, toggleCodeBlock, toggleInline, toggleLinePrefix,
} from './markdown-commands.js'

window.__ModuleLoader__.load({
  id: 'dsh-notes-workbench',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useLayoutEffect, useMemo, useRef, useState } = React

    const PANEL_ID = 'dsh-notes-workbench'
    const TAB_ID = 'dsh-notes-workbench:tab'
    const NS = 'dshNotesWorkbench'
    const DRAFT_KEY = 'dsh-notes-workbench:draft-v1'
    const API_BASE = './api/dsh-notes/'

    const zh = {
      panel: '笔记',
      brand: '笔记工作台',
      backToChat: '返回对话',
      guideDescription: '在当前会话右侧打开本地笔记工作台',
      openNotes: '在右侧打开笔记（不遮挡对话）',
      refresh: '刷新',
      vaultSettings: '笔记库设置',
      searchAria: '搜索笔记',
      searchPlaceholder: '搜索标题和正文…',
      allNotes: '全部笔记',
      allTags: '全部',
      filterByTag: '按标签筛选',
      newNote: '新建笔记',
      noteCount: '共 {count} 篇',
      loading: '正在读取…',
      loadingNotes: '正在读取笔记…',
      loadingNote: '正在打开笔记…',
      errorTitle: '无法读取笔记',
      retry: '重试',
      emptyListTitle: '还没有笔记',
      emptyListDesc: '点“新建笔记”，把从对话里复制的内容粘贴进来。',
      noMatchTitle: '没有匹配的笔记',
      noMatchDesc: '换一个关键词，或清除当前的标签筛选。',
      clearFilters: '清除筛选',
      warnings: '已跳过 {count} 个文件',
      backToList: '返回列表',
      titlePlaceholder: '笔记标题',
      bodyPlaceholder: '在这里粘贴内容…\n\n支持 Markdown；代码块、表格会原样保存。图片可以直接粘贴、拖入，或用图片按钮插入。',
      save: '保存',
      saving: '保存中…',
      saved: '已保存',
      unsaved: '未保存',
      newNoteDraft: '新笔记',
      saveSuccess: '已保存到笔记库',
      titleRequired: '请填写标题',
      bodyRequired: '请填写正文',
      saveShortcut: 'Ctrl/Cmd+S 保存',
      delete: '删除',
      deleting: '删除中…',
      deleteConfirm: '确定删除这篇笔记吗？Markdown 文件和它的图片附件都会被删除。',
      deleteSuccess: '笔记已删除',
      discardDraft: '丢弃草稿',
      discardDraftConfirm: '确定丢弃这篇草稿吗？为它上传但尚未保存的图片也会被清理。',
      discardConfirm: '当前笔记有未保存的修改，确定要放弃吗？',
      reload: '重新载入',
      reloadConfirm: '重新载入会覆盖当前未保存的修改，继续吗？',
      updatedAt: '更新于 {time}',
      filenameLabel: '文件：{name}',
      tags: '标签',
      addTagPlaceholder: '添加标签，回车确认',
      addTag: '添加',
      removeTag: '移除标签 {tag}',
      imagesInNote: '图片 {count} 张',
      imageBadge: '图片 × {count}',
      imageAltDefault: '图片',
      insertImage: '插入图片',
      insertImageHint: '插入图片（也可直接粘贴或拖入）',
      imageLink: '图片链接',
      imageTools: '图片工具',
      uploading: '正在保存图片…',
      imageFormats: '支持 PNG、JPEG、GIF、WebP、BMP，单张最大 20 MB',
      imageUrlPlaceholder: '粘贴图片 URL，或 ![](…) 语法',
      imageAltPlaceholder: '图片说明（可选）',
      downloadImage: '下载到笔记库',
      insertUrl: '插入',
      cancel: '取消',
      imageUrlRequired: '请填写图片 URL',
      invalidImageUrl: '请输入有效的 http(s) 图片 URL',
      imageFormatsError: '只支持 PNG、JPEG、GIF、WebP、BMP 图片',
      dropImage: '松开鼠标，把图片存进这篇笔记',
      charCount: '{count} 个字符',
      emptyEditorTitle: '选择一篇笔记',
      emptyEditorDesc: '从左侧打开已有笔记，或新建一篇开始记录。',
      setupTitle: '先设置笔记库文件夹',
      setupDesc: '笔记会以 Markdown 文件保存在这个本地文件夹里。一篇笔记一个 .md 文件，图片放在 assets 子目录下。',
      vaultPathLabel: '笔记库绝对路径',
      pathPlaceholder: '例如 D:\\notes 或 /home/me/notes',
      chooseFolder: '选择文件夹…',
      savePath: '保存设置',
      savingPath: '保存中…',
      setupSubmit: '保存并开始',
      setupPoint1: 'Markdown + YAML front matter，VS Code 可直接打开',
      setupPoint2: '图片保存在笔记库的 assets 目录',
      setupPoint3: '笔记不调用模型，不做 AI 整理',
      setupScopeNote: '只识别本工作台创建的笔记；已有的普通 Markdown 文件不会被导入或列出。',
      localOnly: '所有笔记和图片只保存在本地，不会上传到其他服务。',
      pathRequired: '请填写笔记库路径',
      settingsTitle: '笔记库设置',
      settingsDesc: '修改笔记的存放位置。原文件夹里的笔记不会被移动。',
      busyPleaseWait: '请等待当前的保存或图片处理完成后再更改笔记库。',
      closeEditorBeforeVaultChange: '更改笔记库前，请先保存或丢弃当前笔记的未保存修改。',
      settingsSaved: '笔记库设置已更新',
      vaultMissingTitle: '无法读取笔记库',
      vaultMissingDesc: '请检查文件夹是否仍然存在，或重新设置路径。',
      pickerUnavailable: '当前环境无法打开文件夹选择器，请直接填写路径。',
      close: '关闭',
      previewImage: '图片预览',
      editorMode: '编辑模式',
      modePreview: '预览',
      modeMarkdown: 'Markdown',
      previewLabel: '笔记预览',
      previewEmptyTitle: '正文为空',
      previewEmptyDesc: '切换到 Markdown 编辑，开始记录。',
      startEditing: '编辑正文',
      moreTags: '更多标签：{tags}',
      localDraft: '本地草稿 · 未保存',
      savedAt: '已保存 {time}',
      fullscreenEnter: '全屏编辑笔记',
      fullscreenExit: '退出全屏',
      listToggleShow: '显示笔记列表',
      listToggleHide: '收起笔记列表',
      listSeparator: '调整笔记列表宽度',
      listSeparatorHint: '拖动调整宽度；双击恢复默认',
      formatTools: '格式工具栏',
      fmtBold: '加粗',
      fmtItalic: '斜体',
      fmtStrike: '删除线',
      fmtCode: '行内代码',
      fmtH1: '一级标题',
      fmtH2: '二级标题',
      fmtH3: '三级标题',
      fmtQuote: '引用',
      fmtUl: '无序列表',
      fmtOl: '有序列表',
      fmtTask: '任务列表',
      fmtCodeBlock: '代码块',
      fmtLink: '插入链接',
      fmtImage: '插入图片',
      fmtHr: '分隔线',
      fmtUndo: '撤销',
      fmtRedo: '重做',
      fmtSearch: '查找和替换',
      fmtMore: '更多格式',
      linkDialogTitle: '插入链接',
      linkLabel: '链接文字',
      linkLabelPlaceholder: '留空时使用链接地址',
      linkUrl: '链接地址',
      linkUrlPlaceholder: 'https://example.com 或 ./notes.md',
      linkUrlInvalid: '请输入有效链接（不支持 javascript: 等协议）',
      linkInsert: '插入链接',
      overwrite: '用我的版本覆盖',
      overwriteConfirm: '磁盘上的笔记已被外部修改。确定用当前编辑器里的内容覆盖它吗？外部修改将丢失。',
      retrySave: '重试保存',
    }

    const en = {
      panel: 'Notes',
      brand: 'Notes workbench',
      backToChat: 'Back to chat',
      guideDescription: 'Open the local notes workbench beside this conversation',
      openNotes: 'Open notes in the right sidebar without covering the conversation',
      refresh: 'Refresh',
      vaultSettings: 'Notes folder',
      searchAria: 'Search notes',
      searchPlaceholder: 'Search titles and body…',
      allNotes: 'All notes',
      allTags: 'All',
      filterByTag: 'Filter by tag',
      newNote: 'New note',
      noteCount: '{count} notes total',
      loading: 'Loading…',
      loadingNotes: 'Loading notes…',
      loadingNote: 'Opening note…',
      errorTitle: 'Could not load notes',
      retry: 'Try again',
      emptyListTitle: 'No notes yet',
      emptyListDesc: 'Select “New note” and paste in what you copied from a conversation.',
      noMatchTitle: 'No matching notes',
      noMatchDesc: 'Try another keyword or clear the current tag filter.',
      clearFilters: 'Clear filters',
      warnings: '{count} files skipped',
      backToList: 'Back to list',
      titlePlaceholder: 'Note title',
      bodyPlaceholder: 'Paste your content here…\n\nMarkdown is supported; code blocks and tables are kept as-is. Images can be pasted, dropped, or inserted with the image button above.',
      save: 'Save',
      saving: 'Saving…',
      saved: 'Saved',
      unsaved: 'Unsaved',
      newNoteDraft: 'New note',
      saveSuccess: 'Saved to the notes folder',
      titleRequired: 'Enter a title',
      bodyRequired: 'Enter some content',
      saveShortcut: 'Ctrl/Cmd+S to save',
      delete: 'Delete',
      deleting: 'Deleting…',
      deleteConfirm: 'Delete this note? Its Markdown file and image attachments will be removed.',
      deleteSuccess: 'Note deleted',
      discardDraft: 'Discard draft',
      discardDraftConfirm: 'Discard this draft? Images uploaded for it but not saved will also be removed.',
      discardConfirm: 'This note has unsaved changes. Discard them?',
      reload: 'Reload',
      reloadConfirm: 'Reloading will overwrite your unsaved changes. Continue?',
      updatedAt: 'Updated {time}',
      filenameLabel: 'File: {name}',
      tags: 'Tags',
      addTagPlaceholder: 'Add a tag, press Enter',
      addTag: 'Add',
      removeTag: 'Remove tag {tag}',
      imagesInNote: 'Images: {count}',
      imageBadge: 'Images × {count}',
      imageAltDefault: 'Image',
      insertImage: 'Insert image',
      insertImageHint: 'Insert image (paste or drop also works)',
      imageLink: 'Image URL',
      imageTools: 'Image tools',
      uploading: 'Saving image…',
      imageFormats: 'PNG, JPEG, GIF, WebP, or BMP; up to 20 MB each',
      imageUrlPlaceholder: 'Image URL or ![](…) syntax',
      imageAltPlaceholder: 'Alt text (optional)',
      downloadImage: 'Download into notes folder',
      insertUrl: 'Insert',
      cancel: 'Cancel',
      imageUrlRequired: 'Enter an image URL',
      invalidImageUrl: 'Enter a valid http(s) image URL',
      imageFormatsError: 'Only PNG, JPEG, GIF, WebP, and BMP images are supported',
      dropImage: 'Drop to save the image into this note',
      charCount: '{count} characters',
      emptyEditorTitle: 'Select a note',
      emptyEditorDesc: 'Open an existing note from the left, or create a new one to start.',
      setupTitle: 'Choose a notes folder first',
      setupDesc: 'Notes are saved as Markdown files in this local folder: one .md file per note, with images under an assets directory.',
      vaultPathLabel: 'Absolute path to the notes folder',
      pathPlaceholder: 'For example D:\\notes or /home/me/notes',
      chooseFolder: 'Choose folder…',
      savePath: 'Save setting',
      savingPath: 'Saving…',
      setupSubmit: 'Save and start',
      setupPoint1: 'Markdown + YAML front matter, directly usable in VS Code',
      setupPoint2: 'Images are kept under the notes folder’s assets directory',
      setupPoint3: 'No model calls and no AI rewriting',
      setupScopeNote: 'Only notes created by this workbench are managed. Existing plain Markdown files are not imported or listed.',
      localOnly: 'All notes and images stay on this machine. Nothing is uploaded to another service.',
      pathRequired: 'Enter a folder path',
      settingsTitle: 'Notes folder settings',
      settingsDesc: 'Choose where notes are stored. Existing notes in the previous folder are not moved.',
      busyPleaseWait: 'Wait for the current save or image work to finish before changing the notes folder.',
      closeEditorBeforeVaultChange: 'Save or discard the unsaved changes in the open note before changing the notes folder.',
      settingsSaved: 'Notes folder updated',
      vaultMissingTitle: 'Cannot read the notes folder',
      vaultMissingDesc: 'Check that the folder still exists, or choose another path.',
      pickerUnavailable: 'The folder picker is unavailable here. Enter the path directly.',
      close: 'Close',
      previewImage: 'Image preview',
      editorMode: 'Editor mode',
      modePreview: 'Preview',
      modeMarkdown: 'Markdown',
      previewLabel: 'Note preview',
      previewEmptyTitle: 'No content yet',
      previewEmptyDesc: 'Switch to Markdown to start writing.',
      startEditing: 'Edit content',
      moreTags: 'More tags: {tags}',
      localDraft: 'Local draft · not saved',
      savedAt: 'Saved {time}',
      fullscreenEnter: 'Expand notes to full screen',
      fullscreenExit: 'Exit full screen',
      listToggleShow: 'Show note list',
      listToggleHide: 'Hide note list',
      listSeparator: 'Resize the note list',
      listSeparatorHint: 'Drag to resize; double-click to reset',
      formatTools: 'Formatting toolbar',
      fmtBold: 'Bold',
      fmtItalic: 'Italic',
      fmtStrike: 'Strikethrough',
      fmtCode: 'Inline code',
      fmtH1: 'Heading 1',
      fmtH2: 'Heading 2',
      fmtH3: 'Heading 3',
      fmtQuote: 'Quote',
      fmtUl: 'Bulleted list',
      fmtOl: 'Numbered list',
      fmtTask: 'Task list',
      fmtCodeBlock: 'Code block',
      fmtLink: 'Insert link',
      fmtImage: 'Insert image',
      fmtHr: 'Horizontal rule',
      fmtUndo: 'Undo',
      fmtRedo: 'Redo',
      fmtSearch: 'Find and replace',
      fmtMore: 'More formatting',
      linkDialogTitle: 'Insert link',
      linkLabel: 'Link text',
      linkLabelPlaceholder: 'Uses the URL when empty',
      linkUrl: 'Link URL',
      linkUrlPlaceholder: 'https://example.com or ./notes.md',
      linkUrlInvalid: 'Enter a valid link (javascript: and similar schemes are not allowed)',
      linkInsert: 'Insert link',
      overwrite: 'Overwrite with mine',
      overwriteConfirm: 'This note was changed outside the editor. Overwrite the file on disk with the current editor content? The external changes will be lost.',
      retrySave: 'Retry save',
    }

    const CSS = `
.dn-root {
  --dn-border: var(--dsw-alias-border-l1);
  --dn-border-strong: var(--dsw-alias-border-l2);
  --dn-bg: var(--dsw-alias-bg-base);
  --dn-surface: var(--dsw-alias-bg-layer-1);
  --dn-surface-2: var(--dsw-alias-bg-layer-2);
  --dn-text: var(--dsw-alias-label-primary);
  --dn-muted: var(--dsw-alias-label-secondary);
  --dn-accent: var(--dsw-alias-brand-primary);
  --dn-error: var(--dsw-alias-state-error-primary);
  --dn-success: var(--dsw-alias-state-success-primary);
  --dn-warn: var(--dsw-alias-state-warn-primary);
  --dn-syn-keyword: color-mix(in srgb, var(--dn-accent) 70%, var(--dn-text));
  --dn-syn-string: var(--dn-success);
  --dn-syn-number: var(--dn-warn);
  --dn-syn-comment: var(--dn-muted);
  position: relative;
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--dn-bg);
  color: var(--dn-text);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
  font-size: 13px;
  line-height: 1.5;
}
.dn-root *, .dn-root *::before, .dn-root *::after { box-sizing: border-box; }
.dn-root button, .dn-root input, .dn-root textarea { font: inherit; }
.dn-root button { color: inherit; }
.dn-root button:focus-visible, .dn-root a:focus-visible, .dn-root input:focus-visible, .dn-root textarea:focus-visible {
  outline: 2px solid var(--dn-accent);
  outline-offset: 2px;
}
.dn-topbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 10px;
  min-height: 34px;
  border-bottom: 1px solid var(--dn-border);
  background: var(--dn-bg);
}
.dn-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-right: 4px;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.01em;
  white-space: nowrap;
}
.dn-brand svg { color: var(--dn-accent); }
.dn-vault {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 42%;
  overflow: hidden;
  color: var(--dn-muted);
  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
  font-size: 11px;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.dn-topbar-spacer { flex: 1 1 auto; }
.dn-content { flex: 1 1 auto; min-height: 0; display: flex; }
.dn-content > * { flex: 1 1 auto; min-width: 0; }
.dn-main {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
}
.dn-side {
  flex: 0 0 auto;
  width: 260px;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--dn-surface);
}
.dn-side.dn-side-compact { width: 200px; }
.dn-resizer {
  flex: 0 0 5px;
  position: relative;
  cursor: col-resize;
  touch-action: none;
  outline: none;
  background: transparent;
}
.dn-resizer::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 2px;
  width: 1px;
  background: var(--dn-border);
  transition: background-color 0.12s ease, width 0.12s ease, left 0.12s ease;
}
.dn-resizer:hover::before,
.dn-resizer:focus-visible::before,
.dn-resizer.dn-resizing::before {
  left: 1.5px;
  width: 2px;
  background: var(--dn-accent);
}
.dn-resizer:focus-visible { box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--dn-accent) 45%, transparent); }
.dn-topbar-left { display: flex; align-items: center; gap: 2px; min-width: 0; }
.dn-topbar-btn-text { font-size: 11px; color: var(--dn-muted); white-space: nowrap; }
.dn-side-head {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 14px 8px;
}
.dn-side-title-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}
.dn-side-title { margin: 0; font-size: 13px; font-weight: 650; }
.dn-count { color: var(--dn-muted); font-size: 11px; white-space: nowrap; }
.dn-search-input, .dn-input {
  width: 100%;
  border: 1px solid var(--dn-border);
  border-radius: 8px;
  padding: 7px 10px;
  background: var(--dn-bg);
  color: var(--dn-text);
  outline: none;
}
.dn-search-input::placeholder, .dn-input::placeholder, .dn-title::placeholder, .dn-body::placeholder, .dn-tag-input::placeholder {
  color: var(--dn-muted);
  opacity: 0.8;
}
.dn-search-input:focus, .dn-input:focus, .dn-title:focus, .dn-body:focus, .dn-tag-input:focus {
  border-color: var(--dn-accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dn-accent) 18%, transparent);
}
.dn-filter-row {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 5px;
  overflow-x: auto;
  overflow-y: hidden;
  padding-bottom: 2px;
  scrollbar-width: thin;
}
.dn-filter-chip {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  border: 1px solid var(--dn-border);
  border-radius: 999px;
  padding: 2px 8px;
  background: transparent;
  color: var(--dn-muted);
  font-size: 11px;
  line-height: 1.55;
  cursor: pointer;
  white-space: nowrap;
  flex: 0 0 auto;
}
.dn-filter-chip:hover { background: color-mix(in srgb, var(--dn-text) 6%, transparent); color: var(--dn-text); }
.dn-filter-chip.dn-active {
  border-color: color-mix(in srgb, var(--dn-accent) 55%, var(--dn-border));
  background: color-mix(in srgb, var(--dn-accent) 12%, transparent);
  color: var(--dn-text);
}
.dn-filter-count { opacity: 0.8; font-size: 11px; }
.dn-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px solid var(--dn-border);
  border-radius: 7px;
  padding: 5px 10px;
  background: var(--dn-surface);
  color: var(--dn-text);
  font-size: 12px;
  line-height: 1.45;
  white-space: nowrap;
  cursor: pointer;
}
.dn-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--dn-text) 7%, var(--dn-surface)); }
.dn-btn:disabled { cursor: default; opacity: 0.5; }
.dn-btn-primary {
  border-color: color-mix(in srgb, var(--dn-accent) 55%, var(--dn-border));
  background: color-mix(in srgb, var(--dn-accent) 16%, var(--dn-surface));
  color: var(--dn-text);
  font-weight: 600;
}
.dn-btn-primary:hover:not(:disabled) { background: color-mix(in srgb, var(--dn-accent) 24%, var(--dn-surface)); }
.dn-btn-ghost { border-color: transparent; background: transparent; color: var(--dn-muted); }
.dn-btn-ghost:hover:not(:disabled) { color: var(--dn-text); background: color-mix(in srgb, var(--dn-text) 7%, transparent); }
.dn-btn-danger { color: var(--dn-error); border-color: color-mix(in srgb, var(--dn-error) 30%, var(--dn-border)); background: transparent; }
.dn-btn-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dn-error) 9%, transparent); }
.dn-new-btn { width: 100%; padding: 7px 10px; }
.dn-notes { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 4px 8px 14px; }
.dn-note-item {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-bottom: 3px;
  padding: 9px 10px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--dn-text);
  text-align: left;
  cursor: pointer;
}
.dn-note-item:hover:not(:disabled) { background: color-mix(in srgb, var(--dn-text) 5%, transparent); }
.dn-note-item.dn-selected {
  border-color: color-mix(in srgb, var(--dn-accent) 28%, transparent);
  background: color-mix(in srgb, var(--dn-accent) 10%, transparent);
}
.dn-note-item:disabled { cursor: default; }
.dn-note-title { font-weight: 600; line-height: 1.45; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dn-note-excerpt {
  color: var(--dn-muted);
  font-size: 12px;
  line-height: 1.5;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow-wrap: anywhere;
}
.dn-note-meta { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; color: var(--dn-muted); font-size: 11px; }
.dn-mini-tag {
  display: inline-block;
  border-radius: 999px;
  padding: 0 6px;
  background: color-mix(in srgb, var(--dn-accent) 9%, transparent);
  color: var(--dn-accent);
  font-size: 11px;
  line-height: 1.6;
}
.dn-list-empty { padding: 26px 16px; color: var(--dn-muted); text-align: center; font-size: 12px; line-height: 1.65; }
.dn-list-empty strong { display: block; margin-bottom: 4px; color: var(--dn-text); font-size: 13px; }
.dn-list-empty .dn-btn { margin-top: 8px; }
.dn-warning { margin: 8px 10px 0; color: var(--dn-warn); font-size: 12px; max-height: 160px; overflow: auto; }
.dn-warning summary { cursor: pointer; }
.dn-warning ul { margin: 4px 0 0; padding-left: 18px; line-height: 1.6; overflow-wrap: anywhere; }
.dn-spinner {
  display: inline-block;
  width: 12px;
  height: 12px;
  border: 2px solid color-mix(in srgb, var(--dn-muted) 35%, transparent);
  border-top-color: var(--dn-accent);
  border-radius: 50%;
  animation: dn-spin 0.8s linear infinite;
  vertical-align: -2px;
}
@keyframes dn-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .dn-spinner { animation: none; } }
.dn-editor-area { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.dn-editor-inner {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  max-width: 1080px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 14px 24px 0;
  overflow: hidden;
}
.dn-editor-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; flex: 0 0 auto; min-height: 30px; }
.dn-editor-head-spacer { flex: 1 1 auto; }
.dn-back-list { display: inline-flex; }
.dn-title {
  flex: 0 0 auto;
  width: 100%;
  margin: 4px 0 0;
  padding: 2px 0;
  border: none;
  border-radius: 0;
  background: transparent;
  color: var(--dn-text);
  font-size: 23px;
  font-weight: 650;
  line-height: 1.3;
  outline: none;
}
.dn-title:focus { box-shadow: none; }
.dn-meta {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 10px;
  min-height: 22px;
  margin: 2px 0 8px;
  color: var(--dn-muted);
  font-size: 11px;
}
.dn-status-dirty { color: var(--dn-warn); font-weight: 600; }
.dn-status-saved { color: var(--dn-success); }
.dn-status-saving { color: var(--dn-muted); }
.dn-side-title-right { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; }
.dn-side-collapse { width: 24px; height: 24px; }
.dn-filename { font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; }
.dn-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 7px 10px;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.55;
}
.dn-banner-error {
  margin-bottom: 8px;
  border: 1px solid color-mix(in srgb, var(--dn-error) 35%, transparent);
  background: color-mix(in srgb, var(--dn-error) 9%, transparent);
  color: var(--dn-error);
}
.dn-banner .dn-btn { margin-left: auto; }
.dn-banner .dn-btn + .dn-btn { margin-left: 0; }
.dn-tag-row {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  margin-bottom: 10px;
}
.dn-tag-label { margin-right: 2px; color: var(--dn-muted); font-size: 12px; }
.dn-tag-chip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  border: 1px solid color-mix(in srgb, var(--dn-accent) 22%, var(--dn-border));
  border-radius: 999px;
  padding: 1px 3px 1px 8px;
  background: color-mix(in srgb, var(--dn-accent) 7%, transparent);
  color: var(--dn-text);
  font-size: 12px;
  line-height: 1.5;
}
.dn-chip-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--dn-muted);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}
.dn-chip-remove:hover { background: color-mix(in srgb, var(--dn-text) 10%, transparent); color: var(--dn-text); }
.dn-tag-input-wrap { display: inline-flex; align-items: center; gap: 2px; min-width: 150px; flex: 0 1 auto; }
.dn-tag-input {
  width: 160px;
  max-width: 100%;
  padding: 3px 4px;
  border: none;
  border-bottom: 1px dashed var(--dn-border);
  border-radius: 0;
  background: transparent;
  color: var(--dn-text);
  font-size: 12px;
  outline: none;
}
.dn-tag-input:focus { border-bottom-color: var(--dn-accent); box-shadow: none; }
.dn-toolbar {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 0;
  border-top: 1px solid var(--dn-border);
  border-bottom: 1px solid var(--dn-border);
}
.dn-toolbar-hint { margin-left: auto; color: var(--dn-muted); font-size: 11px; }
.dn-uploading { display: inline-flex; gap: 5px; align-items: center; color: var(--dn-muted); font-size: 11px; }
.dn-url-form {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 0;
  border-bottom: 1px solid var(--dn-border);
}
.dn-url-input { flex: 1 1 220px; min-width: 140px; }
.dn-alt-input { flex: 0 1 150px; min-width: 100px; }
.dn-check { display: inline-flex; align-items: center; gap: 4px; color: var(--dn-muted); font-size: 11px; white-space: nowrap; }
.dn-check input { margin: 0; accent-color: var(--dn-accent); }
.dn-gallery { flex: 0 0 auto; padding: 8px 0 0; min-width: 0; }
.dn-gallery-title { margin-bottom: 4px; color: var(--dn-muted); font-size: 11px; }
.dn-gallery-row { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 4px; }
.dn-thumb {
  flex: 0 0 auto;
  width: 72px;
  height: 58px;
  padding: 0;
  border: 1px solid var(--dn-border);
  border-radius: 6px;
  overflow: hidden;
  background: var(--dn-surface-2);
  cursor: pointer;
}
.dn-thumb:hover { border-color: var(--dn-accent); }
.dn-thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
.dn-body {
  flex: 1 1 auto;
  min-height: 160px;
  width: 100%;
  margin: 0;
  padding: 10px 2px 14px;
  border: none;
  border-radius: 0;
  resize: none;
  background: transparent;
  color: var(--dn-text);
  font-family: ui-monospace, "Cascadia Mono", SFMono-Regular, Consolas, "Microsoft YaHei", monospace;
  font-size: 13px;
  line-height: 1.7;
  outline: none;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  tab-size: 2;
}
.dn-body:focus { border-color: transparent; box-shadow: none; outline: none; }
.dn-body[readonly] { opacity: 0.78; }
.dn-cm {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  display: flex;
  overflow: hidden;
}
.dn-cm .cm-editor {
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: transparent;
  color: var(--dn-text);
  font-family: ui-monospace, "Cascadia Mono", SFMono-Regular, Consolas, "Microsoft YaHei", monospace;
  font-size: 13px;
  line-height: 1.7;
  outline: none;
}
.dn-cm .cm-editor.cm-focused { outline: none; }
.dn-cm .cm-scroller {
  overflow: auto;
  font-family: inherit;
  line-height: inherit;
  padding: 2px 0 14px;
  scrollbar-width: thin;
}
.dn-cm .cm-content { padding: 8px 2px; caret-color: var(--dn-text); }
.dn-cm .cm-line { padding: 0; }
.dn-cm .cm-placeholder { color: var(--dn-muted); opacity: 0.8; }
.dn-cm .cm-content ::selection { background: color-mix(in srgb, var(--dn-accent) 24%, transparent); }
.dn-cm .cm-editor .cm-selectionBackground,
.dn-cm .cm-editor.cm-focused .cm-selectionBackground,
.dn-cm .cm-editor .cm-selectionBackground.cm-selectionBackground {
  background: color-mix(in srgb, var(--dn-accent) 24%, transparent) !important;
}
.dn-cm .cm-cursor, .dn-cm .cm-dropCursor { border-left-color: var(--dn-text); border-left-width: 1.5px; }
.dn-cm .cm-panels { background: var(--dn-surface); color: var(--dn-text); border-color: var(--dn-border); }
.dn-cm .cm-panels.cm-panels-top { border-bottom: 1px solid var(--dn-border); }
.dn-cm .cm-panel.cm-search { padding: 6px 4px; font: inherit; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.dn-cm .cm-panel.cm-search label { display: inline-flex; align-items: center; gap: 3px; margin: 0 2px; color: var(--dn-muted); font-size: 11px; }
.dn-cm .cm-panel.cm-search .cm-textfield {
  min-width: 90px;
  padding: 3px 6px;
  border: 1px solid var(--dn-border);
  border-radius: 5px;
  background: var(--dn-bg);
  color: var(--dn-text);
  font: inherit;
  font-size: 12px;
  outline: none;
}
.dn-cm .cm-panel.cm-search .cm-textfield:focus { border-color: var(--dn-accent); }
.dn-cm .cm-panel.cm-search .cm-button {
  padding: 3px 8px;
  border: 1px solid var(--dn-border);
  border-radius: 5px;
  background: var(--dn-surface-2);
  background-image: none;
  color: var(--dn-text);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.dn-cm .cm-panel.cm-search .cm-button:hover { background: color-mix(in srgb, var(--dn-text) 8%, var(--dn-surface-2)); }
.dn-cm .cm-panel.cm-search [name="close"] { color: var(--dn-muted); cursor: pointer; font-size: 15px; padding: 2px 6px; }
.dn-cm .cm-searchMatch { background: color-mix(in srgb, var(--dn-warn) 35%, transparent); }
.dn-cm .cm-searchMatch.cm-searchMatch-selected { background: color-mix(in srgb, var(--dn-accent) 45%, transparent); }
.dn-format-bar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 2px;
  flex-wrap: nowrap;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 5px 0 6px;
  border-bottom: 1px solid var(--dn-border);
  scrollbar-width: none;
}
.dn-format-bar::-webkit-scrollbar { display: none; }
.dn-fmt-group { display: inline-flex; align-items: center; gap: 1px; flex: 0 0 auto; }
.dn-fmt-sep { flex: 0 0 auto; width: 1px; height: 16px; margin: 0 4px; background: var(--dn-border); }
.dn-fmt-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 26px;
  height: 26px;
  padding: 0 5px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  color: var(--dn-muted);
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
}
.dn-fmt-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--dn-text) 7%, transparent); color: var(--dn-text); }
.dn-fmt-btn:disabled { opacity: 0.4; cursor: default; }
.dn-fmt-btn.dn-fmt-strong { font-weight: 700; }
.dn-fmt-btn.dn-fmt-em { font-style: italic; font-family: Georgia, "Times New Roman", serif; }
.dn-fmt-btn.dn-fmt-strike { text-decoration: line-through; }
.dn-fmt-btn.dn-fmt-mono { font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; font-size: 11px; }
.dn-fmt-btn.dn-fmt-hidden { display: none; }
.dn-editor-footer {
  flex: 0 0 auto;
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 24px 9px;
  border-top: 1px solid var(--dn-border);
  color: var(--dn-muted);
  font-size: 11px;
}
.dn-center { flex: 1 1 auto; min-height: 0; overflow: auto; display: flex; align-items: center; justify-content: center; padding: 24px; }
.dn-centered-message { color: var(--dn-muted); font-size: 13px; text-align: center; line-height: 1.6; }
.dn-centered-message .dn-btn { margin-top: 12px; }
.dn-empty-editor { flex-direction: column; gap: 5px; text-align: center; }
.dn-empty-editor h2 { margin: 0; font-size: 16px; font-weight: 600; }
.dn-empty-editor p { margin: 0; color: var(--dn-muted); max-width: 360px; }
.dn-empty-editor .dn-btn { margin-top: 10px; }
.dn-onboarding { width: 100%; max-width: 620px; padding: 26px 28px; border: 1px solid var(--dn-border); border-radius: 14px; background: var(--dn-surface); }
.dn-onboarding-icon { display: inline-flex; align-items: center; justify-content: center; width: 46px; height: 46px; margin-bottom: 12px; border-radius: 12px; background: color-mix(in srgb, var(--dn-accent) 10%, transparent); color: var(--dn-accent); }
.dn-onboarding h2 { margin: 0 0 6px; font-size: 17px; font-weight: 650; }
.dn-onboarding p { margin: 0; color: var(--dn-muted); line-height: 1.65; }
.dn-form { display: flex; flex-direction: column; gap: 8px; margin-top: 18px; }
.dn-label { font-size: 12px; font-weight: 600; }
.dn-path-row { display: flex; align-items: stretch; gap: 6px; }
.dn-path-row .dn-input { flex: 1 1 auto; min-width: 0; }
.dn-form-actions { display: flex; justify-content: flex-end; margin-top: 4px; }
.dn-points { margin: 18px 0 0; padding: 14px 0 0 18px; border-top: 1px solid var(--dn-border); color: var(--dn-muted); font-size: 12px; line-height: 1.9; }
.dn-hint { margin-top: 12px; font-size: 11px; }
.dn-vault-missing-path { margin-top: 10px; padding: 7px 10px; border-radius: 6px; background: var(--dn-surface-2); color: var(--dn-muted); font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; font-size: 11px; overflow-wrap: anywhere; }
.dn-modal-backdrop {
  position: absolute;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: color-mix(in srgb, var(--dn-bg) 72%, transparent);
}
.dn-modal {
  width: min(560px, 100%);
  max-height: 100%;
  overflow: auto;
  padding: 22px 24px;
  border: 1px solid var(--dn-border-strong);
  border-radius: 14px;
  background: var(--dsw-alias-bg-overlay);
  color: var(--dn-text);
}
.dn-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 6px; }
.dn-modal h2 { margin: 0; font-size: 16px; font-weight: 650; }
.dn-modal-actions { display: flex; justify-content: flex-end; gap: 6px; margin-top: 16px; }
.dn-image-preview {
  max-width: min(920px, 100%);
  max-height: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--dn-border-strong);
  border-radius: 12px;
  background: var(--dsw-alias-bg-overlay);
}
.dn-image-preview-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; color: var(--dn-muted); font-size: 12px; }
.dn-image-preview img { display: block; max-width: 100%; max-height: calc(100vh - 150px); margin: 0 auto; object-fit: contain; border-radius: 6px; }
.dn-toast {
  position: absolute;
  left: 50%;
  bottom: 20px;
  z-index: 1100;
  transform: translateX(-50%);
  max-width: min(560px, calc(100% - 32px));
  padding: 7px 14px;
  border: 1px solid var(--dn-border-strong);
  border-radius: 999px;
  background: var(--dsw-alias-bg-overlay);
  color: var(--dn-text);
  font-size: 12px;
  pointer-events: none;
}
.dn-toast.dn-toast-error {
  color: var(--dn-error);
  border-color: color-mix(in srgb, var(--dn-error) 35%, var(--dn-border));
  border-radius: 12px;
  pointer-events: auto;
  cursor: pointer;
}
.dn-drop-overlay {
  position: absolute;
  inset: 8px 16px 8px;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 2px dashed var(--dn-accent);
  border-radius: 12px;
  background: color-mix(in srgb, var(--dn-accent) 12%, var(--dn-bg));
  color: var(--dn-text);
  font-size: 14px;
  font-weight: 600;
  pointer-events: none;
}
.dn-grow { flex: 1 1 auto; min-width: 0; }
.dn-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.dn-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--dn-muted);
  cursor: pointer;
}
.dn-icon-btn:hover:not(:disabled) {
  background: color-mix(in srgb, var(--dn-text) 7%, transparent);
  color: var(--dn-text);
}
.dn-icon-btn:disabled { opacity: 0.45; cursor: default; }
.dn-mode-switch {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  padding: 1px;
  border: 1px solid var(--dn-border);
  border-radius: 6px;
  background: var(--dn-surface);
}
.dn-mode-btn {
  border: none;
  border-radius: 4px;
  padding: 3px 7px;
  background: transparent;
  color: var(--dn-muted);
  font-size: 11.5px;
  line-height: 1.5;
  white-space: nowrap;
  cursor: pointer;
}
.dn-mode-btn:hover:not(:disabled) { color: var(--dn-text); }
.dn-mode-btn.dn-active {
  background: color-mix(in srgb, var(--dn-accent) 15%, transparent);
  color: var(--dn-text);
  font-weight: 600;
}
.dn-mode-btn:disabled { opacity: 0.5; cursor: default; }
.dn-tag-more {
  border: 1px dashed var(--dn-border-strong);
  background: transparent;
  color: var(--dn-muted);
}
.dn-preview {
  flex: 1 1 auto;
  min-height: 160px;
  overflow: auto;
  padding: 10px 2px 18px;
  outline: none;
}
.dn-preview:focus-visible {
  outline: 2px solid var(--dn-accent);
  outline-offset: -2px;
  border-radius: 6px;
}
.dn-markdown-body {
  color: var(--dn-text);
  font-size: 14px;
  line-height: 1.75;
  overflow-wrap: anywhere;
}
.dn-markdown-body > :first-child { margin-top: 0; }
.dn-markdown-body h1, .dn-markdown-body h2, .dn-markdown-body h3,
.dn-markdown-body h4, .dn-markdown-body h5, .dn-markdown-body h6 {
  margin: 1.15em 0 0.45em;
  line-height: 1.35;
  font-weight: 650;
}
.dn-markdown-body h1 { font-size: 1.6em; }
.dn-markdown-body h2 { font-size: 1.35em; }
.dn-markdown-body h3 { font-size: 1.18em; }
.dn-markdown-body h4 { font-size: 1.05em; }
.dn-markdown-body p { margin: 0.65em 0; }
.dn-markdown-body a {
  color: var(--dn-accent);
  text-decoration: underline;
  text-underline-offset: 2px;
}
.dn-markdown-body ul, .dn-markdown-body ol { margin: 0.65em 0; padding-left: 1.5em; }
.dn-markdown-body li { margin: 0.2em 0; }
.dn-markdown-body blockquote {
  margin: 0.8em 0;
  padding: 2px 0 2px 12px;
  border-left: 3px solid var(--dn-border-strong);
  color: var(--dn-muted);
}
.dn-markdown-body code {
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--dn-surface-2);
  font-family: ui-monospace, "Cascadia Mono", Consolas, "Microsoft YaHei", monospace;
  font-size: 0.9em;
}
.dn-markdown-body pre {
  margin: 0.9em 0;
  padding: 12px;
  overflow-x: auto;
  border: 1px solid var(--dn-border);
  border-radius: 8px;
  background: var(--dn-surface);
  line-height: 1.55;
}
.dn-markdown-body pre code {
  padding: 0;
  border-radius: 0;
  background: transparent;
  font-size: 12px;
  white-space: pre;
}
.dn-markdown-body table {
  display: block;
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  border-collapse: collapse;
  margin: 0.9em 0;
  font-size: 12.5px;
}
.dn-markdown-body th, .dn-markdown-body td {
  padding: 6px 8px;
  border: 1px solid var(--dn-border);
  text-align: left;
  vertical-align: top;
}
.dn-markdown-body th { background: var(--dn-surface); font-weight: 600; }
.dn-markdown-body img {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 10px auto;
  border-radius: 8px;
  cursor: zoom-in;
}
.dn-markdown-body hr { border: none; border-top: 1px solid var(--dn-border); margin: 1.2em 0; }
.dn-preview-missing-image {
  display: inline-block;
  padding: 2px 6px;
  border: 1px dashed var(--dn-border-strong);
  border-radius: 4px;
  color: var(--dn-muted);
  font-size: 12px;
}
.dn-preview-empty {
  min-height: 220px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px;
  color: var(--dn-muted);
  text-align: center;
}
.dn-preview-empty strong { color: var(--dn-text); font-size: 14px; }
.dn-preview-empty .dn-onboarding-icon { margin-bottom: 0; }
.dn-back-list { display: none; }
.dn-root.dn-single-pane .dn-back-list { display: inline-flex; }
.dn-root.dn-single-pane .dn-side { flex: 1 1 auto; width: 100%; }
.dn-root.dn-single-pane.dn-has-editor .dn-side { display: none; }
.dn-root.dn-single-pane:not(.dn-has-editor) .dn-editor-area { display: none; }
.dn-root.dn-single-pane .dn-resizer { display: none; }
.dn-root.dn-side-collapsed .dn-side { display: none; }
.dn-root.dn-side-collapsed .dn-resizer { display: none; }
.dn-root.dn-fullscreen .dn-editor-inner { max-width: 1120px; }
.dn-root.dn-fullscreen .dn-side { background: var(--dn-bg); }
@container (max-width: 560px) {
  .dn-root .dn-vault { display: none; }
  .dn-format-bar { flex-wrap: wrap; overflow-x: visible; row-gap: 2px; }
  .dn-editor-head { gap: 4px; }
  .dn-editor-head .dn-btn { padding: 4px 8px; }
  .dn-editor-head .dn-icon-btn { width: 26px; height: 26px; }
  .dn-mode-btn { padding: 3px 6px; }
  .dn-editor-inner { padding: 12px 12px 0; }
  .dn-editor-footer { padding-inline: 14px; }
  .dn-toolbar-hint { display: none; }
  .dn-title { font-size: 20px; }
  .dn-topbar { padding-inline: 8px; }
  .dn-onboarding { padding: 20px; }
  .dn-note-excerpt { -webkit-line-clamp: 1; }
  .dn-fmt-btn { min-width: 24px; padding: 0 4px; }
}
@container (max-width: 480px) {
  .dn-modal-backdrop { padding: 12px; }
  .dn-onboarding { padding: 18px; }
  .dn-path-row { flex-wrap: wrap; }
}
`

    function tr(t, key, params) {
      let text = t(key)
      if (params) {
        for (const name of Object.keys(params)) {
          text = text.split(`{${name}}`).join(String(params[name]))
        }
      }
      return text
    }

    class UiApiError extends Error {
      constructor(message, code = 'request-failed', status = 0) {
        super(message)
        this.name = 'UiApiError'
        this.code = code
        this.status = status
      }
    }

    async function apiRequest(suffix, options) {
      let response
      try {
        response = await fetch(`${API_BASE}${suffix}`, options)
      } catch (error) {
        throw new UiApiError(`无法连接笔记服务：${error instanceof Error ? error.message : String(error)}`, 'network')
      }
      let body = null
      try {
        body = await response.json()
      } catch {
        // The status below carries the failure when the body is not JSON.
      }
      if (!response.ok || !body || body.ok !== true) {
        throw new UiApiError(
          body && body.error && body.error.message
            ? body.error.message
            : `请求失败（HTTP ${response.status}）`,
          body && body.error && body.error.code ? body.error.code : 'http-error',
          response.status,
        )
      }
      return body
    }

    function jsonOptions(body) {
      return {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }
    }

    const API = {
      async overview(q, tag) {
        const params = new URLSearchParams()
        if (q) params.set('q', q)
        if (tag) params.set('tag', tag)
        const search = params.toString()
        return apiRequest(`overview${search ? `?${search}` : ''}`, { cache: 'no-store' })
      },
      async setVault(vaultPath) {
        return apiRequest('settings', jsonOptions({ vaultPath }))
      },
      async draftId() {
        return apiRequest('draft-id', { method: 'POST' })
      },
      async getNote(id) {
        return apiRequest(`note?id=${encodeURIComponent(id)}`, { cache: 'no-store' })
      },
      async saveNote(payload) {
        return apiRequest('save', jsonOptions(payload))
      },
      async deleteNote(id) {
        return apiRequest('delete', jsonOptions({ id }))
      },
      async discardDraft(id) {
        return apiRequest('discard-draft', jsonOptions({ id }))
      },
      async uploadImage(noteId, file) {
        const params = new URLSearchParams({ noteId, name: file.name || 'image' })
        return apiRequest(`upload-image?${params.toString()}`, {
          method: 'POST',
          headers: { 'content-type': file.type || 'application/octet-stream' },
          body: file,
        })
      },
      async importImage(noteId, url, alt, signal) {
        const options = jsonOptions({ noteId, url, alt })
        if (signal) options.signal = signal
        return apiRequest('import-image', options)
      },
    }

    function assetSrc(noteId, filename) {
      return `./api/dsh-notes/asset?noteId=${encodeURIComponent(noteId)}&file=${encodeURIComponent(filename)}`
    }

    function snapshotOf(editor) {
      return {
        title: editor.title || '',
        body: editor.body || '',
        tags: Array.isArray(editor.tags) ? [...editor.tags] : [],
      }
    }

    function sameTags(a, b) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
      for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false
      return true
    }

    function snapshotMatches(editor, baseline) {
      if (!editor || !baseline) return true
      return editor.title === baseline.title
        && editor.body === baseline.body
        && sameTags(editor.tags, baseline.tags)
    }

    function cleanTag(value) {
      return String(value ?? '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim().replace(/^#+/, '').trim()
    }

    function mergeTag(tags, raw, knownTags) {
      const tag = cleanTag(raw)
      if (!tag) return tags
      const lower = tag.toLocaleLowerCase()
      if (tags.some((item) => item.toLocaleLowerCase() === lower)) return tags
      const known = (knownTags || []).find((item) => item.toLocaleLowerCase() === lower)
      return [...tags, known || tag]
    }

    function formatStamp(iso) {
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return ''
      try {
        return new Intl.DateTimeFormat(undefined, {
          month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
        }).format(date)
      } catch {
        return date.toLocaleString()
      }
    }

    function cleanAlt(value, fallback = '') {
      const text = String(value ?? '').replace(/[\r\n]+/g, ' ').replace(/[\[\]]/g, ' ').replace(/\s+/g, ' ').trim()
      if (!text) return fallback
      return Array.from(text).slice(0, 80).join('')
    }

    // Put an image snippet on its own paragraph boundary wherever the caret is.
    function insertMarkdownBlock(body, start, end, snippet) {
      const from = Math.max(0, Math.min(start ?? body.length, body.length))
      const to = Math.max(from, Math.min(end ?? from, body.length))
      const before = body.slice(0, from)
      const after = body.slice(to)
      let prefix = ''
      if (before.length > 0) {
        if (before.endsWith('\n\n')) prefix = ''
        else if (before.endsWith('\n')) prefix = '\n'
        else prefix = '\n\n'
      }
      let suffix = ''
      if (after.length > 0) {
        if (after.startsWith('\n\n')) suffix = ''
        else if (after.startsWith('\n')) suffix = '\n'
        else suffix = '\n\n'
      }
      const insertion = `${prefix}${snippet}${suffix}`
      return {
        body: before + insertion + after,
        caret: from + prefix.length + snippet.length,
      }
    }

    function findImages(noteId, body) {
      const images = []
      if (!noteId) return images
      const pattern = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+["'][^)]*["'])?\)/g
      let match
      let index = 0
      while ((match = pattern.exec(String(body ?? ''))) !== null) {
        const alt = match[1] || ''
        const target = match[2]
        if (/^https?:\/\//i.test(target)) {
          images.push({ key: `${index}-${match.index}`, alt, src: target, remote: true })
        } else {
          const local = /^assets\/([^/]+)\/([^/]+)$/.exec(target)
          if (local && local[1] === noteId) {
            images.push({ key: `${index}-${match.index}`, alt, src: assetSrc(noteId, local[2]), remote: false })
          }
        }
        index += 1
      }
      return images
    }

    function parseMarkdownImageInput(value) {
      const match = /^!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?(?:\s+["'][^)]*["'])?\s*\)$/.exec(String(value ?? '').trim())
      if (!match) return null
      return { alt: match[1] || '', url: match[2] }
    }

    function parseHttpImageUrl(value) {
      try {
        const parsed = new URL(String(value ?? '').trim())
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
        return {
          href: parsed.href,
          markdown: parsed.href.replace(/\(/g, '%28').replace(/\)/g, '%29'),
        }
      } catch {
        return null
      }
    }

    function escapeHtml(value) {
      return String(value ?? '').replace(/[&<>"']/g, (character) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
      }[character]))
    }

    function resolvePreviewImageSrc(rawSrc, noteId) {
      const raw = String(rawSrc ?? '').trim()
      if (!raw) return ''
      if (/^https?:\/\//i.test(raw)) return raw
      const local = /^assets\/([A-Za-z0-9_-]+)\/([^/\\]+)$/.exec(raw)
      if (local && local[1] === noteId) return assetSrc(noteId, local[2])
      return ''
    }

    const markdownRenderer = new MarkdownIt({
      html: false,
      linkify: true,
      breaks: true,
      typographer: false,
    })
    const defaultMarkdownImageRule = markdownRenderer.renderer.rules.image
    const defaultMarkdownLinkOpenRule = markdownRenderer.renderer.rules.link_open

    markdownRenderer.renderer.rules.image = function imageRule(tokens, idx, options, env, self) {
      const token = tokens[idx]
      const resolved = resolvePreviewImageSrc(token.attrGet('src') || '', env && env.noteId)
      if (!resolved) {
        const alt = self.renderInlineAsText(token.children || [], options, env)
        const fallback = env && env.imageFallback ? env.imageFallback : '图片'
        return `<span class="dn-preview-missing-image">${escapeHtml(alt || fallback)}</span>`
      }
      token.attrSet('src', resolved)
      token.attrSet('loading', 'lazy')
      token.attrSet('decoding', 'async')
      return defaultMarkdownImageRule(tokens, idx, options, env, self)
    }

    markdownRenderer.renderer.rules.link_open = function linkOpenRule(tokens, idx, options, env, self) {
      const token = tokens[idx]
      const href = token.attrGet('href') || ''
      if (/^https?:\/\//i.test(href)) {
        token.attrSet('target', '_blank')
        token.attrSet('rel', 'noopener noreferrer')
      }
      return defaultMarkdownLinkOpenRule
        ? defaultMarkdownLinkOpenRule(tokens, idx, options, env, self)
        : self.renderToken(tokens, idx, options)
    }

    function renderMarkdown(markdown, noteId, imageFallback) {
      return markdownRenderer.render(String(markdown ?? ''), {
        noteId: noteId || '',
        imageFallback: imageFallback || '图片',
      })
    }

    function errorFieldFromMessage(message) {
      const text = String(message ?? '')
      if (text.includes('标签')) return 'tags'
      if (text.includes('标题')) return 'title'
      if (text.includes('正文') || text.includes('文件超过') || text.includes('字符')) return 'body'
      return null
    }

    function readSavedDraft(key) {
      try {
        const raw = window.sessionStorage.getItem(key)
        if (!raw) return null
        const saved = JSON.parse(raw)
        if (!saved || typeof saved !== 'object') return null
        if (typeof saved.vaultPath !== 'string' || !saved.editor || typeof saved.editor !== 'object') return null
        const editor = saved.editor
        if (typeof editor.id !== 'string' || typeof editor.title !== 'string' || typeof editor.body !== 'string') return null
        if (!Array.isArray(editor.tags)) return null
        const baseline = saved.baseline && typeof saved.baseline === 'object'
          ? saved.baseline
          : snapshotOf(editor)
        return {
          vaultPath: saved.vaultPath,
          editor: { ...editor, isNew: !!editor.isNew },
          baseline: {
            title: typeof baseline.title === 'string' ? baseline.title : editor.title,
            body: typeof baseline.body === 'string' ? baseline.body : editor.body,
            tags: Array.isArray(baseline.tags) ? baseline.tags : [...editor.tags],
          },
        }
      } catch {
        return null
      }
    }

    function NavIcon({ size = 18 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
        style: { display: 'block', flex: '0 0 auto' },
      },
      h('path', { d: 'M6.5 3.5h8.6l3.4 3.4v13.6h-12z' }),
      h('path', { d: 'M15.1 3.5v3.9h3.4' }),
      h('path', { d: 'M9 11.2h6' }),
      h('path', { d: 'M9 14.7h6' }),
      h('path', { d: 'M9 18.2h3.7' }))
    }

    function Spinner({ size = 14 }) {
      const style = size === 12 ? { width: 11, height: 11 } : undefined
      return h('span', { className: 'dn-spinner', 'aria-hidden': true, style })
    }

    function Icon({ name, size = 16 }) {
      const svgProps = {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
        style: { display: 'block', flex: '0 0 auto' },
      }
      if (name === 'refresh') {
        return h('svg', svgProps,
          h('path', { d: 'M20 11a8.1 8.1 0 0 0-15-4.6' }),
          h('path', { d: 'M4 4v4h4' }),
          h('path', { d: 'M4 13a8.1 8.1 0 0 0 15 4.6' }),
          h('path', { d: 'M20 20v-4h-4' }))
      }
      if (name === 'settings') {
        return h('svg', svgProps,
          h('path', { d: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h7M15 18h5' }),
          h('circle', { cx: 15, cy: 6, r: 2 }),
          h('circle', { cx: 9, cy: 12, r: 2 }),
          h('circle', { cx: 13, cy: 18, r: 2 }))
      }
      if (name === 'image') {
        return h('svg', svgProps,
          h('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }),
          h('circle', { cx: 8.5, cy: 9.5, r: 1.5 }),
          h('path', { d: 'm21 16-5-5-5 5-3-3-5 5' }))
      }
      if (name === 'sidebar') {
        return h('svg', svgProps,
          h('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }),
          h('path', { d: 'M9 4v16' }),
          h('path', { d: 'M5.5 8h1M5.5 12h1M5.5 16h1' }))
      }
      if (name === 'maximize') {
        return h('svg', svgProps,
          h('path', { d: 'M8 3H5a2 2 0 0 0-2 2v3' }),
          h('path', { d: 'M21 8V5a2 2 0 0 0-2-2h-3' }),
          h('path', { d: 'M16 21h3a2 2 0 0 0 2-2v-3' }),
          h('path', { d: 'M3 16v3a2 2 0 0 0 2 2h3' }))
      }
      if (name === 'minimize') {
        return h('svg', svgProps,
          h('path', { d: 'M8 3v3a2 2 0 0 1-2 2H3' }),
          h('path', { d: 'M21 8h-3a2 2 0 0 1-2-2V3' }),
          h('path', { d: 'M16 21v-3a2 2 0 0 1 2-2h3' }),
          h('path', { d: 'M3 16h3a2 2 0 0 1 2 2v3' }))
      }
      return null
    }

    function FormatButton({ kind, glyph, label, shortcut, className, onFormat, vector }) {
      return h('button', {
        type: 'button',
        className: `dn-fmt-btn${className ? ` ${className}` : ''}`,
        title: shortcut ? `${label} (${shortcut})` : label,
        'aria-label': label,
        'aria-keyshortcuts': shortcut || undefined,
        onMouseDown: (event) => event.preventDefault(),
        onClick: () => { if (onFormat) onFormat(kind) },
      }, glyph ? h('span', { 'aria-hidden': true }, glyph) : vector)
    }

    const AUTO_SAVE_DELAY = 800
    const AUTO_RETRY_DELAY = 3000
    const UI_PREFS_KEY = 'dsh-notes-workbench:ui-v1'
    const SIDE_MIN_WIDTH = 180
    const SIDE_MAX_WIDTH = 360
    const SIDE_DEFAULT_WIDTH = 224
    const SINGLE_PANE_WIDTH = 360

    const markdownHighlightStyle = HighlightStyle.define([
      { tag: highlightTags.heading, color: 'var(--dn-text)', fontWeight: '650' },
      { tag: highlightTags.heading1, fontSize: '1.32em' },
      { tag: highlightTags.heading2, fontSize: '1.18em' },
      { tag: highlightTags.heading3, fontSize: '1.08em' },
      { tag: highlightTags.strong, fontWeight: '700' },
      { tag: highlightTags.emphasis, fontStyle: 'italic' },
      { tag: highlightTags.strikethrough, textDecoration: 'line-through' },
      { tag: highlightTags.link, color: 'var(--dn-accent)' },
      { tag: highlightTags.url, color: 'var(--dn-accent)', textDecoration: 'underline' },
      { tag: highlightTags.quote, color: 'var(--dn-muted)' },
      { tag: highlightTags.monospace, fontFamily: 'ui-monospace, "Cascadia Mono", Consolas, monospace' },
      { tag: [highlightTags.meta, highlightTags.contentSeparator, highlightTags.processingInstruction], color: 'var(--dn-muted)' },
      { tag: [highlightTags.keyword, highlightTags.controlKeyword, highlightTags.operatorKeyword, highlightTags.definitionKeyword], color: 'var(--dn-syn-keyword)' },
      { tag: [highlightTags.string, highlightTags.docString], color: 'var(--dn-syn-string)' },
      { tag: [highlightTags.number, highlightTags.bool, highlightTags.null, highlightTags.atom], color: 'var(--dn-syn-number)' },
      { tag: [highlightTags.comment, highlightTags.lineComment, highlightTags.blockComment], color: 'var(--dn-syn-comment)', fontStyle: 'italic' },
      { tag: [highlightTags.typeName, highlightTags.className, highlightTags.tagName, highlightTags.attributeName], color: 'var(--dn-syn-keyword)' },
      { tag: [highlightTags.propertyName, highlightTags.variableName, highlightTags.definition], color: 'var(--dn-text)' },
      { tag: highlightTags.escape, color: 'var(--dn-warn)' },
    ])

    function readUiPrefs() {
      try {
        const raw = window.localStorage.getItem(UI_PREFS_KEY)
        if (!raw) return {}
        const parsed = JSON.parse(raw)
        return parsed && typeof parsed === 'object' ? parsed : {}
      } catch {
        return {}
      }
    }

    function writeUiPrefs(patch) {
      try {
        const current = readUiPrefs()
        window.localStorage.setItem(UI_PREFS_KEY, JSON.stringify({ ...current, ...patch }))
      } catch {
        // UI preferences are best-effort and may be unavailable.
      }
    }

    function toSideWidth(value) {
      const numeric = Number(value)
      if (!Number.isFinite(numeric)) return SIDE_DEFAULT_WIDTH
      return Math.round(Math.min(SIDE_MAX_WIDTH, Math.max(SIDE_MIN_WIDTH, numeric)))
    }

    function formatClock(iso) {
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return ''
      try {
        return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(date)
      } catch {
        return date.toLocaleTimeString()
      }
    }

    function markdownKeymapFor(handlersRef) {
      const format = (kind) => (view) => {
        const handler = handlersRef.current && handlersRef.current.onFormat
        return handler ? handler(kind, view) === true : false
      }
      return [
        { key: 'Mod-b', run: format('bold') },
        { key: 'Mod-i', run: format('italic') },
        { key: 'Mod-e', run: format('code') },
        { key: 'Mod-k', run: format('link') },
        { key: 'Mod-Shift-x', run: format('strike') },
        { key: 'Mod-Shift-7', run: format('ol') },
        { key: 'Mod-Shift-8', run: format('ul') },
        { key: 'Mod-Shift-9', run: format('task') },
        { key: 'Tab', run: indentMore, shift: indentLess },
      ]
    }

    // CodeMirror owns the Markdown document while the editor is visible. The
    // React `value` prop is only used to seed a view and to apply edits made
    // outside it (draft restore, image insertion, formatting commands).
    function MarkdownEditor({
      cmRef, noteId, value, readOnly, placeholderText, ariaLabel,
      onChange, onPaste, onFormat, onDragOver, onDrop,
    }) {
      const hostRef = useRef(null)
      const editableRef = useRef(null)
      const handlersRef = useRef({})
      handlersRef.current.onChange = onChange
      handlersRef.current.onPaste = onPaste
      handlersRef.current.onFormat = onFormat
      handlersRef.current.onDragOver = onDragOver
      handlersRef.current.onDrop = onDrop

      useEffect(() => {
        const host = hostRef.current
        if (!host) return undefined
        const editable = new Compartment()
        editableRef.current = editable
        const view = new EditorView({
          parent: host,
          state: EditorState.create({
            doc: String(value ?? ''),
            extensions: [
              EditorState.tabSize.of(2),
              history(),
              EditorView.lineWrapping,
              EditorView.contentAttributes.of({
                'aria-label': ariaLabel || placeholderText || '',
                spellcheck: 'false',
                autocapitalize: 'off',
                autocorrect: 'off',
              }),
              markdown({ base: markdownLanguage }),
              syntaxHighlighting(markdownHighlightStyle),
              placeholder(placeholderText || ''),
              search({ top: true }),
              editable.of([
                EditorState.readOnly.of(!!readOnly),
                EditorView.editable.of(!readOnly),
              ]),
              keymap.of([
                ...markdownKeymapFor(handlersRef),
                ...markdownKeymap,
                ...searchKeymap,
                ...defaultKeymap,
                ...historyKeymap,
              ]),
              EditorView.updateListener.of((update) => {
                if (update.docChanged && handlersRef.current.onChange) {
                  handlersRef.current.onChange(update.state.doc.toString())
                }
              }),
              EditorView.domEventHandlers({
                paste(event) {
                  const onPaste = handlersRef.current.onPaste
                  if (!onPaste) return false
                  onPaste(event)
                  return event.defaultPrevented === true
                },
                dragover(event) {
                  const types = event.dataTransfer && event.dataTransfer.types
                  let hasFiles = false
                  if (types) {
                    for (let index = 0; index < types.length; index += 1) {
                      if (types[index] === 'Files') hasFiles = true
                    }
                  }
                  const onDragOver = handlersRef.current.onDragOver
                  if (!hasFiles || !onDragOver) return false
                  onDragOver(event)
                  event.stopPropagation()
                  return true
                },
                drop(event) {
                  const files = event.dataTransfer && event.dataTransfer.files
                  const onDrop = handlersRef.current.onDrop
                  if (!files || files.length === 0 || !onDrop) return false
                  onDrop(event)
                  event.stopPropagation()
                  return true
                },
              }),
            ],
          }),
        })
        cmRef.current = view
        return () => {
          if (cmRef.current === view) cmRef.current = null
          view.destroy()
        }
      }, [noteId])

      useLayoutEffect(() => {
        const view = cmRef.current
        if (!view) return
        const current = view.state.doc.toString()
        const next = String(value ?? '')
        if (current === next) return
        view.dispatch({ changes: diffChange(current, next) })
      }, [value, noteId])

      useEffect(() => {
        const view = cmRef.current
        const editable = editableRef.current
        if (!view || !editable) return
        view.dispatch({
          effects: editable.reconfigure([
            EditorState.readOnly.of(!!readOnly),
            EditorView.editable.of(!readOnly),
          ]),
        })
      }, [readOnly, noteId])

      return h('div', { className: 'dn-cm', ref: hostRef })
    }

    function VaultFields({ t, pathValue, onPathChange, error, saving, savingLabel, submitLabel, onSubmit, onPick, pickAvailable, autoFocus }) {
      return h('form', { className: 'dn-form', onSubmit: onSubmit },
        h('label', { className: 'dn-label', htmlFor: 'dn-vault-path' }, t('vaultPathLabel')),
        h('div', { className: 'dn-path-row' },
          h('input', {
            id: 'dn-vault-path',
            className: 'dn-input',
            type: 'text',
            value: pathValue,
            onChange: (event) => onPathChange(event.target.value),
            placeholder: t('pathPlaceholder'),
            autoComplete: 'off',
            spellCheck: false,
            disabled: saving,
            autoFocus: !!autoFocus,
            'data-dn-autofocus': autoFocus ? '' : undefined,
          }),
          pickAvailable
            ? h('button', { type: 'button', className: 'dn-btn', onClick: onPick, disabled: saving }, t('chooseFolder'))
            : null),
        error ? h('div', { className: 'dn-banner dn-banner-error', role: 'alert' }, error) : null,
        h('div', { className: 'dn-form-actions' },
          h('button', { type: 'submit', className: 'dn-btn dn-btn-primary', disabled: saving },
            saving ? savingLabel : submitLabel)))
    }

    function NotesWorkbench(props) {
      const { t, pickDirectory, setFullscreen } = props
      const tabInfo = typeof props.useTabInfo === 'function' ? props.useTabInfo() : null
      const draftKey = `${DRAFT_KEY}:${tabInfo && tabInfo.tab && tabInfo.tab.id ? tabInfo.tab.id : 'default'}`

      const [overview, setOverview] = useState(null)
      const [pageError, setPageError] = useState(null)
      const [fetching, setFetching] = useState(true)
      const [refreshTick, setRefreshTick] = useState(0)
      const [query, setQuery] = useState('')
      const [queryDebounced, setQueryDebounced] = useState('')
      const [activeTag, setActiveTag] = useState(null)
      const [editor, setEditor] = useState(null)
      const [baseline, setBaseline] = useState(null)
      const [editorLoading, setEditorLoading] = useState(false)
      const [editorError, setEditorError] = useState(null)
      const [imageError, setImageError] = useState(null)
      const [saving, setSaving] = useState(false)
      const [deleting, setDeleting] = useState(false)
      const [uploading, setUploading] = useState(0)
      const [tagInput, setTagInput] = useState('')
      const [toast, setToast] = useState(null)
      const [dragOver, setDragOver] = useState(false)
      const [settingsOpen, setSettingsOpen] = useState(false)
      const [settingsPath, setSettingsPath] = useState('')
      const [settingsError, setSettingsError] = useState(null)
      const [settingsSaving, setSettingsSaving] = useState(false)
      const [previewImage, setPreviewImage] = useState(null)
      const [viewMode, setViewMode] = useState('preview')
      const [containerWidth, setContainerWidth] = useState(0)
      const [sideCollapsed, setSideCollapsed] = useState(false)
      const [sideWidth, setSideWidth] = useState(SIDE_DEFAULT_WIDTH)
      const [linkDialog, setLinkDialog] = useState(null)

      const restoredRef = useRef(false)
      const loadSeqRef = useRef(0)
      const titleRef = useRef(null)
      const fileInputRef = useRef(null)
      const rootRef = useRef(null)
      const headerRef = useRef(null)
      const contentRef = useRef(null)
      const dialogRef = useRef(null)
      const previousFocusRef = useRef(null)
      const previewRef = useRef(null)
      const previewScrollRef = useRef(0)
      const markdownScrollRef = useRef({ top: 0, start: null, end: null })
      const cmRef = useRef(null)
      const latestRef = useRef(null)
      const autoRef = useRef({ timer: 0, retryTimer: 0, inflight: false, promise: null })
      const saveNoteRef = useRef(null)
      const uiLoadedRef = useRef(false)
      const titleDirtyRef = useRef(false)
      const sideDragRef = useRef(null)

      latestRef.current = {
        editor,
        baseline,
        overview,
        editorError,
        tagInput,
        deleting,
        uploading,
        editorLoading,
        saving,
        viewMode,
      }

      const dirty = useMemo(() => !snapshotMatches(editor, baseline), [editor, baseline])
      const busy = deleting || uploading > 0 || editorLoading

      useEffect(() => {
        const timer = window.setTimeout(() => setQueryDebounced(query.trim()), 220)
        return () => window.clearTimeout(timer)
      }, [query])

      useEffect(() => {
        let alive = true
        setFetching(true)
        API.overview(queryDebounced, activeTag || '').then((data) => {
          if (!alive) return
          setOverview(data)
          setPageError(null)
          if (data.configured && !data.vaultError && !restoredRef.current) {
            restoredRef.current = true
            const saved = readSavedDraft(draftKey)
            if (saved && saved.vaultPath === data.vaultPath) {
              setEditor(saved.editor)
              setBaseline(saved.baseline)
              if (saved.editor.isNew) setViewMode('markdown')
            }
          }
        }).catch((error) => {
          if (alive) setPageError(error instanceof Error ? error.message : String(error))
        }).finally(() => {
          if (alive) setFetching(false)
        })
        return () => { alive = false }
      }, [queryDebounced, activeTag, refreshTick, draftKey])

      useEffect(() => {
        if (!overview || !overview.vaultPath) return
        try {
          if (editor && dirty) {
            window.sessionStorage.setItem(draftKey, JSON.stringify({
              vaultPath: overview.vaultPath,
              editor,
              baseline,
            }))
          } else {
            window.sessionStorage.removeItem(draftKey)
          }
        } catch {
          // Storage may be unavailable; the editor still works in memory.
        }
      }, [editor, baseline, dirty, overview, draftKey])

      useEffect(() => {
        try {
          const prefs = readUiPrefs()
          if (prefs && typeof prefs === 'object') {
            if (typeof prefs.sideWidth === 'number') setSideWidth(toSideWidth(prefs.sideWidth))
            if (typeof prefs.sideCollapsed === 'boolean') setSideCollapsed(prefs.sideCollapsed)
          }
        } catch {
          // Preferences are optional.
        }
        uiLoadedRef.current = true
        const element = rootRef.current
        if (!element) return undefined
        let frame = 0
        const measure = () => {
          const width = Math.round(element.getBoundingClientRect().width)
          setContainerWidth((current) => (current === width ? current : width))
        }
        measure()
        if (typeof ResizeObserver === 'function') {
          const observer = new ResizeObserver(() => {
            if (frame) return
            frame = window.requestAnimationFrame(() => {
              frame = 0
              measure()
            })
          })
          observer.observe(element)
          return () => {
            if (frame) window.cancelAnimationFrame(frame)
            observer.disconnect()
          }
        }
        window.addEventListener('resize', measure)
        return () => window.removeEventListener('resize', measure)
      }, [])

      useEffect(() => {
        if (!uiLoadedRef.current) return
        writeUiPrefs({ sideWidth: toSideWidth(sideWidth) })
      }, [sideWidth])

      useEffect(() => {
        if (!uiLoadedRef.current) return
        writeUiPrefs({ sideCollapsed: !!sideCollapsed })
      }, [sideCollapsed])

      // Debounced auto-save. One save is in flight at a time; the effect
      // re-arms itself after the save finishes when edits remain. Failures
      // surface in editorError, which pauses the timer until the user retries
      // or edits again.
      useEffect(() => {
        const a = autoRef.current
        if (a.timer) {
          window.clearTimeout(a.timer)
          a.timer = 0
        }
        if (!editor || editorLoading) return undefined
        if (saving || deleting || uploading > 0) return undefined
        if (editorError && editorError.code !== 'warning') return undefined
        if (snapshotMatches(editor, baseline)) return undefined
        if (!String(editor.title || '').trim()) return undefined
        if (a.retryTimer) {
          window.clearTimeout(a.retryTimer)
          a.retryTimer = 0
        }
        const timer = window.setTimeout(() => {
          if (autoRef.current.timer === timer) autoRef.current.timer = 0
          if (saveNoteRef.current) void saveNoteRef.current({ auto: true })
        }, AUTO_SAVE_DELAY)
        a.timer = timer
        return () => {
          if (a.timer === timer) {
            window.clearTimeout(timer)
            a.timer = 0
          }
        }
      }, [editor, baseline, saving, editorLoading, deleting, uploading, editorError])

      useEffect(() => () => {
        const a = autoRef.current
        if (a.timer) window.clearTimeout(a.timer)
        if (a.retryTimer) window.clearTimeout(a.retryTimer)
        a.timer = 0
        a.retryTimer = 0
      }, [])

      useEffect(() => {
        if (!dirty) return undefined
        const handler = (event) => {
          event.preventDefault()
          event.returnValue = ''
        }
        window.addEventListener('beforeunload', handler)
        return () => window.removeEventListener('beforeunload', handler)
      }, [dirty])

      useEffect(() => {
        if (!toast || toast.kind === 'error') return undefined
        const timer = window.setTimeout(() => setToast(null), 3400)
        return () => window.clearTimeout(timer)
      }, [toast])

      useEffect(() => {
        if (editor && editor.isNew && titleRef.current) titleRef.current.focus()
      }, [editor && editor.id, editor && editor.isNew])

      useEffect(() => {
        if (editorLoading || !editor || !titleRef.current) return
        const root = rootRef.current
        if (!root || root.clientWidth >= SINGLE_PANE_WIDTH) return
        const active = document.activeElement
        if (!active || active === document.body || (active.closest && active.closest('.dn-side'))) {
          titleRef.current.focus()
        }
      }, [editorLoading, editor && editor.id, containerWidth])

      useEffect(() => {
        if (viewMode !== 'preview') return
        const preview = previewRef.current
        if (preview) preview.scrollTop = previewScrollRef.current
      }, [viewMode, editor && editor.id])

      useEffect(() => {
        if (!settingsOpen && !previewImage && !linkDialog) return undefined
        const handler = (event) => {
          if (event.key !== 'Escape') return
          if (linkDialog) {
            setLinkDialog(null)
            return
          }
          if (previewImage) {
            setPreviewImage(null)
            return
          }
          if (settingsOpen && !settingsSaving) {
            setSettingsOpen(false)
            setSettingsError(null)
          }
        }
        window.addEventListener('keydown', handler)
        return () => window.removeEventListener('keydown', handler)
      }, [settingsOpen, settingsSaving, previewImage, !!linkDialog])

      useEffect(() => {
        const overlayOpen = settingsOpen || !!previewImage || !!linkDialog
        if (!overlayOpen) return undefined
        const timer = window.setTimeout(() => {
          const dialog = dialogRef.current
          if (!dialog) return
          if (dialog.contains(document.activeElement)) return
          const target = dialog.querySelector('[data-dn-autofocus]')
            || dialog.querySelector('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href]')
          if (target) {
            try { target.focus() } catch { /* noop */ }
          }
        }, 0)
        const onKeyDown = (event) => {
          if (event.key !== 'Tab') return
          const dialog = dialogRef.current
          if (!dialog) return
          const focusables = Array.from(dialog.querySelectorAll(
            'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
          )).filter((element) => typeof element.getClientRects !== 'function' || element.getClientRects().length > 0)
          if (focusables.length === 0) {
            event.preventDefault()
            return
          }
          const first = focusables[0]
          const last = focusables[focusables.length - 1]
          if (!dialog.contains(document.activeElement)) {
            event.preventDefault()
            first.focus()
          } else if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          window.clearTimeout(timer)
          document.removeEventListener('keydown', onKeyDown, true)
          const previous = previousFocusRef.current
          if (previous && previous.isConnected && typeof previous.focus === 'function') {
            window.setTimeout(() => {
              try { previous.focus() } catch { /* noop */ }
            }, 0)
          }
        }
      }, [settingsOpen, previewImage, !!linkDialog])

      function notify(kind, text) {
        setToast({ kind, text })
      }

      async function releaseDraft(ed) {
        if (!ed || !ed.isNew) return
        try {
          await API.discardDraft(ed.id)
        } catch {
          // Cleaning an abandoned draft is best-effort.
        }
      }

      function cancelAutoTimers() {
        const a = autoRef.current
        if (a.timer) {
          window.clearTimeout(a.timer)
          a.timer = 0
        }
        if (a.retryTimer) {
          window.clearTimeout(a.retryTimer)
          a.retryTimer = 0
        }
      }

      function leaveEditor() {
        const cur = latestRef.current || { editor, baseline }
        if (cur.editor && !snapshotMatches(cur.editor, cur.baseline)) {
          if (!window.confirm(t('discardConfirm'))) return false
        }
        const previous = cur.editor
        cancelAutoTimers()
        titleDirtyRef.current = false
        loadSeqRef.current += 1
        setEditor(null)
        setBaseline(null)
        setEditorError(null)
        setEditorLoading(false)
        setImageError(null)
        setTagInput('')
        setDragOver(false)
        if (previous) void releaseDraft(previous)
        return true
      }

      async function openNote(id) {
        if (busy) return
        if (editor && editor.id === id) return
        if (latestRef.current && latestRef.current.editor) {
          const flushed = await flushPendingSave()
          if (!flushed) return
        }
        if (busy) return
        if (!leaveEditor()) return
        const seq = loadSeqRef.current + 1
        loadSeqRef.current = seq
        setEditorLoading(true)
        try {
          const result = await API.getNote(id)
          if (loadSeqRef.current !== seq) return
          const note = { ...result.note, isNew: false }
          titleDirtyRef.current = false
          setEditor(note)
          setBaseline(snapshotOf(note))
          setEditorError(null)
          setTagInput('')
          setImageError(null)
          previewScrollRef.current = 0
          markdownScrollRef.current = { top: 0, start: null, end: null }
        } catch (error) {
          if (loadSeqRef.current === seq) {
            notify('error', error instanceof Error ? error.message : String(error))
          }
        } finally {
          if (loadSeqRef.current === seq) setEditorLoading(false)
        }
      }

      async function createNewNote() {
        if (busy) return
        if (latestRef.current && latestRef.current.editor) {
          const flushed = await flushPendingSave()
          if (!flushed) return
        }
        if (busy) return
        if (!leaveEditor()) return
        const seq = loadSeqRef.current + 1
        loadSeqRef.current = seq
        setEditorLoading(true)
        try {
          const result = await API.draftId()
          if (loadSeqRef.current !== seq) return
          setQuery('')
          setQueryDebounced('')
          setActiveTag(null)
          titleDirtyRef.current = false
          setEditor({
            id: result.id,
            title: '',
            body: '',
            tags: [],
            created: result.createdAt,
            updated: '',
            filename: '',
            revision: null,
            isNew: true,
          })
          setBaseline({ title: '', body: '', tags: [] })
          setEditorError(null)
          setImageError(null)
          setTagInput('')
          previewScrollRef.current = 0
          markdownScrollRef.current = { top: 0, start: null, end: null }
          setViewMode('markdown')
        } catch (error) {
          if (loadSeqRef.current === seq) notify('error', error instanceof Error ? error.message : String(error))
        } finally {
          if (loadSeqRef.current === seq) setEditorLoading(false)
        }
      }

      async function backToList() {
        if (busy) return
        const flushed = await flushPendingSave()
        if (!flushed) return
        leaveEditor()
      }

      function patchEditor(patch) {
        setEditor((prev) => prev ? { ...prev, ...patch } : prev)
        if (editorError && editorError.code !== 'conflict'
          && editorError.code !== 'not-found' && editorError.code !== 'warning') {
          setEditorError(null)
        }
      }

      function commitTagInput() {
        if (!editor) return
        const pieces = tagInput.split(/[,，]/).map((part) => cleanTag(part)).filter(Boolean)
        if (pieces.length === 0) {
          if (tagInput) setTagInput('')
          return
        }
        const known = (overview && overview.tags ? overview.tags : []).map((item) => item.name)
        let next = editor.tags
        for (const piece of pieces) next = mergeTag(next, piece, known)
        if (next !== editor.tags) {
          setEditor({ ...editor, tags: next })
          if (editorError && editorError.code !== 'conflict'
            && editorError.code !== 'not-found' && editorError.code !== 'warning') {
            setEditorError(null)
          }
        }
        setTagInput('')
      }

      function removeTag(tag) {
        if (!editor) return
        patchEditor({ tags: editor.tags.filter((item) => item !== tag) })
      }

      function onTagKeyDown(event) {
        if (event.nativeEvent && event.nativeEvent.isComposing) return
        if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
          event.preventDefault()
          commitTagInput()
          return
        }
        if (event.key === 'Backspace' && !tagInput && editor && editor.tags.length > 0) {
          event.preventDefault()
          patchEditor({ tags: editor.tags.slice(0, -1) })
        }
      }

      function focusBodyRange(start, end) {
        window.requestAnimationFrame(() => {
          const view = cmRef.current
          if (!view) return
          const active = document.activeElement
          if (active && active.closest && active.closest('.dn-modal-backdrop')) return
          const latest = latestRef.current
          const latestBody = latest && latest.editor ? latest.editor.body : view.state.doc.toString()
          const currentDoc = view.state.doc.toString()
          if (currentDoc !== latestBody) view.dispatch({ changes: diffChange(currentDoc, latestBody) })
          const length = view.state.doc.length
          const from = Math.max(0, Math.min(Number.isFinite(start) ? start : length, length))
          const to = Math.max(from, Math.min(Number.isFinite(end) ? end : from, length))
          view.focus()
          view.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true })
        })
      }

      function insertSnippetNow(snippet) {
        if (!editor) return
        const view = cmRef.current
        const base = view ? view.state.doc.toString() : editor.body
        const selection = view
          ? { from: view.state.selection.main.from, to: view.state.selection.main.to }
          : { from: base.length, to: base.length }
        const result = insertMarkdownBlock(base, selection.from, selection.to, snippet)
        setEditor((prev) => (prev ? { ...prev, body: result.body } : prev))
        focusBodyRange(result.caret, result.caret)
      }

      async function handleImageFiles(fileList, appendAtEnd) {
        if (!editor || uploading > 0 || deleting) return
        const files = Array.from(fileList || []).filter((file) => file
          && (file.type && file.type.startsWith('image/')
            || /\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name || '')))
        if (files.length === 0) {
          setImageError(t('imageFormatsError'))
          return
        }
        const noteSnapshot = editor
        const view = cmRef.current
        let workingBody = view ? view.state.doc.toString() : editor.body
        const selection = view
          ? { from: view.state.selection.main.from, to: view.state.selection.main.to }
          : { from: workingBody.length, to: workingBody.length }
        let start = appendAtEnd ? workingBody.length : selection.from
        let end = appendAtEnd ? workingBody.length : selection.to
        let changed = false
        setImageError(null)
        setUploading((count) => count + 1)
        try {
          for (const file of files) {
            try {
              const result = await API.uploadImage(noteSnapshot.id, file)
              const inserted = insertMarkdownBlock(workingBody, start, end, result.asset.markdown)
              workingBody = inserted.body
              start = inserted.caret
              end = inserted.caret
              changed = true
            } catch (error) {
              setImageError(error instanceof Error ? error.message : String(error))
            }
          }
          if (changed) {
            setEditor((prev) => prev && prev.id === noteSnapshot.id ? { ...prev, body: workingBody } : prev)
          }
        } finally {
          setUploading((count) => Math.max(0, count - 1))
        }
        focusBodyRange(start, end)
      }

      function onBodyPaste(event) {
        if (!editor || uploading > 0) return
        const files = []
        const items = event.clipboardData && event.clipboardData.items
        if (items) {
          for (let i = 0; i < items.length; i += 1) {
            const item = items[i]
            if (item.kind === 'file' && item.type && item.type.startsWith('image/')) {
              const file = item.getAsFile()
              if (file) files.push(file)
            }
          }
        }
        if (files.length > 0) {
          event.preventDefault()
          void handleImageFiles(files, false)
        }
      }

      function onDragOver(event) {
        if (!editor || uploading > 0 || deleting) return
        const types = event.dataTransfer && event.dataTransfer.types
        if (!types) return
        let hasFiles = false
        for (let i = 0; i < types.length; i += 1) if (types[i] === 'Files') hasFiles = true
        if (!hasFiles) return
        event.preventDefault()
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
        if (!dragOver) setDragOver(true)
      }

      function onDragLeave(event) {
        if (!event.currentTarget.contains(event.relatedTarget)) setDragOver(false)
      }

      function onDrop(event) {
        event.preventDefault()
        setDragOver(false)
        if (!editor) return
        const files = event.dataTransfer && event.dataTransfer.files
        if (files && files.length > 0) void handleImageFiles(files, true)
      }

      // One actual save request. It is deliberately independent of React
      // state updates: refs carry the latest snapshot into and out of the
      // async request so edits made while a save is in flight are never lost.
      async function saveNote(options = {}) {
        const auto = !!options.auto
        const force = !!options.force
        const a = autoRef.current
        const cur = latestRef.current || {}
        const ed = cur.editor
        if (!ed || a.inflight) return false
        if (cur.deleting || cur.editorLoading || (cur.uploading || 0) > 0) return false
        const title = String(ed.title || '').trim()
        if (!title) {
          if (!auto) {
            setEditorError({ message: t('titleRequired'), code: 'validation', field: 'title' })
            if (titleRef.current) titleRef.current.focus()
          }
          return false
        }
        const sent = { title, body: ed.body, tags: [...ed.tags] }
        a.inflight = true
        setSaving(true)
        setEditorError(null)
        const run = (async () => {
          try {
            const payload = {
              mode: ed.isNew ? 'create' : 'update',
              id: ed.id,
              title,
              body: sent.body,
              tags: sent.tags,
            }
            if (!ed.isNew) {
              if (!force) {
                if (ed.contentHash) payload.expectedHash = ed.contentHash
                else if (ed.revision !== null && ed.revision !== undefined) payload.expectedRevision = ed.revision
              }
              payload.renameFile = options.rename === true
            }
            const result = await API.saveNote(payload)
            const saved = { ...result.note, isNew: false }
            const now = latestRef.current || {}
            if (now.editor && now.editor.id === ed.id) {
              const nextEditor = {
                ...now.editor,
                created: saved.created,
                updated: saved.updated,
                filename: saved.filename,
                revision: saved.revision,
                isNew: false,
              }
              if (saved.contentHash) nextEditor.contentHash = saved.contentHash
              const nextBaseline = snapshotOf(ed)
              latestRef.current = { ...now, editor: nextEditor, baseline: nextBaseline }
              setEditor(nextEditor)
              setBaseline(nextBaseline)
            }
            if (ed.isNew || options.rename === true) titleDirtyRef.current = false
            setImageError(null)
            setRefreshTick((tick) => tick + 1)
            if (!auto) notify('success', t('saveSuccess'))
            if (result.note.warning) {
              setEditorError({ message: result.note.warning, code: 'warning', field: null })
            }
            return true
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            const code = error && error.code ? error.code : 'save-failed'
            setEditorError({
              message,
              code,
              field: errorFieldFromMessage(message),
              retryable: code !== 'conflict' && code !== 'not-found' && code !== 'validation',
            })
            if (auto && !options.retry
              && code !== 'conflict' && code !== 'not-found' && code !== 'validation' && code !== 'invalid-input') {
              if (a.retryTimer) window.clearTimeout(a.retryTimer)
              const retryHandle = window.setTimeout(() => {
                if (a.retryTimer === retryHandle) a.retryTimer = 0
                if (saveNoteRef.current) void saveNoteRef.current({ auto: true, retry: true })
              }, AUTO_RETRY_DELAY)
              a.retryTimer = retryHandle
            }
            return false
          } finally {
            a.inflight = false
            a.promise = null
            setSaving(false)
          }
        })()
        a.promise = run
        return run
      }
      saveNoteRef.current = saveNote

      // Flush any pending debounce/in-flight save before navigating away or
      // changing the folder. Returns false when the pending work could not be
      // saved (the error banner explains why and the caller must stay put).
      async function flushPendingSave(options = {}) {
        const a = autoRef.current
        const rename = options.rename === true
        cancelAutoTimers()
        for (let attempt = 0; attempt < 5; attempt += 1) {
          if (a.inflight && a.promise) {
            const ok = await a.promise
            if (!ok) return false
            continue
          }
          const cur = latestRef.current || {}
          const ed = cur.editor
          if (!ed) return true
          const clean = snapshotMatches(ed, cur.baseline)
          if (clean && !(rename && titleDirtyRef.current)) return true
          if (!String(ed.title || '').trim()) return true
          const ok = await saveNote({ auto: true, rename })
          if (!ok) return false
        }
        return true
      }

      // Explicit save (button / Ctrl+S): commit any half-typed tag, then flush.
      async function requestSave() {
        const cur = latestRef.current || {}
        if (!cur.editor) return
        if (cur.deleting || (cur.uploading || 0) > 0) return
        if (cur.tagInput && cur.tagInput.trim()) {
          const pieces = cur.tagInput.split(/[,，]/).map((part) => cleanTag(part)).filter(Boolean)
          const known = (cur.overview && cur.overview.tags ? cur.overview.tags : []).map((item) => item.name)
          let tags = cur.editor.tags
          for (const piece of pieces) tags = mergeTag(tags, piece, known)
          if (tags !== cur.editor.tags) {
            const nextEditor = { ...cur.editor, tags }
            latestRef.current = { ...cur, editor: nextEditor }
            setEditor(nextEditor)
          }
          setTagInput('')
        }
        const ed = (latestRef.current || {}).editor
        if (!ed) return
        if (!String(ed.title || '').trim()) {
          setEditorError({ message: t('titleRequired'), code: 'validation', field: 'title' })
          if (titleRef.current) titleRef.current.focus()
          return
        }
        const ok = await flushPendingSave({ rename: true })
        if (ok) notify('success', t('saveSuccess'))
      }

      function commitTitleOnBlur() {
        if (!titleDirtyRef.current) return
        const cur = latestRef.current || {}
        if (!cur.editor || cur.deleting || (cur.uploading || 0) > 0) return
        if (!String(cur.editor.title || '').trim()) return
        void flushPendingSave({ rename: true })
      }

      async function overwriteCurrent() {
        const cur = latestRef.current || {}
        if (!cur.editor) return
        if (!window.confirm(t('overwriteConfirm'))) return
        cancelAutoTimers()
        await saveNote({ force: true, rename: true })
      }

      async function reloadCurrentNote() {
        if (!editor || editor.isNew || busy) return
        if (dirty && !window.confirm(t('reloadConfirm'))) return
        cancelAutoTimers()
        const id = editor.id
        const seq = loadSeqRef.current + 1
        loadSeqRef.current = seq
        setEditorLoading(true)
        setEditorError(null)
        try {
          const result = await API.getNote(id)
          if (loadSeqRef.current !== seq) return
          const note = { ...result.note, isNew: false }
          titleDirtyRef.current = false
          setEditor(note)
          setBaseline(snapshotOf(note))
          setTagInput('')
          setImageError(null)
        } catch (error) {
          if (loadSeqRef.current === seq) notify('error', error instanceof Error ? error.message : String(error))
        } finally {
          if (loadSeqRef.current === seq) setEditorLoading(false)
        }
      }

      async function deleteCurrent() {
        if (!editor || deleting || uploading > 0) return
        cancelAutoTimers()
        const a = autoRef.current
        if (a.inflight && a.promise) {
          try { await a.promise } catch { /* the banner explains a failed save */ }
        }
        const cur = latestRef.current || {}
        const ed = cur.editor
        if (!ed) return
        if (ed.isNew) {
          const dirtyNow = !snapshotMatches(ed, cur.baseline)
          if (dirtyNow && !window.confirm(t('discardDraftConfirm'))) return
          setDeleting(true)
          try {
            await API.discardDraft(ed.id)
            titleDirtyRef.current = false
            setEditor(null)
            setBaseline(null)
            setEditorError(null)
            setTagInput('')
            setImageError(null)
          } catch (error) {
            setEditorError({ message: error instanceof Error ? error.message : String(error), code: error && error.code ? error.code : 'discard-failed' })
          } finally {
            setDeleting(false)
          }
          return
        }
        if (!window.confirm(t('deleteConfirm'))) return
        setDeleting(true)
        try {
          const result = await API.deleteNote(ed.id)
          titleDirtyRef.current = false
          setEditor(null)
          setBaseline(null)
          setEditorError(null)
          setTagInput('')
          setImageError(null)
          setRefreshTick((tick) => tick + 1)
          const warnings = Array.isArray(result.warnings) ? result.warnings : []
          if (warnings.length > 0) notify('error', warnings.join('\n'))
          else notify('success', t('deleteSuccess'))
        } catch (error) {
          setEditorError({ message: error instanceof Error ? error.message : String(error), code: error && error.code ? error.code : 'delete-failed' })
        } finally {
          setDeleting(false)
        }
      }

      function onEditorKeyDown(event) {
        if (event.defaultPrevented) return
        if ((event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === 's') {
          event.preventDefault()
          void requestSave()
        }
      }

      function openSettings() {
        if (!overview || busy) return
        previousFocusRef.current = document.activeElement
        setSettingsPath(overview.vaultPath || '')
        setSettingsError(null)
        setSettingsOpen(true)
      }

      function closeSettings() {
        if (settingsSaving) return
        setSettingsOpen(false)
        setSettingsError(null)
      }

      async function pickFolder() {
        if (typeof pickDirectory !== 'function') {
          setSettingsError(t('pickerUnavailable'))
          return
        }
        try {
          const picked = await pickDirectory()
          if (typeof picked === 'string' && picked) {
            setSettingsPath(picked)
            setSettingsError(null)
          }
        } catch (error) {
          setSettingsError(error instanceof Error ? error.message : String(error))
        }
      }

      async function submitSettings(event) {
        if (event && event.preventDefault) event.preventDefault()
        if (settingsSaving) return
        const candidate = settingsPath.trim()
        if (!candidate) {
          setSettingsError(t('pathRequired'))
          return
        }
        if (deleting || uploading > 0 || editorLoading) {
          setSettingsError(t('busyPleaseWait'))
          return
        }
        const alreadyConfigured = !!(overview && overview.configured)
        const sameCandidate = alreadyConfigured && candidate === overview.vaultPath
        if (!sameCandidate && latestRef.current && latestRef.current.editor) {
          setSettingsSaving(true)
          setSettingsError(null)
          const flushed = await flushPendingSave()
          if (!flushed) {
            setSettingsSaving(false)
            return
          }
          const now = latestRef.current || {}
          if (now.editor && !snapshotMatches(now.editor, now.baseline)) {
            setSettingsError(t('closeEditorBeforeVaultChange'))
            setSettingsSaving(false)
            return
          }
          if (now.deleting || (now.uploading || 0) > 0 || now.editorLoading) {
            setSettingsError(t('busyPleaseWait'))
            setSettingsSaving(false)
            return
          }
        }
        setSettingsSaving(true)
        setSettingsError(null)
        try {
          const result = await API.setVault(candidate)
          const samePath = alreadyConfigured && result.vaultPath === overview.vaultPath
          setSettingsPath(result.vaultPath)
          if (samePath) {
            setSettingsOpen(false)
            setSettingsSaving(false)
            return
          }
          cancelAutoTimers()
          titleDirtyRef.current = false
          setEditor(null)
          setBaseline(null)
          setEditorError(null)
          setImageError(null)
          setTagInput('')
          setActiveTag(null)
          setQuery('')
          setQueryDebounced('')
          setPreviewImage(null)
          setViewMode('preview')
          previewScrollRef.current = 0
          markdownScrollRef.current = { top: 0, start: null, end: null }
          setSettingsOpen(false)
          try { window.sessionStorage.removeItem(draftKey) } catch { /* noop */ }
          restoredRef.current = true
          setRefreshTick((tick) => tick + 1)
          notify('success', t('settingsSaved'))
        } catch (error) {
          setSettingsError(error instanceof Error ? error.message : String(error))
        } finally {
          setSettingsSaving(false)
        }
      }

      function selectTag(tag) {
        setActiveTag((current) => {
          if (current && current.toLocaleLowerCase() === tag.toLocaleLowerCase()) return null
          return tag
        })
      }

      function switchViewMode(next) {
        if (!editor || next === viewMode) return
        if (next === 'preview') {
          const view = cmRef.current
          if (view) {
            const sel = view.state.selection.main
            markdownScrollRef.current = {
              top: view.scrollDOM.scrollTop,
              start: sel.from,
              end: sel.to,
            }
          }
          setViewMode('preview')
          return
        }
        const preview = previewRef.current
        if (preview) previewScrollRef.current = preview.scrollTop
        setViewMode('markdown')
        window.requestAnimationFrame(() => {
          const view = cmRef.current
          if (!view) return
          const saved = markdownScrollRef.current
          const length = view.state.doc.length
          const anchor = saved.start !== null ? Math.max(0, Math.min(saved.start, length)) : length
          const head = saved.end !== null ? Math.max(anchor, Math.min(saved.end, length)) : anchor
          view.focus()
          view.dispatch({ selection: { anchor, head } })
          view.scrollDOM.scrollTop = saved.top
        })
      }

      function applyTextResult(view, result) {
        if (!view || !result) return false
        const oldText = view.state.doc.toString()
        if (oldText !== result.text) {
          view.dispatch({
            changes: diffChange(oldText, result.text),
            selection: { anchor: result.from, head: result.to },
            scrollIntoView: true,
            userEvent: 'input.format',
          })
        } else {
          view.dispatch({ selection: { anchor: result.from, head: result.to }, scrollIntoView: true })
        }
        view.focus()
        return true
      }

      function openLinkDialog() {
        const view = cmRef.current
        let label = ''
        if (view) {
          const selection = view.state.selection.main
          if (selection.from !== selection.to) label = view.state.sliceDoc(selection.from, selection.to)
        }
        let url = ''
        if (label && !/\s/.test(label)
          && (/^(https?:\/\/|www\.)/i.test(label) || /^[\w.-]+\.[a-z]{2,}([/?#].*)?$/i.test(label))) {
          url = label
        }
        previousFocusRef.current = document.activeElement
        setLinkDialog({ label, url, error: null })
      }

      function submitLinkDialog(event) {
        if (event && event.preventDefault) event.preventDefault()
        const dialog = linkDialog
        if (!dialog) return
        const view = cmRef.current
        if (!view) {
          setLinkDialog(null)
          return
        }
        const selection = view.state.selection.main
        const result = insertLink(
          view.state.doc.toString(), selection.from, selection.to, dialog.label, dialog.url,
        )
        if (!result) {
          setLinkDialog({ ...dialog, error: t('linkUrlInvalid') })
          return
        }
        previousFocusRef.current = null
        applyTextResult(view, result)
        setLinkDialog(null)
      }

      function runFormat(kind, viewArg) {
        const view = viewArg || cmRef.current
        if (!view) return false
        if (uploading > 0 || deleting) return false
        if (kind === 'image') {
          if (fileInputRef.current) fileInputRef.current.click()
          return true
        }
        if (kind === 'link') {
          openLinkDialog()
          return true
        }
        if (kind === 'search') {
          openSearchPanel(view)
          return true
        }
        if (kind === 'undo') {
          view.focus()
          undo(view)
          return true
        }
        if (kind === 'redo') {
          view.focus()
          redo(view)
          return true
        }
        const text = view.state.doc.toString()
        const selection = view.state.selection.main
        const from = selection.from
        const to = selection.to
        let result = null
        if (kind === 'bold') result = toggleInline(text, from, to, '**')
        else if (kind === 'italic') result = toggleInline(text, from, to, '*')
        else if (kind === 'strike') result = toggleInline(text, from, to, '~~')
        else if (kind === 'code') result = toggleInline(text, from, to, '`')
        else if (kind === 'h1') result = toggleLinePrefix(text, from, to, 'heading1')
        else if (kind === 'h2') result = toggleLinePrefix(text, from, to, 'heading2')
        else if (kind === 'h3') result = toggleLinePrefix(text, from, to, 'heading3')
        else if (kind === 'quote') result = toggleLinePrefix(text, from, to, 'quote')
        else if (kind === 'ul') result = toggleLinePrefix(text, from, to, 'ul')
        else if (kind === 'ol') result = toggleLinePrefix(text, from, to, 'ol')
        else if (kind === 'task') result = toggleLinePrefix(text, from, to, 'task')
        else if (kind === 'codeblock') {
          if (from === to) {
            const snippet = '```\n\n```'
            const block = insertMarkdownBlock(text, from, to, snippet)
            const caret = block.caret - snippet.length + 4
            result = { text: block.body, from: caret, to: caret }
          } else {
            result = toggleCodeBlock(text, from, to)
          }
        } else if (kind === 'hr') {
          const block = insertMarkdownBlock(text, from, to, '---')
          result = { text: block.body, from: block.caret, to: block.caret }
        } else {
          return false
        }
        return applyTextResult(view, result)
      }

      function onPreviewClick(event) {
        if (event.currentTarget && typeof event.currentTarget.focus === 'function') {
          try { event.currentTarget.focus({ preventScroll: true }) } catch { /* noop */ }
        }
        const target = event.target
        if (!target || target.tagName !== 'IMG') return
        previousFocusRef.current = document.activeElement
        setPreviewImage({ src: target.currentSrc || target.src, alt: target.alt || t('imageAltDefault') })
      }

      const showEditor = !!(editor || editorLoading)
      const singlePane = containerWidth > 0 && containerWidth < SINGLE_PANE_WIDTH
      const sideHidden = showEditor && !singlePane && sideCollapsed
      const isFullscreen = !!(tabInfo && tabInfo.sidebar && tabInfo.sidebar.fullscreen)
      const rawSideWidth = toSideWidth(sideWidth)
      const boundedSideWidth = containerWidth > 0
        ? Math.max(SIDE_MIN_WIDTH, Math.min(rawSideWidth, Math.round(containerWidth * 0.5)))
        : rawSideWidth
      const rootClass = `dn-root${showEditor ? ' dn-has-editor' : ''}`
        + `${singlePane ? ' dn-single-pane' : ''}`
        + `${sideHidden ? ' dn-side-collapsed' : ''}`
        + `${isFullscreen ? ' dn-fullscreen' : ''}`
      const isFiltered = !!activeTag || queryDebounced.length > 0
      const previewHtml = editor && viewMode === 'preview' && editor.body.trim()
        ? renderMarkdown(editor.body, editor.id, t('imageAltDefault'))
        : ''
      let statusText = ''
      let statusClass = 'dn-status-saved'
      if (editor) {
        if (saving) {
          statusText = t('saving')
          statusClass = 'dn-status-saving'
        } else if (dirty) {
          statusText = editor.isNew && !String(editor.title || '').trim() ? t('localDraft') : t('unsaved')
          statusClass = 'dn-status-dirty'
        } else if (editor.isNew) {
          statusText = t('newNoteDraft')
          statusClass = 'dn-status-saving'
        } else {
          statusText = tr(t, 'savedAt', { time: formatClock(editor.updated) })
        }
      }
      const overlayOpen = settingsOpen || !!previewImage || !!linkDialog

      function resizeSideBy(delta) {
        setSideWidth((current) => toSideWidth(boundedSideWidth + delta))
      }

      const formatBar = h('div', { className: 'dn-format-bar', role: 'toolbar', 'aria-label': t('formatTools') },
        h('div', { className: 'dn-fmt-group' },
          h(FormatButton, { kind: 'undo', glyph: '↶', label: t('fmtUndo'), shortcut: 'Ctrl+Z', onFormat: runFormat }),
          h(FormatButton, { kind: 'redo', glyph: '↷', label: t('fmtRedo'), shortcut: 'Ctrl+Y', onFormat: runFormat }),
          h(FormatButton, { kind: 'search', glyph: '⌕', label: t('fmtSearch'), shortcut: 'Ctrl+F', className: 'dn-fmt-optional', onFormat: runFormat })),
        h('span', { className: 'dn-fmt-sep' }),
        h('div', { className: 'dn-fmt-group' },
          h(FormatButton, { kind: 'h1', glyph: 'H1', label: t('fmtH1'), onFormat: runFormat }),
          h(FormatButton, { kind: 'h2', glyph: 'H2', label: t('fmtH2'), onFormat: runFormat }),
          h(FormatButton, { kind: 'h3', glyph: 'H3', label: t('fmtH3'), className: 'dn-fmt-optional', onFormat: runFormat }),
          h(FormatButton, { kind: 'bold', glyph: 'B', label: t('fmtBold'), shortcut: 'Ctrl+B', className: 'dn-fmt-strong', onFormat: runFormat }),
          h(FormatButton, { kind: 'italic', glyph: 'I', label: t('fmtItalic'), shortcut: 'Ctrl+I', className: 'dn-fmt-em', onFormat: runFormat }),
          h(FormatButton, { kind: 'strike', glyph: 'S', label: t('fmtStrike'), shortcut: 'Ctrl+Shift+X', className: 'dn-fmt-strike dn-fmt-optional', onFormat: runFormat }),
          h(FormatButton, { kind: 'code', glyph: '`', label: t('fmtCode'), shortcut: 'Ctrl+E', className: 'dn-fmt-mono', onFormat: runFormat })),
        h('span', { className: 'dn-fmt-sep' }),
        h('div', { className: 'dn-fmt-group' },
          h(FormatButton, { kind: 'quote', glyph: '❝', label: t('fmtQuote'), onFormat: runFormat }),
          h(FormatButton, { kind: 'ul', glyph: '•', label: t('fmtUl'), shortcut: 'Ctrl+Shift+8', onFormat: runFormat }),
          h(FormatButton, { kind: 'ol', glyph: '1.', label: t('fmtOl'), shortcut: 'Ctrl+Shift+7', onFormat: runFormat }),
          h(FormatButton, { kind: 'task', glyph: '☑', label: t('fmtTask'), shortcut: 'Ctrl+Shift+9', className: 'dn-fmt-optional', onFormat: runFormat })),
        h('span', { className: 'dn-fmt-sep' }),
        h('div', { className: 'dn-fmt-group' },
          h(FormatButton, { kind: 'codeblock', glyph: '</>', label: t('fmtCodeBlock'), className: 'dn-fmt-mono dn-fmt-optional', onFormat: runFormat }),
          h(FormatButton, { kind: 'link', glyph: '↗', label: t('fmtLink'), shortcut: 'Ctrl+K', onFormat: runFormat }),
          h(FormatButton, { kind: 'image', glyph: null, label: t('fmtImage'), vector: h(Icon, { name: 'image', size: 14 }), onFormat: runFormat }),
          h(FormatButton, { kind: 'hr', glyph: '—', label: t('fmtHr'), className: 'dn-fmt-optional', onFormat: runFormat })))

      let content = null

      if (!overview && pageError) {
        content = h('div', { className: 'dn-center' },
          h('div', { className: 'dn-centered-message' },
            h('div', { className: 'dn-banner dn-banner-error', role: 'alert' }, pageError),
            h('button', { type: 'button', className: 'dn-btn', onClick: () => setRefreshTick((tick) => tick + 1) }, t('retry'))))
      } else if (!overview) {
        content = h('div', { className: 'dn-center' },
          h('div', { className: 'dn-centered-message' }, h(Spinner, { size: 14 }), ' ', t('loading')))
      } else if (!overview.configured) {
        content = h('div', { className: 'dn-center' },
          h('div', { className: 'dn-onboarding' },
            h('div', { className: 'dn-onboarding-icon' }, h(NavIcon, { size: 26 })),
            h('h2', null, t('setupTitle')),
            h('p', null, t('setupDesc')),
            h(VaultFields, {
              t,
              pathValue: settingsPath,
              onPathChange: (value) => { setSettingsPath(value); if (settingsError) setSettingsError(null) },
              error: settingsError,
              saving: settingsSaving,
              savingLabel: t('savingPath'),
              submitLabel: t('setupSubmit'),
              onSubmit: submitSettings,
              onPick: pickFolder,
              pickAvailable: typeof pickDirectory === 'function',
              autoFocus: true,
            }),
            h('ul', { className: 'dn-points' },
              h('li', null, t('setupPoint1')),
              h('li', null, t('setupPoint2')),
              h('li', null, t('setupPoint3')),
              h('li', null, t('setupScopeNote'))),
            h('p', { className: 'dn-hint' }, t('localOnly'))))
      } else if (overview.vaultError) {
        content = h('div', { className: 'dn-center' },
          h('div', { className: 'dn-onboarding' },
            h('h2', null, t('vaultMissingTitle')),
            h('p', null, overview.vaultError || t('vaultMissingDesc')),
            h('div', { className: 'dn-vault-missing-path' }, overview.vaultPath),
            h('p', { className: 'dn-hint' }, t('vaultMissingDesc')),
            h('div', { className: 'dn-form-actions' },
              h('button', { type: 'button', className: 'dn-btn', onClick: () => setRefreshTick((tick) => tick + 1) }, t('retry')),
              h('button', { type: 'button', className: 'dn-btn dn-btn-primary', onClick: openSettings }, t('vaultSettings')))))
      } else {
        const tags = overview.tags || []
        const notes = overview.notes || []
        content = h('div', { className: 'dn-main' },
          h('aside', {
            className: 'dn-side',
            style: singlePane ? undefined : { width: `${boundedSideWidth}px` },
          },
            h('div', { className: 'dn-side-head' },
              h('div', { className: 'dn-side-title-row' },
                h('h2', { className: 'dn-side-title' }, t('allNotes')),
                h('div', { className: 'dn-side-title-right' },
                  h('span', { className: 'dn-count' }, tr(t, 'noteCount', { count: overview.total ?? 0 })),
                  showEditor && !singlePane
                    ? h('button', {
                      type: 'button',
                      className: 'dn-icon-btn dn-side-collapse',
                      onClick: () => setSideCollapsed(true),
                      title: t('listToggleHide'),
                      'aria-label': t('listToggleHide'),
                    }, h(Icon, { name: 'sidebar', size: 15 }))
                    : null)),
              h('input', {
                className: 'dn-search-input',
                type: 'search',
                value: query,
                onChange: (event) => setQuery(event.target.value),
                placeholder: t('searchPlaceholder'),
                'aria-label': t('searchAria'),
                spellCheck: false,
                autoComplete: 'off',
              }),
              h('button', {
                type: 'button',
                className: 'dn-btn dn-btn-primary dn-new-btn',
                onClick: () => { void createNewNote() },
                disabled: busy || fetching,
              }, `＋ ${t('newNote')}`),
              h('div', { className: 'dn-filter-row', role: 'group', 'aria-label': t('filterByTag') },
                h('button', {
                  type: 'button',
                  className: `dn-filter-chip${!activeTag ? ' dn-active' : ''}`,
                  onClick: () => setActiveTag(null),
                  'aria-pressed': !activeTag,
                }, t('allTags')),
                tags.map((tag) => h('button', {
                  key: tag.name,
                  type: 'button',
                  className: `dn-filter-chip${activeTag && activeTag.toLocaleLowerCase() === tag.name.toLocaleLowerCase() ? ' dn-active' : ''}`,
                  onClick: () => selectTag(tag.name),
                  'aria-pressed': !!(activeTag && activeTag.toLocaleLowerCase() === tag.name.toLocaleLowerCase()),
                }, tag.name, h('span', { className: 'dn-filter-count' }, String(tag.count)))))),
            pageError ? h('div', { className: 'dn-banner dn-banner-error', role: 'alert', style: { margin: '0 10px 8px' } },
              h('span', null, pageError),
              h('button', { type: 'button', className: 'dn-btn dn-btn-ghost', onClick: () => setRefreshTick((tick) => tick + 1) }, t('retry'))) : null,
            h('div', { className: 'dn-notes', role: 'region', 'aria-label': t('allNotes') },
              notes.map((note) => h('button', {
                key: note.id,
                type: 'button',
                className: `dn-note-item${editor && editor.id === note.id ? ' dn-selected' : ''}`,
                onClick: () => { void openNote(note.id) },
                disabled: busy,
                'aria-current': editor && editor.id === note.id ? 'true' : undefined,
              },
              h('div', { className: 'dn-note-title' }, note.title || t('newNoteDraft')),
              note.excerpt ? h('div', { className: 'dn-note-excerpt' }, note.excerpt) : null,
              h('div', { className: 'dn-note-meta' },
                h('span', null, formatStamp(note.updated)),
                (note.tags || []).slice(0, 2).map((tag) => h('span', { key: tag, className: 'dn-mini-tag' }, tag)),
                (note.tags || []).length > 2
                  ? h('span', {
                    className: 'dn-mini-tag dn-tag-more',
                    title: tr(t, 'moreTags', { tags: (note.tags || []).slice(2).join(', ') }),
                  }, `+${note.tags.length - 2}`)
                  : null,
                note.imageCount > 0 ? h('span', null, tr(t, 'imageBadge', { count: note.imageCount })) : null))),
              notes.length === 0
                ? (fetching
                  ? h('div', { className: 'dn-list-empty' }, h(Spinner, { size: 14 }), ' ', t('loadingNotes'))
                  : h('div', { className: 'dn-list-empty' },
                    h('strong', null, t(isFiltered ? 'noMatchTitle' : 'emptyListTitle')),
                    h('span', null, t(isFiltered ? 'noMatchDesc' : 'emptyListDesc')),
                    isFiltered
                      ? h('div', null, h('button', {
                        type: 'button', className: 'dn-btn',
                        onClick: () => { setActiveTag(null); setQuery(''); setQueryDebounced('') },
                      }, t('clearFilters')))
                      : null))
                : null),
            (overview.warnings && overview.warnings.length > 0)
              ? h('details', { className: 'dn-warning' },
                h('summary', null, tr(t, 'warnings', { count: overview.warnings.length })),
                h('ul', null, overview.warnings.map((warning, index) => h('li', { key: index }, warning))))
              : null),
          singlePane || sideHidden ? null : h('div', {
            className: 'dn-resizer',
            role: 'separator',
            tabIndex: 0,
            'aria-orientation': 'vertical',
            'aria-label': t('listSeparator'),
            'aria-valuemin': SIDE_MIN_WIDTH,
            'aria-valuemax': Math.max(SIDE_MIN_WIDTH, Math.min(SIDE_MAX_WIDTH,
              containerWidth > 0 ? Math.round(containerWidth * 0.5) : SIDE_MAX_WIDTH)),
            'aria-valuenow': boundedSideWidth,
            title: t('listSeparatorHint'),
            onPointerDown: (event) => {
              if (event.button !== undefined && event.button !== 0) return
              event.preventDefault()
              sideDragRef.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: boundedSideWidth }
              try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* noop */ }
              event.currentTarget.classList.add('dn-resizing')
            },
            onPointerMove: (event) => {
              const drag = sideDragRef.current
              if (!drag || drag.pointerId !== event.pointerId) return
              setSideWidth(toSideWidth(drag.startWidth + (event.clientX - drag.startX)))
            },
            onPointerUp: (event) => {
              const drag = sideDragRef.current
              if (!drag) return
              sideDragRef.current = null
              event.currentTarget.classList.remove('dn-resizing')
              try { event.currentTarget.releasePointerCapture(drag.pointerId) } catch { /* noop */ }
            },
            onPointerCancel: (event) => {
              sideDragRef.current = null
              event.currentTarget.classList.remove('dn-resizing')
            },
            onDoubleClick: () => setSideWidth(SIDE_DEFAULT_WIDTH),
            onKeyDown: (event) => {
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault()
                resizeSideBy(event.key === 'ArrowRight' ? 16 : -16)
              } else if (event.key === 'Home') {
                event.preventDefault()
                setSideWidth(SIDE_DEFAULT_WIDTH)
              }
            },
          }),
          h('section', { className: 'dn-editor-area' },
            editorLoading
              ? h('div', { className: 'dn-center' },
                h('div', { className: 'dn-centered-message' }, h(Spinner, { size: 14 }), ' ', t('loadingNote')))
              : editor
                ? h('div', {
                  className: 'dn-editor-inner',
                  onKeyDown: onEditorKeyDown,
                  onDragOver,
                  onDragLeave,
                  onDrop,
                },
                dragOver ? h('div', { className: 'dn-drop-overlay' }, t('dropImage')) : null,
                h('div', { className: 'dn-editor-head' },
                  h('button', { type: 'button', className: 'dn-btn dn-btn-ghost dn-back-list', onClick: () => { void backToList() }, disabled: busy }, `← ${t('backToList')}`),
                  h('div', { className: 'dn-editor-head-spacer' }),
                  h('div', { className: 'dn-mode-switch', role: 'group', 'aria-label': t('editorMode') },
                    h('button', {
                      type: 'button',
                      className: `dn-mode-btn${viewMode === 'preview' ? ' dn-active' : ''}`,
                      onClick: () => switchViewMode('preview'),
                      'aria-pressed': viewMode === 'preview',
                      disabled: busy,
                    }, t('modePreview')),
                    h('button', {
                      type: 'button',
                      className: `dn-mode-btn${viewMode === 'markdown' ? ' dn-active' : ''}`,
                      onClick: () => switchViewMode('markdown'),
                      'aria-pressed': viewMode === 'markdown',
                      disabled: busy,
                    }, t('modeMarkdown'))),
                  h('button', {
                    type: 'button',
                    className: 'dn-icon-btn',
                    onClick: () => { if (fileInputRef.current) fileInputRef.current.click() },
                    disabled: busy,
                    title: t('insertImageHint'),
                    'aria-label': t('insertImageHint'),
                  }, h(Icon, { name: 'image', size: 16 })),
                  uploading > 0
                    ? h('span', { className: 'dn-uploading', role: 'status', 'aria-label': t('uploading') }, h(Spinner, { size: 12 }))
                    : null,
                  h('input', {
                    ref: fileInputRef,
                    type: 'file',
                    accept: 'image/png,image/jpeg,image/gif,image/webp,image/bmp',
                    multiple: true,
                    style: { display: 'none' },
                    onChange: (event) => {
                      const files = event.target.files
                      if (files && files.length > 0) void handleImageFiles(files, false)
                      event.target.value = ''
                    },
                  }),
                  h('button', {
                    type: 'button',
                    className: 'dn-btn dn-btn-danger',
                    onClick: () => { void deleteCurrent() },
                    disabled: busy,
                  }, deleting ? t('deleting') : (editor.isNew ? t('discardDraft') : t('delete'))),
                  h('button', {
                    type: 'button',
                    className: 'dn-btn dn-btn-primary',
                    onClick: () => { void requestSave() },
                    disabled: busy,
                    title: t('saveShortcut'),
                    'aria-keyshortcuts': 'Control+S Meta+S',
                  }, saving ? t('saving') : t('save'))),
                h('input', {
                  ref: titleRef,
                  className: 'dn-title',
                  type: 'text',
                  value: editor.title,
                  onChange: (event) => {
                    titleDirtyRef.current = true
                    patchEditor({ title: event.target.value })
                  },
                  onBlur: commitTitleOnBlur,
                  placeholder: t('titlePlaceholder'),
                  maxLength: 200,
                  'aria-label': t('titlePlaceholder'),
                  readOnly: uploading > 0,
                  spellCheck: false,
                  autoComplete: 'off',
                  disabled: deleting,
                }),
                h('div', { className: 'dn-meta' },
                  h('span', { className: statusClass, role: 'status' }, statusText),
                  editor.updated ? h('span', null, tr(t, 'updatedAt', { time: formatStamp(editor.updated) })) : null,
                  editor.filename ? h('span', { className: 'dn-filename', title: editor.filename }, tr(t, 'filenameLabel', { name: editor.filename })) : null),
                editorError ? h('div', { className: 'dn-banner dn-banner-error', role: 'alert' },
                  h('span', { className: 'dn-grow' }, editorError.message),
                  editorError.code === 'conflict'
                    ? h(React.Fragment, null,
                      h('button', { type: 'button', className: 'dn-btn', onClick: () => { void reloadCurrentNote() }, disabled: busy }, t('reload')),
                      h('button', { type: 'button', className: 'dn-btn dn-btn-danger', onClick: () => { void overwriteCurrent() }, disabled: busy }, t('overwrite')))
                    : null,
                  editorError.retryable
                    ? h('button', { type: 'button', className: 'dn-btn', onClick: () => { void requestSave() }, disabled: busy }, t('retrySave'))
                    : null) : null,
                h('div', { className: 'dn-tag-row' },
                  h('span', { className: 'dn-tag-label' }, t('tags')),
                  editor.tags.map((tag) => h('span', { key: tag, className: 'dn-tag-chip' },
                    h('span', null, tag),
                    h('button', {
                      type: 'button',
                      className: 'dn-chip-remove',
                      onClick: () => removeTag(tag),
                      title: tr(t, 'removeTag', { tag }),
                      'aria-label': tr(t, 'removeTag', { tag }),
                      disabled: uploading > 0 || deleting,
                    }, '×'))),
                  h('span', { className: 'dn-tag-input-wrap' },
                    h('input', {
                      className: 'dn-tag-input',
                      type: 'text',
                      value: tagInput,
                      onChange: (event) => setTagInput(event.target.value),
                      onKeyDown: onTagKeyDown,
                      onBlur: commitTagInput,
                      placeholder: t('addTagPlaceholder'),
                      'aria-label': t('tags'),
                      list: 'dn-tag-suggestions',
                      autoComplete: 'off',
                      spellCheck: false,
                      disabled: uploading > 0 || deleting,
                    })),
                  h('datalist', { id: 'dn-tag-suggestions' },
                    (overview.tags || []).map((tag) => h('option', { key: tag.name, value: tag.name })))),
                imageError ? h('div', { className: 'dn-banner dn-banner-error', role: 'alert' }, imageError) : null,
                viewMode === 'markdown' ? formatBar : null,
                viewMode === 'preview'
                  ? h('div', {
                    ref: previewRef,
                    className: 'dn-preview',
                    tabIndex: 0,
                    onPaste: onBodyPaste,
                    onClick: onPreviewClick,
                    role: 'region',
                    'aria-label': t('previewLabel'),
                  },
                  editor.body.trim()
                    ? h('div', { className: 'dn-markdown-body', dangerouslySetInnerHTML: { __html: previewHtml } })
                    : h('div', { className: 'dn-preview-empty' },
                      h('div', { className: 'dn-onboarding-icon' }, h(NavIcon, { size: 24 })),
                      h('strong', null, t('previewEmptyTitle')),
                      h('span', null, t('previewEmptyDesc')),
                      h('button', {
                        type: 'button',
                        className: 'dn-btn dn-btn-primary',
                        onClick: () => switchViewMode('markdown'),
                      }, t('startEditing'))))
                  : h(MarkdownEditor, {
                    cmRef,
                    noteId: editor.id,
                    value: editor.body,
                    readOnly: deleting || uploading > 0,
                    placeholderText: t('bodyPlaceholder'),
                    ariaLabel: t('bodyPlaceholder'),
                    onChange: (nextBody) => patchEditor({ body: nextBody }),
                    onPaste: onBodyPaste,
                    onFormat: runFormat,
                    onDragOver,
                    onDrop,
                  }))
                : h('div', { className: 'dn-center dn-empty-editor' },
                  h('div', { className: 'dn-onboarding-icon' }, h(NavIcon, { size: 26 })),
                  h('h2', null, t('emptyEditorTitle')),
                  h('p', null, t('emptyEditorDesc')),
                  h('button', { type: 'button', className: 'dn-btn dn-btn-primary', onClick: () => { void createNewNote() }, disabled: busy || fetching }, `＋ ${t('newNote')}`))))
      }

      return h(React.Fragment, null,
        h('style', null, CSS),
        h('div', { ref: rootRef, className: rootClass, 'data-dsh-notes': 'workbench' },
          overview && overview.configured
            ? h('header', { ref: headerRef, className: 'dn-topbar', inert: overlayOpen ? true : undefined },
              h('div', { className: 'dn-topbar-left' },
                showEditor && !singlePane
                  ? h('button', {
                    type: 'button',
                    className: 'dn-icon-btn',
                    onClick: () => setSideCollapsed((value) => !value),
                    title: sideCollapsed ? t('listToggleShow') : t('listToggleHide'),
                    'aria-label': sideCollapsed ? t('listToggleShow') : t('listToggleHide'),
                    'aria-pressed': !sideCollapsed,
                  }, h(Icon, { name: 'sidebar', size: 16 }))
                  : null),
              h('div', { className: 'dn-topbar-spacer' }),
              h('button', {
                type: 'button',
                className: 'dn-icon-btn',
                onClick: () => { if (typeof setFullscreen === 'function') setFullscreen(!isFullscreen) },
                title: isFullscreen ? t('fullscreenExit') : t('fullscreenEnter'),
                'aria-label': isFullscreen ? t('fullscreenExit') : t('fullscreenEnter'),
                'aria-pressed': isFullscreen,
              }, h(Icon, { name: isFullscreen ? 'minimize' : 'maximize', size: 16 })),
              h('button', {
                type: 'button',
                className: 'dn-icon-btn',
                onClick: () => setRefreshTick((tick) => tick + 1),
                disabled: fetching || busy,
                title: t('refresh'),
                'aria-label': t('refresh'),
              }, h(Icon, { name: 'refresh' })),
              h('button', {
                type: 'button',
                className: 'dn-icon-btn',
                onClick: openSettings,
                disabled: busy,
                title: overview.vaultPath ? `${t('vaultSettings')}: ${overview.vaultPath}` : t('vaultSettings'),
                'aria-label': t('vaultSettings'),
              }, h(Icon, { name: 'settings' })))
            : null,
          h('div', { ref: contentRef, className: 'dn-content', inert: overlayOpen ? true : undefined }, content),
          toast ? h('div', {
            className: `dn-toast${toast.kind === 'error' ? ' dn-toast-error' : ''}`,
            role: toast.kind === 'error' ? 'alert' : 'status',
            'aria-live': toast.kind === 'error' ? 'assertive' : 'polite',
            onClick: toast.kind === 'error' ? () => setToast(null) : undefined,
            title: toast.kind === 'error' ? t('close') : undefined,
          }, toast.text) : null),
        settingsOpen && overview && overview.configured
          ? h('div', {
            className: 'dn-modal-backdrop',
            onClick: (event) => { if (event.target === event.currentTarget) closeSettings() },
          }, h('div', { ref: dialogRef, className: 'dn-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('settingsTitle') },
            h('div', { className: 'dn-modal-head' },
              h('h2', null, t('settingsTitle')),
              h('button', { type: 'button', className: 'dn-btn dn-btn-ghost', onClick: closeSettings, disabled: settingsSaving, 'aria-label': t('close') }, '×')),
            h('p', { className: 'dn-hint', style: { marginTop: 0 } }, t('settingsDesc')),
            h(VaultFields, {
              t,
              pathValue: settingsPath,
              onPathChange: (value) => { setSettingsPath(value); if (settingsError) setSettingsError(null) },
              error: settingsError,
              saving: settingsSaving,
              savingLabel: t('savingPath'),
              submitLabel: t('savePath'),
              onSubmit: submitSettings,
              onPick: pickFolder,
              pickAvailable: typeof pickDirectory === 'function',
              autoFocus: true,
            }),
            h('div', { className: 'dn-modal-actions' },
              h('button', { type: 'button', className: 'dn-btn dn-btn-ghost', onClick: closeSettings, disabled: settingsSaving }, t('cancel')))))
          : null,
        previewImage
          ? h('div', {
            className: 'dn-modal-backdrop',
            onClick: (event) => { if (event.target === event.currentTarget) setPreviewImage(null) },
          }, h('div', { ref: dialogRef, className: 'dn-image-preview', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('previewImage') },
            h('div', { className: 'dn-image-preview-head' },
              h('span', null, previewImage.alt || t('imageAltDefault')),
              h('button', { type: 'button', className: 'dn-btn dn-btn-ghost', onClick: () => setPreviewImage(null), 'aria-label': t('close') }, '×')),
            h('img', { src: previewImage.src, alt: previewImage.alt || t('imageAltDefault') })))
          : null,
        linkDialog
          ? h('div', {
            className: 'dn-modal-backdrop',
            onClick: (event) => { if (event.target === event.currentTarget) setLinkDialog(null) },
          }, h('div', { ref: dialogRef, className: 'dn-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('linkDialogTitle') },
            h('div', { className: 'dn-modal-head' },
              h('h2', null, t('linkDialogTitle')),
              h('button', { type: 'button', className: 'dn-btn dn-btn-ghost', onClick: () => setLinkDialog(null), 'aria-label': t('close') }, '×')),
            h('form', { className: 'dn-form', onSubmit: submitLinkDialog },
              h('label', { className: 'dn-label', htmlFor: 'dn-link-label' }, t('linkLabel')),
              h('input', {
                id: 'dn-link-label',
                className: 'dn-input',
                type: 'text',
                value: linkDialog.label,
                onChange: (event) => setLinkDialog((current) => (current ? { ...current, label: event.target.value, error: null } : current)),
                placeholder: t('linkLabelPlaceholder'),
                autoComplete: 'off',
                spellCheck: false,
              }),
              h('label', { className: 'dn-label', htmlFor: 'dn-link-url' }, t('linkUrl')),
              h('input', {
                id: 'dn-link-url',
                className: 'dn-input',
                type: 'text',
                value: linkDialog.url,
                onChange: (event) => setLinkDialog((current) => (current ? { ...current, url: event.target.value, error: null } : current)),
                placeholder: t('linkUrlPlaceholder'),
                autoComplete: 'off',
                spellCheck: false,
                'data-dn-autofocus': '',
              }),
              linkDialog.error
                ? h('div', { className: 'dn-banner dn-banner-error', role: 'alert' }, linkDialog.error)
                : null,
              h('div', { className: 'dn-modal-actions' },
                h('button', { type: 'button', className: 'dn-btn dn-btn-ghost', onClick: () => setLinkDialog(null) }, t('cancel')),
                h('button', { type: 'submit', className: 'dn-btn dn-btn-primary' }, t('linkInsert'))))))
          : null)
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-notes: dictionaries')
      const t = ctx.locale.bind(NS)

      // The previous version opened a main-column page. If a page was left
      // there while upgrading, return it to the conversation.
      try {
        const info = ctx.layout && ctx.layout.panelInfo && ctx.layout.panelInfo.getSnapshot
          ? ctx.layout.panelInfo.getSnapshot()
          : null
        if (info && info.activePanelId === PANEL_ID) ctx.layout.selectPanel('conversation')
      } catch {
        // Never turn plugin activation into a page failure.
      }

      const pickDirectory = async () => {
        const uiWorkspace = typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : undefined
        if (!uiWorkspace || typeof uiWorkspace.pickDirectory !== 'function') {
          throw new Error(t('pickerUnavailable'))
        }
        return uiWorkspace.pickDirectory()
      }

      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: TAB_ID,
        kind: PANEL_ID,
        keepMounted: true,
        title: () => t('panel'),
        guide: [{
          id: 'notes',
          order: 30,
          title: () => t('panel'),
          description: () => t('guideDescription'),
          icon: NotesNavIcon,
        }],
      }), 'dsh-notes: right-sidebar tab type')

      ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab',
        key: TAB_ID,
        locale: NS,
        inject: () => ({
          pickDirectory,
          setFullscreen: (next) => {
            try {
              if (next) ctx.sidebarRight.enterFullscreen()
              else ctx.sidebarRight.exitFullscreen()
            } catch (error) {
              try {
                ctx.logger.warn(`[dsh-notes] 无法切换全屏：${error instanceof Error ? error.message : String(error)}`)
              } catch {
                // Best-effort only.
              }
            }
          },
        }),
      }, NotesWorkbench))

      function openNotes() {
        try {
          ctx.sidebarRight.openTab(PANEL_ID)
        } catch (error) {
          try {
            ctx.logger.warn(`[dsh-notes] 无法打开右侧笔记：${error instanceof Error ? error.message : String(error)}`)
          } catch {
            // The click is best-effort when the Session surface is unavailable.
          }
        }
      }

      ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
        name: 'conversation.session.header.actions',
        id: PANEL_ID,
        order: 20,
        label: () => t('panel'),
        locale: NS,
        inject: () => ({ openNotes }),
      }, NotesHeaderAction))
    }

    const HEADER_CSS = `
.dn-header-action {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
}
.dn-header-action:hover {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
  color: var(--dsw-alias-label-primary);
}
.dn-header-action:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 1px;
}
.dn-header-action svg { flex: 0 0 auto; }
`

    function NotesHeaderAction({ t, openNotes }) {
      return h(React.Fragment, null,
        h('style', null, HEADER_CSS),
        h('button', {
          type: 'button',
          className: 'dn-header-action',
          onClick: openNotes,
          title: t('openNotes'),
        }, h(NavIcon, { size: 15 }), h('span', null, t('panel'))))
    }

    function NotesNavIcon({ size = 18 }) {
      return h(NavIcon, { size })
    }

    return {
      name: 'dsh-notes-workbench',
      inject: ['slots', 'locale', 'layout', 'sidebarRight', 'sidebarRightTabs'],
      apply,
      __test: {
        zh, en, insertMarkdownBlock, findImages, parseMarkdownImageInput, parseHttpImageUrl,
        resolvePreviewImageSrc, renderMarkdown, snapshotOf, snapshotMatches, NotesWorkbench,
      },
    }
  },
})
