import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const source = readFileSync(new URL('../src/pages/tasks/detail.tsx', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
})

test('离开任务详情时不会将 scrollTo 返回的 Promise 当作清理函数', () => {
  const scrolls = []
  const effects = []
  const react = {
    useContext: () => ({}), useRef: current => ({ current }),
    useState: value => [typeof value === 'function' ? value() : value, () => {}],
    useEffect: () => {}, useCallback: fn => fn,
    useLayoutEffect: fn => effects.push(fn),
  }
  const mocks = {
    react,
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props }), jsxs: () => null },
    'react-router-dom': { useParams: () => ({ taskType: 'movie', taskId: '1' }), useNavigate: () => {}, useLocation: () => ({}) },
    '@/lib/use-auth': { useAuth: () => ({}) },
  }
  const exports = {}
  runInNewContext(outputText, {
    exports, require: name => mocks[name] ?? {},
    document: { visibilityState: 'visible' },
    window: { scrollTo: async (...args) => { scrolls.push(args) } },
  })
  const page = exports.TaskCenterDetailPage()
  page.type(page.props)
  const cleanups = effects.map(effect => effect())
  assert.deepEqual(scrolls, [[0, 0]])
  for (const cleanup of cleanups) if (cleanup !== undefined) cleanup()
})
