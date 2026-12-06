import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

// Exercise the real API module without Vite's import.meta.env or network calls.
function apiHarness() {
  const calls: Array<{ path: string; payload: unknown; options?: { signal?: AbortSignal; timeout?: number } }> = []
  let result: unknown = { media_type: 'ANIME', id: 'anime-task' }
  let code = 200
  const exports: Record<string, (...args: unknown[]) => Promise<unknown>> = {}
  const javaApi = {
    javaApiClient: {
      post: async (path: string, payload: unknown, options?: { signal?: AbortSignal; timeout?: number }) => {
        calls.push({ path, payload, options })
        return { data: { code, data: result, message: '动漫预览失败' } }
      },
    },
    getJavaErrorMessage: (error: Error) => error.message,
  }
  const compiled = ts.transpileModule(source('lib/api/quark-ingest.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  runInNewContext(compiled, {
    exports,
    require: (name: string) => {
      assert.equal(name, '@/lib/java-api')
      return javaApi
    },
  })
  return { api: exports, calls, fail: () => { code = 400; result = null } }
}

const seasonPayload = {
  share_url: 'https://pan.quark.cn/s/anime123',
  title: '测试动漫',
  original_title: 'Anime title',
  season_number: 2,
  tmdb_id: 123,
}
const multiPayload = {
  share_url: seasonPayload.share_url,
  title: seasonPayload.title,
  original_title: seasonPayload.original_title,
  tmdb_id: seasonPayload.tmdb_id,
  preview_id: 'preview-anime',
  follow_updates_enabled: false,
  source_type: 'PANSOU_SEARCH',
  sources: [{ source_candidate_id: 'source-1', season_number: 2, ignored: false, follow_updates: false, files: [] }],
}

test('anime uses all five dedicated ingest routes with unchanged series-shaped payloads', async () => {
  const { api, calls } = apiHarness()
  const controller = new AbortController()
  const results = [
    await api.createAnimeQuarkIngestTask(seasonPayload),
    await api.previewAnimeQuarkIngest(seasonPayload, controller.signal),
    await api.previewQuarkShareTree('anime', multiPayload, controller.signal),
    await api.previewQuarkMultiSourcePlan('anime', multiPayload, controller.signal),
    await api.createQuarkMultiSourceTasks('anime', multiPayload),
  ]
  assert.deepEqual(calls.map(call => call.path), [
    '/api/v1/quark-ingest/anime/tasks',
    '/api/v1/quark-ingest/anime/preview',
    '/api/v1/quark-ingest/anime/tree-preview',
    '/api/v1/quark-ingest/anime/plan-preview',
    '/api/v1/quark-ingest/anime/batch-tasks',
  ])
  assert.equal(calls[0].payload, seasonPayload)
  assert.equal(calls[1].payload, seasonPayload)
  for (const call of calls.slice(2)) assert.equal(call.payload, multiPayload)
  for (const call of calls.slice(1, 4)) {
    assert.equal(call.options?.signal, controller.signal)
    assert.equal(call.options?.timeout, 30_000)
  }
  for (const result of results) assert.equal((result as { media_type: string }).media_type, 'ANIME')
})

test('series and variety keep their original single and multi-source endpoints', async () => {
  const { api, calls } = apiHarness()
  for (const [mediaType, name] of [['series', 'Series'], ['variety', 'Variety']]) {
    await api[`create${name}QuarkIngestTask`](seasonPayload)
    await api[`preview${name}QuarkIngest`](seasonPayload)
    await api.previewQuarkShareTree(mediaType, multiPayload)
    await api.previewQuarkMultiSourcePlan(mediaType, multiPayload)
    await api.createQuarkMultiSourceTasks(mediaType, multiPayload)
    assert.deepEqual(calls.splice(0).map(call => call.path),
      ['tasks', 'preview', 'tree-preview', 'plan-preview', 'batch-tasks']
        .map(action => `/api/v1/quark-ingest/${mediaType}/${action}`))
  }
})

