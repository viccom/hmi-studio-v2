/**
 * screen-assets 的 **Node 可导入性**门禁。
 *
 * 为什么有这条：`src/mock-backend/seed.ts`（仿真后端，跑在 Node 里）会 import
 * `src/screen-assets/*` 来生成内置画面。screen-assets 里若**以值的方式**引入浏览器专用模块
 * （`src/lib/api.ts` / `src/lib/theme.ts`——两者都在模块顶层摸 `localStorage` / `document`），
 * 仿真后端一启动就炸：
 *
 *   TypeError: Cannot read properties of undefined (reading 'getItem')
 *     at migrateLegacyTokenKey (…/sim-server.mjs:4719:21)
 *
 * 这个坑踩过一次（2026-12-14 画布换浅底时，为拿 `CANVAS_BG` 把 `import type` 改成了值导入）。
 * 本文件做**静态 import 图**检查：沿值导入闭包走一遍，命中浏览器全局模块即红。
 *
 * 关键点：只跟**值导入**。`import type { ScreenDoc } from '../lib/screens'` 编译期被擦除，
 * 不会进 Node 包——所以 screen-assets 仍可自由引用 lib 的**类型**。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..', '..')
const ASSETS = path.join(ROOT, 'src', 'screen-assets')

/** 浏览器全局副作用模块：模块顶层摸 localStorage / document / window */
const BROWSER_ONLY = new Set([
  path.join(ROOT, 'src', 'lib', 'api.ts'),
  path.join(ROOT, 'src', 'lib', 'theme.ts'),
])

/** 解析 import 语句 → 值导入的相对路径（跳过 type-only） */
function valueImports(file: string): string[] {
  const src = readFileSync(file, 'utf8')
  const out: string[] = []
  const re = /^\s*import\s+(type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(src)) !== null) {
    if (m[1]) continue // import type ... —— 纯类型，编译期擦除
    const clause = m[2].trim()
    // `import { type A, type B }` 全是 type → 仍属类型导入
    const named = clause.match(/^\{([\s\S]*)\}$/)
    if (named) {
      const specs = named[1].split(',').map((s) => s.trim()).filter(Boolean)
      if (specs.length > 0 && specs.every((s) => s.startsWith('type '))) continue
    }
    out.push(m[3])
  }
  return out
}

/** 相对路径解析 → 仓库内的 .ts 绝对路径 */
function resolveSpec(fromFile: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null
  const base = path.resolve(path.dirname(fromFile), spec)
  for (const cand of [base, `${base}.ts`, path.join(base, 'index.ts')]) {
    if (existsSync(cand) && statSync(cand).isFile()) return cand
  }
  return null
}

/** 从 screen-assets 出发，沿值导入闭包收集全部可达模块 */
function reachableFromAssets(): Set<string> {
  const seeds = readdirSync(ASSETS)
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .map((f) => path.join(ASSETS, f))
  const seen = new Set<string>()
  const queue = [...seeds]
  while (queue.length > 0) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    for (const spec of valueImports(file)) {
      const abs = resolveSpec(file, spec)
      if (abs && !seen.has(abs)) queue.push(abs)
    }
  }
  return seen
}

describe('screen-assets 模块图门禁（仿真后端在 Node 里跑）', () => {
  const reachable = reachableFromAssets()

  it('值导入闭包里不得出现浏览器全局副作用模块', () => {
    const hits = [...reachable].filter((f) => BROWSER_ONLY.has(f)).map((f) => path.relative(ROOT, f))
    expect(hits).toEqual([])
  })

  it('可达模块里不得直接出现 localStorage / document / window 顶层访问', () => {
    const hits: string[] = []
    for (const file of reachable) {
      // 先剥注释——文档里写 `window.dispatchEvent(...)` 只是说明，不是真的顶层访问
      const src = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
      if (/\blocalStorage\b|\bdocument\.\w|\bwindow\./.test(src)) hits.push(path.relative(ROOT, file))
    }
    expect(hits).toEqual([])
  })
})
