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
    Date, Set, AbortController, window: mocks.window,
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
    '@/components/ui/form-control': { SelectControl: ({ children, native: _native, ...rest }) => React.createElement('select', rest, children) },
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
  const replacementSelect = (index) => nodes().find((node) => node.props.id === `subtitle-replace-target-${index}` && node.props.onChange)
  function replace(index, value) {
    const select = replacementSelect(index)
    assert.ok(select, `replacement selector for ${index}`)
    assert.equal(Boolean(select.props.disabled), false)
    select.props.onChange({ target: { value } })
    render()
  }
  const submit = () => nodes().find((node) => node.props.onClick && node.props.variant !== 'outline')
  render()
  return { render, nodes, checkbox, toggle, language, replacementSelect, replace, submit, commits, markup: () => renderToStaticMarkup(tree) }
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
  assert.equal(ui.checkbox('old').props.disabled, true)
  assert.equal(ui.replacementSelect(0).props.value, '')
  ui.replace(0, 'old.chs.srt')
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
    for (const node of ui.nodes().filter((node) => node.type === 'input' || node.props.id?.startsWith('subtitle-language-') || node.props.id?.startsWith('subtitle-replace-target-'))) {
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

test('legacy API sends replacement only per file', async () => {
  let request
  const { commitSubtitlePreparation } = load('src/lib/api/subtitles.ts', {
    '@/lib/java-api': { javaApiClient: { post: async (...args) => { request = args; return { data: { code: 200, data: { id: 'upload' } } } } } },
  })
  await commitSubtitlePreparation('preview-1', [{ id: 'new' }, { id: 'old', overwrite: true }])
  assert.deepEqual(plain(request[1]), { files: [{ id: 'new' }, { id: 'old', overwrite: true }] })
})

test('SubHD suggests one available Chinese subtitle per video and prefers simplified Chinese', () => {
  const { suggestedSubhd } = load('src/pages/subtitles/local-selection.ts')
  const files = ['a.zh-TW.srt', 'a.zh-CN.ass', 'a.zh-CN.srt', 'b.zh-CN.srt', 'c.en.ass', 'd.und.srt', 'e.zh-TW.srt']
    .map((target, index) => ({ target, index, video: target[0], reason: index === 3 ? '已存在' : '' }))
  assert.deepEqual(plain(suggestedSubhd({ files })), [1, 6])
})

test('local selection rejects conflicts, cross-format duplicates and multi-file replacements', () => {
  const { validSelection } = load('src/pages/subtitles/local-selection.ts')
  const plan = { files: [
    { index: 0, target: 'one.zh-CN.ass', video: 'one', reason: '' },
    { index: 1, target: 'one.zh-CN.srt', video: 'one', reason: '' },
    { index: 2, target: 'one.en.srt', video: 'one', reason: '' },
    { index: 3, target: 'two.zh-CN.srt', video: 'two', reason: '已存在' },
  ] }
  assert.equal(validSelection(plan, [0, 2], false), true)
  assert.equal(validSelection(plan, [0], true), true)
  for (const ids of [[], [1, 1], [0, 1], [3], [9]]) assert.equal(validSelection(plan, ids, false), false)
  assert.equal(validSelection(plan, [0, 2], true), false)
})

test('public commit guard requires an explicit preview candidate for cross-format replacement', () => {
  const { canCommitSubtitleFiles } = load('src/pages/subtitles/preparation-commit.ts')
  const preview = preparation([remote('movie', {
    replacement_candidates: ['movie.chs.ass', 'movie.chs.srt'],
  })])
  assert.equal(canCommitSubtitleFiles(preview, [{ id: 'movie', overwrite: true }]), false)
  assert.equal(canCommitSubtitleFiles(preview, [{ id: 'movie', overwrite: true, replace_name: 'movie.chs.ass' }]), true)
  assert.equal(canCommitSubtitleFiles(preview, [{ id: 'movie', overwrite: true, replace_name: 'other.chs.ass' }]), false)
  assert.equal(canCommitSubtitleFiles(preview, [{ id: 'movie', replace_name: 'movie.chs.ass' }]), false)
})

test('single cross-format candidate shows exact old path and new name but requires the checkbox', () => {
  const ui = mount(preparation([remote('movie', { replacement_candidates: ['movie.chs.ass'] })]))
  assert.equal(ui.replacementSelect(0).props.value, 'movie.chs.ass')
  assert.equal(ui.replacementSelect(0).props.native, true)
  assert.equal(ui.checkbox('movie').props.checked, false)
  assert.equal(ui.submit().props.disabled, true)
  assert.match(ui.markup(), /\/media\/show\/movie.chs.ass/)
  assert.match(ui.markup(), /写入新文件：movie.chs.srt/)
  assert.ok(ui.nodes().some((node) => node.type === 'label' && node.props.htmlFor === ui.replacementSelect(0).props.id))
  ui.toggle('movie', true)
  ui.submit().props.onClick()
  assert.deepEqual(ui.commits, [[{ id: 'movie', overwrite: true, replace_name: 'movie.chs.ass' }]])
})

test('multiple candidates start empty and changing the target revokes existing consent', () => {
  const ui = mount(preparation([remote('movie', { replacement_candidates: ['movie.chs.ass', 'movie.chs.srt'] })]))
  assert.equal(ui.replacementSelect(0).props.value, '')
  assert.equal(ui.checkbox('movie').props.checked, false)
  assert.equal(ui.checkbox('movie').props.disabled, true)
  ui.submit().props.onClick()
  assert.deepEqual(ui.commits, [])
  ui.replace(0, 'movie.chs.ass')
  assert.equal(ui.checkbox('movie').props.checked, false)
  ui.toggle('movie', true)
  ui.replace(0, 'movie.chs.srt')
  assert.equal(ui.checkbox('movie').props.checked, false)
  assert.equal(ui.submit().props.disabled, true)
  ui.toggle('movie', true)
  ui.submit().props.onClick()
  assert.deepEqual(ui.commits, [[{ id: 'movie', overwrite: true, replace_name: 'movie.chs.srt' }]])
  ui.language(0, 'cht')
  assert.equal(ui.replacementSelect(0).props.value, '')
  assert.equal(ui.checkbox('movie').props.checked, false)
  ui.language(0, 'chs')
  assert.equal(ui.replacementSelect(0).props.value, '')
  assert.equal(ui.checkbox('movie').props.disabled, true)
})

test('public guard blocks reuse of an old target and new/old path overlap in either order', () => {
  const { canCommitSubtitleFiles } = load('src/pages/subtitles/preparation-commit.ts')
  const preview = preparation([
    remote('srt', { video_name: 'movie.mkv', final_name: 'movie.chs.srt', replacement_candidates: ['movie.chs.vtt'] }),
    remote('ass', { video_name: 'movie.mkv', final_name: 'movie.chs.ass', extension: 'ass', replacement_candidates: ['movie.chs.vtt'] }),
  ])
  const selections = [{ id: 'srt', overwrite: true, replace_name: 'movie.chs.vtt' }, { id: 'ass', overwrite: true, replace_name: 'movie.chs.vtt' }]
  assert.equal(canCommitSubtitleFiles(preview, selections), false)
  preview.files[1].replacement_candidates = ['movie.chs.srt']
  selections[1].replace_name = 'movie.chs.srt'
  assert.equal(canCommitSubtitleFiles(preview, selections), false)
  assert.equal(canCommitSubtitleFiles(preview, [...selections].reverse()), false)
  preview.files[1].replacement_candidates = ['MOVIE.CHS.SRT']
  selections[1].replace_name = 'MOVIE.CHS.SRT'
  assert.equal(canCommitSubtitleFiles(preview, selections), false)
  preview.files[1].replacement_candidates = ['movie.chs.ssa']
  selections[1].replace_name = 'movie.chs.ssa'
  assert.equal(canCommitSubtitleFiles(preview, selections), true)
})

test('UI blocks shared replacement targets and new/old overlap, including direct submission', () => {
  for (const secondTarget of ['movie.chs.vtt', 'movie.chs.srt']) {
    const ui = mount(preparation([
      remote('srt', { video_name: 'movie.mkv', final_name: 'movie.chs.srt', replacement_candidates: ['movie.chs.vtt'] }),
      remote('ass', { video_name: 'movie.mkv', final_name: 'movie.chs.ass', extension: 'ass', replacement_candidates: [secondTarget] }),
    ]))
    ui.toggle('srt', true)
    ui.toggle('ass', true)
    assert.equal(ui.submit().props.disabled, true)
    assert.match(ui.markup(), /替换目标重复、交叉/)
    ui.submit().props.onClick()
    assert.deepEqual(ui.commits, [])
    ui.toggle('ass', false)
    assert.equal(ui.submit().props.disabled, false)
  }
})

test('legacy same-name fallback stays compatible but single cross-format omission is rejected', () => {
  const { canCommitSubtitleFiles } = load('src/pages/subtitles/preparation-commit.ts')
  for (const replacement_candidates of [undefined, [], ['movie.chs.srt']]) {
    assert.equal(canCommitSubtitleFiles(preparation([remote('movie', { replacement_candidates })]), [{ id: 'movie', overwrite: true }]), true)
  }
  const preview = preparation([remote('movie', { replacement_candidates: ['movie.chs.ass'] })])
  assert.equal(canCommitSubtitleFiles(preview, [{ id: 'movie', overwrite: true }]), false)
  assert.equal(canCommitSubtitleFiles(preview, [{ id: 'movie', overwrite: true, replace_name: '' }]), false)
  assert.equal(canCommitSubtitleFiles(preview, [{ id: 'movie', overwrite: true, replace_name: 'movie.chs.ass', video_name: 'changed.mkv' }]), false)
})

test('API preserves explicit cross-format replace_name with per-file overwrite', async () => {
  let request
  const { commitSubtitlePreparation } = load('src/lib/api/subtitles.ts', {
    '@/lib/java-api': { javaApiClient: { post: async (...args) => { request = args; return { data: { code: 200, data: { id: 'upload' } } } } } },
  })
  const files = [{ id: 'new' }, { id: 'movie', overwrite: true, replace_name: 'movie.chs.ass' }]
  await commitSubtitlePreparation('preview-1', files)
  assert.deepEqual(plain(request[1]), { files })
})

test('SelectControl native mode renders a labelled native select with the empty option intact', () => {
  const { SelectControl } = load('src/components/ui/form-control.tsx', {
    '@/lib/utils': { cn: (...values) => values.filter(Boolean).join(' ') },
  })
  const markup = renderToStaticMarkup(React.createElement('div', null,
    React.createElement('label', { htmlFor: 'replacement-target' }, '替换目标'),
    React.createElement(SelectControl, { native: true, id: 'replacement-target', value: '', onChange() {} },
      React.createElement('option', { value: '' }, '保留已有字幕'),
      React.createElement('option', { value: 'movie.chs.ass' }, 'movie.chs.ass'),
    ),
  ))
  assert.match(markup, /<label for="replacement-target">/)
  assert.match(markup, /<select[^>]*id="replacement-target"/)
  assert.match(markup, /<option value="" selected="">保留已有字幕/)
  assert.doesNotMatch(markup, /role="combobox"/)
})

test('new writes also cannot overlap a replacement target, including language-renamed writes', () => {
  const { canCommitSubtitleFiles } = load('src/pages/subtitles/preparation-commit.ts')
  for (const language of [undefined, 'cht']) {
    const oldName = language ? 'movie.zh-TW.srt' : 'movie.chs.srt'
    const preview = preparation([
      file('new', { video_name: 'movie.mkv', final_name: 'movie.chs.srt' }),
      remote('replace', { extension: 'ass', final_name: 'movie.chs.ass', replacement_candidates: [oldName] }),
    ])
    const files = [
      { id: 'new', ...(language ? { language } : {}) },
      { id: 'replace', overwrite: true, replace_name: oldName },
    ]
    assert.equal(canCommitSubtitleFiles(preview, files), false)
    assert.equal(canCommitSubtitleFiles(preview, [...files].reverse()), false)
  }
})

test('targeted defaults never replace, explicit mode requires a unique original and candidate', () => {
  const { recommended, chooseRow } = load('src/pages/subtitles/local-selection.ts')
  const files = ['a', 'b', 'c', 'd', 'd'].map((video, index) => ({
    index, video, target: video + '.zh-CN.srt', reason: index ? '已有' : '',
    replaceIds: index === 2 ? ['first', 'second'] : ['old' + index], autoReplace: index !== 2,
  }))
  const plan = { files }
  assert.deepEqual(plain(recommended(plan, '仅补充缺失')), { 0: '' })
  assert.deepEqual(plain(recommended(plan, '替换同语言')), { 0: '', 1: 'old1' })
  assert.deepEqual(plain(recommended(plan, '手动选择')), {})
  assert.deepEqual(plain(chooseRow({ 3: 'old3' }, plan, files[4], 'old4')), { 4: 'old4' })
  assert.deepEqual(plain(chooseRow({ 2: 'second' }, plan, files[2])), {})
})

test('targeted submit and deletion send only explicitly selected versions', async () => {
  const calls = []
  const api = load('src/lib/api/local-subtitles.ts', {
    '@/lib/java-api': { javaApiClient: { post: async (url, body) => {
      calls.push([url,body])
      return {data:{code:200,data:{completed:1,warnings:[]}}}
    } } },
  })
  await api.commit('p', [0, 2], [{index:2,file:'old'}])
  await api.removeBatch({library:'tv',id:'2'}, 'episode', ['one','two'])
  assert.deepEqual(plain(calls), [
    ['/api/v1/subtitles/local/commit', {id:'p',indexes:[0,2],replacements:[{index:2,file:'old'}]}],
    ['/api/v1/subtitles/local/tv/2/episode/remove',{files:['one','two']}],
  ])
})

test('targeted preview counts shared originals separately from video coverage', () => {
  const { TargetPreview } = load('src/pages/subtitles/target-preview.tsx', {
    '@/components/ui/button': { Button: 'button' },
    '@/components/ui/form-control': { SelectControl: 'select' },
    '@/lib/api/local-subtitles': {}, '@/lib/java-api': {},
  })
  const group = Array.from({ length: 20 }, (_, i) => ({
    id: String(i), season: 1, episode: Math.floor(i / 2) + 1, files: [],
    name: '少年法庭 - E' + (Math.floor(i / 2) + 1) + ' - ' + (i % 2 ? '1080p' : '2160p') + '.strm',
  }))
  const files = group.map((v, index) => ({
    video: v.id, index, target: v.episode + '.zh-CN.srt', original: v.episode + '.srt',
    originalIndex: v.episode - 1, language: 'zh-CN', reason: '', replaceIds: [],
  }))
  const html = renderToStaticMarkup(React.createElement(TargetPreview, {
    group, canEdit: true, plan: { files, skipped: [] },
  }))
  assert.match(html, /预计外挂中文覆盖 20\/20 个视频/)
  assert.match(html, /确认补充 10 份/)
  assert.match(html, /保存 10 份原件/)
  assert.match(html, /1080p/)
  assert.match(html, /2160p/)
})

test('targeted preview orders episodes and separates unmatched from remaining Chinese gaps', () => {
  const { TargetPreview } = load('src/pages/subtitles/target-preview.tsx', {
    '@/components/ui/button': { Button: 'button' },
    '@/components/ui/form-control': { SelectControl: 'select' },
    '@/lib/api/local-subtitles': {}, '@/lib/java-api': {},
  })
  const group = [1,2,3].map(episode => ({ id: String(episode), season: 1, episode, files: [] }))
  const files = ['2','1'].map((video,index)=>({
    video,index,target:video+'.zh-CN.srt',original:video+'.srt',language:'zh-CN',
    reason: index ? '目标冲突' : '', replaceIds:[],
  }))
  const render = canEdit => renderToStaticMarkup(React.createElement(TargetPreview, {
    group, canEdit, plan: {files, skipped:[]},
  }))
  const html = render(true)
  assert.match(html,/预计外挂中文覆盖 1\/3 个视频 · 本包未匹配 1/)
  assert.match(html,/仍缺外挂中文 · S01E01、S01E03/)
  assert.ok(html.indexOf('<strong class="min-w-0 break-all">S01E01') < html.indexOf('<strong class="min-w-0 break-all">S01E02'))
  assert.match(html,/替换同语言/)
  assert.doesNotMatch(render(false),/替换同语言/)
})

test('pending polling starts immediately and repeats every four seconds, skips in-flight ticks, retries and drops late responses', async () => {
  let tick, finish, calls = 0, cleared = false, signal
  const { pollPending } = load('src/pages/subtitles/subtitle-poll.ts', {
    window: {
      setInterval(fn, ms) { assert.equal(ms, 4000); tick = fn; return 42 },
      clearInterval(timer) { assert.equal(timer, 42); cleared = true },
    },
  })
  const results = []
  const stop = pollPending(async s => {
    signal = s
    if (++calls === 1) throw new Error('temporary')
    return new Promise(resolve => { finish = resolve })
  }, value => results.push(value), err => results.push(err.message))
  assert.equal(calls, 1)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(results, ['temporary'])
  const first = tick()
  await tick()
  assert.equal(calls, 2)
  finish('updated')
  await first
  const late = tick()
  stop()
  assert.ok(cleared && signal.aborted)
  finish('stale')
  await late
  assert.deepEqual(results, ['temporary', 'updated'])
})

test('SubHD manual confirmation gates fallback, switching and re-search, while ASSRT previews automatically', async () => {
  const calls = []
  const cards = [{id:'first'},{id:'second'}]
  const titles = []
  let empty = true
  const { useSubtitleSearch } = load('src/pages/subtitles/use-subtitle-search.ts', {
    react: {
      useRef: current => ({current}), useState: v => [v, () => {}],
      useEffect: () => {}, useCallback: fn => fn,
    },
    '@/lib/java-api': { getJavaErrorMessage: () => '' },
    '@/lib/api/local-subtitles': {
      searchSources: async (_, __, site, signal, keyword) => {
        titles.push(keyword)
        return site === 'assrt' && empty ? [] : cards
      },
      previewSource: async (_, __, site, id, automatic) => {
        calls.push([site, id, automatic])
        return {id, files:[{video:'v'}]}
      },
      discard: async () => {},
    },
  })
  const {fetchSource} = useSubtitleSearch({}, {id:'v'})
  await fetchSource()
  await fetchSource('subhd')
  await fetchSource('subhd', cards[1])
  await fetchSource('subhd', cards[0])
  assert.deepEqual(calls, [])
  await fetchSource('subhd', cards[1], true)
  await fetchSource('subhd', cards[0])
  await fetchSource('subhd', cards[1])
  await fetchSource('subhd')
  assert.deepEqual(calls, [['subhd','second',false]])
  empty = false
  await fetchSource()
  assert.deepEqual(calls[1], ['assrt','first',true])
  await fetchSource('subhd', undefined, false, ' 我的解放日志 ')
  await fetchSource('assrt')
  await fetchSource('subhd', undefined, false, ' ')
  assert.deepEqual(titles.slice(-3), ['我的解放日志', '我的解放日志', ''])
})