test('anime preview and task failures stay visible and are never retried automatically', async () => {
  const { api, calls, fail } = apiHarness()
  fail()
  await assert.rejects(api.previewAnimeQuarkIngest(seasonPayload), /动漫预览失败/)
  await assert.rejects(api.createQuarkMultiSourceTasks('anime', multiPayload), /动漫预览失败/)
  assert.equal(calls.length, 2)
})

test('Quark anime has a 44px accessible category and uses existing TV catalog search', () => {
  const categories = source('components/resources/category-switch.tsx')
  const quarkOptions = categories.split('const quarkCategoryOptions')[1].split('export function')[0]
  assert.match(quarkOptions, /label: '动漫', value: 'anime'/)
  assert.match(categories, /min-h-\[44px\]/)
  assert.match(categories, /role="tab"/)
  assert.match(categories, /aria-selected=\{isActive\}/)
  const page = source('pages/resources/index.tsx')
  assert.match(page, /const activeSearchHandler =\s*activeCategory === 'anime'\s*\? searchSeries\s*:\s*categorySearchHandlers\[activeCategory\]/)
  assert.match(page, /if \(activeReleaseSource === 'quark'\)\s*\{?\s*activeAnimeResourceMode = DEFAULT_ANIME_RESOURCE_MODE/)
  assert.doesNotMatch(page, /nextSource === 'quark' && category === 'anime'\s*\? 'movie'/)
  assert.equal((page.match(/category === 'anime'\s*\? 'ANIME'/g) ?? []).length >= 2, true)
  const resourcesApi = source('lib/api/resources.ts')
  assert.match(resourcesApi, /\/api\/v1\/resources\/series\/search/)
  assert.match(resourcesApi, /\/api\/v1\/resources\/quark\/releases\/search/)
})

test('publish context preserves Quark anime and reuses seasonal preview and safety gates', () => {
  const publish = source('pages/resources/publish.tsx')
  assert.match(publish, /const releaseSource =\s*retryContextState.context\s*\? 'prowlarr'/)
  assert.match(publish, /isAnimeSeason \? 'ANIME' : 'SERIES'/)
  assert.match(publish, /releaseSource === 'quark' && !retryContextState.context \? \(/)
  assert.doesNotMatch(publish, /releaseSource === 'quark'[^\n]*!isAnimeSeason/)
  const release = source('components/resources/quark-release-panel.tsx')
  assert.match(release, /targetMediaType === 'ANIME' \? 'anime'/)
  assert.match(release, /window\.confirm\(/)
  assert.match(release, /sourceType="PANSOU_SEARCH"/)
  const workspace = source('components/quark-ingest/quark-season-ingest-workspace.tsx')
  assert.match(workspace, /mediaType: 'series' \| 'variety' \| 'anime'/)
  assert.match(workspace, /previewQuarkShareTree\(mediaType/)
  assert.match(workspace, /previewQuarkMultiSourcePlan\(mediaType/)
  assert.match(workspace, /if \(!planReady\)/)
  assert.match(workspace, /createQuarkMultiSourceTasks\(mediaType/)
  assert.doesNotMatch(workspace, /magnet-ingest|subscribeAnime/)
})

test('task-center category, filter, detail and response contracts retain ANIME', () => {
  assert.match(source('types/quark-task-center.ts'), /QuarkTaskCenterProductType = [^\n]*'ANIME'/)
  const panel = source('components/task-center/quark-task-center-panel.tsx')
  assert.match(panel, /ANIME: '动漫'/)
  assert.match(panel, /<option value="ANIME">动漫<\/option>/)
  assert.match(source('pages/tasks/quark-detail.tsx'), /detail.product_type === 'ANIME' \? '动漫 · Quark 入库'/)
  const types = source('types/quark-ingest.ts')
  const mediaTypes = types.split('\n').filter(line => line.includes('media_type:'))
  assert.equal(mediaTypes.length, 4)
  for (const line of mediaTypes) assert.match(line, /'ANIME'/)
})
