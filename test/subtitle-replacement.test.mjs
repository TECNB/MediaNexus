import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const root = new URL('../', import.meta.url)

function load(relativePath, mocks = {}) {
  const filename = fileURLToPath(new URL(relativePath, root))
  const source = readFileSync(filename, 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
    fileName: filename,
  })
  const module = { exports: {} }
  vm.runInNewContext(outputText, {
    module, exports: module.exports,
    require: (name) => {
      if (name in mocks) return mocks[name]
      if (name.startsWith('./')) return load(`src/pages/subtitles/${name.slice(2)}.ts`, mocks)
      return require(name)
    },
    Date, Set,
  }, { filename })
  return module.exports
}

const file = (id, overrides = {}) => ({
  id, original_path: `${id}.srt`, original_name: `${id}.srt`, extension: 'srt',
  language: 'chs', language_source: 'filename', episode_number: 1,
  video_name: `${id}.mkv`, final_name: `${id}.chs.srt`, size: 12, sha256: id,
  status: 'READY', conflict_reason: null, warnings: [], ...overrides,
})
const remote = (id, overrides = {}) => file(id, { status: 'CONFLICT', conflict_reason: 'REMOTE_EXISTS', ...overrides })
const preparation = (files, overrides = {}) => ({
  id: 'preview-1', target_id: 'account-1', target_path: '/media/show',
  expires_at: new Date(Date.now() + 60_000).toISOString(), files,
  skipped_entries: [], warnings: [], ...overrides,
})
const plain = (value) => JSON.parse(JSON.stringify(value))

function mount(preview, initialPending = false) {
  const states = []
  let cursor = 0
  let props = { preparation: preview, pending: initialPending, onCommit: (files) => commits.push(plain(files)), onCancel() {} }
  const commits = []
  const { SubtitlePreparationPreview } = load('src/pages/subtitles/preparation-preview.tsx', {
    react: {
      useState(initial) {
        const index = cursor++
        if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
        return [states[index], (update) => { states[index] = typeof update === 'function' ? update(states[index]) : update }]
      },
      useEffect() {},
    },
    '@/components/ui/button': { Button: ({ children, ...rest }) => React.createElement('button', rest, children) },
    '@/components/ui/form-control': { SelectControl: ({ children, ...rest }) => React.createElement('select', rest, children) },
    'lucide-react': { RefreshCcw: () => null },
  })
  let tree
  function render(updates = {}) {
    props = { ...props, ...updates }
    cursor = 0
    tree = SubtitlePreparationPreview(props)
    return tree
  }
  function nodes() {
    const all = []
    function walk(node) {
      if (Array.isArray(node)) return node.forEach(walk)
      if (!React.isValidElement(node)) return
      all.push(node)
      walk(node.props.children)
    }
    walk(tree)
    return all
  }
  function checkbox(id) {
    return nodes().find((node) => node.type === 'input' && node.props['aria-label']?.endsWith(`${id}.srt`))
  }
  function toggle(id, checked) {
    const input = checkbox(id)
    assert.ok(input, `checkbox for ${id}`)
    assert.equal(Boolean(input.props.disabled), false)
    input.props.onChange({ target: { checked } })
    render()
  }
  function language(index, value) {
    const select = nodes().find((node) => node.props.id === `subtitle-language-${index}` && node.props.onChange)
    select.props.onChange({ target: { value } })
    render()
  }
  const submit = () => nodes().find((node) => node.props.onClick && node.props.variant !== 'outline')
  render()
  return { render, nodes, checkbox, toggle, language, submit, commits, markup: () => renderToStaticMarkup(tree) }
}

test('default selects only READY and never grants overwrite; replacement has one labelled checkbox and exact target', () => {
  const ui = mount(preparation([file('new'), remote('old')]))
  assert.equal(ui.checkbox('new').props.checked, true)
  assert.equal(ui.checkbox('old').props.checked, false)
  assert.match(ui.checkbox('old').props['aria-label'], /替换/)
  assert.equal(ui.nodes().filter((node) => node.type === 'input' && node.props.type === 'checkbox').length, 2)
  assert.match(ui.markup(), /\/media\/show\/old.chs.srt/)
  ui.submit().props.onClick()
  assert.deepEqual(ui.commits, [[{ id: 'new' }]])
})

test('mixed batch authorizes only explicitly selected existing files; cancellation removes consent', () => {
  const ui = mount(preparation([file('new'), remote('old'), remote('keep')]))
  ui.toggle('old', true)
  assert.equal(ui.submit().props.disabled, false)
  ui.submit().props.onClick()
  assert.deepEqual(ui.commits[0], [{ id: 'new' }, { id: 'old', overwrite: true }])
  ui.toggle('old', false)
  ui.submit().props.onClick()
  assert.deepEqual(ui.commits[1], [{ id: 'new' }])
})

test('changing language revokes replacement and disables consent until original language restored', () => {
  const ui = mount(preparation([remote('old')]))
  ui.toggle('old', true)
  ui.language(0, 'cht')
  assert.equal(ui.checkbox('old').props.checked, false)
  assert.equal(ui.checkbox('old').props.disabled, true)
  assert.equal(ui.submit().props.disabled, true)
  assert.match(ui.markup(), /恢复原语言|重新.*预览/)
  ui.language(0, 'chs')
  assert.equal(ui.checkbox('old').props.checked, false)
  assert.equal(ui.checkbox('old').props.disabled, false)
  ui.toggle('old', true)
  ui.submit().props.onClick()
  assert.equal(ui.commits[0][0].overwrite, true)
})

test('pending and expired previews disable selection, language and submission, including direct click callback', () => {
  for (const [preview, pending] of [
    [preparation([file('new'), remote('old')]), true],
    [preparation([file('new'), remote('old')], { expires_at: new Date(0).toISOString() }), false],
  ]) {
    const ui = mount(preview, pending)
    for (const node of ui.nodes().filter((node) => node.type === 'input' || node.props.id?.startsWith('subtitle-language-'))) {
      assert.equal(node.props.disabled, true)
    }
    assert.equal(ui.submit().props.disabled, true)
    ui.submit().props.onClick()
    assert.deepEqual(ui.commits, [])
  }
})

test('duplicate candidate behavior stays selectable but blocks duplicate target submissions', () => {
  const candidate = file('second', { status: 'CONFLICT', conflict_reason: 'DUPLICATE_CANDIDATE', video_name: 'first.mkv' })
  const ui = mount(preparation([file('first'), candidate]))
  ui.toggle('second', true)
  assert.equal(ui.submit().props.disabled, true)
  ui.language(1, 'cht')
  assert.equal(ui.submit().props.disabled, false)
  ui.submit().props.onClick()
  assert.deepEqual(ui.commits[0], [{ id: 'first' }, { id: 'second', language: 'cht' }])
})

test('shared page guard rejects unauthorized or retargeted replacement, duplicates, expired and pending', () => {
  const { canCommitSubtitleFiles } = load('src/pages/subtitles/preparation-commit.ts')
  const preview = preparation([file('new'), remote('old'), file('unmatched', { status: 'UNMATCHED' })])
  assert.equal(canCommitSubtitleFiles(preview, [{ id: 'new' }, { id: 'old', overwrite: true }]), true)
  for (const files of [
    [], [{ id: 'missing' }], [{ id: 'old' }], [{ id: 'new', overwrite: true }],
    [{ id: 'old', overwrite: true, language: 'cht' }],
    [{ id: 'old', overwrite: true, video_name: 'other.mkv' }],
    [{ id: 'unmatched', overwrite: true }], [{ id: 'new' }, { id: 'new' }],
  ]) assert.equal(canCommitSubtitleFiles(preview, files), false, JSON.stringify(files))
  assert.equal(canCommitSubtitleFiles(preview, [{ id: 'new' }], true), false)
  assert.equal(canCommitSubtitleFiles({ ...preview, expires_at: new Date(0).toISOString() }, [{ id: 'new' }]), false)
  assert.equal(canCommitSubtitleFiles({ ...preview, expires_at: 'invalid' }, [{ id: 'new' }]), false)
})

test('API sends replacement only per file and page uses shared guard', async () => {
  let request
  const { commitSubtitlePreparation } = load('src/lib/api/subtitles.ts', {
    '@/lib/java-api': { javaApiClient: { post: async (...args) => { request = args; return { data: { code: 200, data: { id: 'upload' } } } } } },
  })
  await commitSubtitlePreparation('preview-1', [{ id: 'new' }, { id: 'old', overwrite: true }])
  assert.deepEqual(plain(request[1]), { files: [{ id: 'new' }, { id: 'old', overwrite: true }] })
  const page = readFileSync(new URL('src/pages/subtitles/index.tsx', root), 'utf8')
  assert.match(page, /if \(!canCommitSubtitleFiles\(preparation, files\)\) return/)
})
