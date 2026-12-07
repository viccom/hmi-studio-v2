/**
 * 仿真后端启动器（scripts/ 下，vite 插件与独立进程共用）。
 *
 * 为什么先 esbuild 打包再 import：vite 默认不转译 node_modules 与插件里 import 的 .ts——
 * 把 src/mock-backend/{server,seed,store,realtime}.ts 及其画面生成器依赖链打成单文件 ESM
 * 临时产物（node_modules/.cache/hmi-sim/），纯 node 即可运行。three 打进 bundle
 * （three 自带 ESM 构建，esbuild 直接内联；node_modules 是依赖，不算污染源码树）。
 *
 * 用法：
 *   node scripts/sim-server.mjs [--port 21000] [--interval 1000] [--command-ack 300]
 * 编程用法（vite 插件）：const { url, stop } = await startSim({ port, interval })
 */
import { build } from 'esbuild'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const REPO = path.resolve(import.meta.dirname, '..')
const ENTRY = path.join(REPO, 'src/mock-backend/entry.ts')
const OUT_DIR = path.join(REPO, 'node_modules/.cache/hmi-sim')
const OUT = path.join(OUT_DIR, 'sim-server.mjs')

let buildPromise = null

async function ensureBundle() {
  if (!buildPromise) {
    buildPromise = (async () => {
      await mkdir(OUT_DIR, { recursive: true })
      await build({
        entryPoints: [ENTRY],
        bundle: true,
        format: 'esm',
        platform: 'node',
        target: 'node22',
        outfile: OUT,
        logLevel: 'warning',
        // vue 运行时在画面生成器依赖链里不存在（纯 TS/字符串），three 直接内联
        loader: { '.ts': 'ts' },
        tsconfig: path.join(REPO, 'tsconfig.json'),
        define: { 'import.meta.env': '{}' },
      })
    })().catch((e) => { buildPromise = null; throw e })
  }
  return buildPromise
}

/**
 * 起仿真服务（同进程 import bundle——vite 插件用这个，进程随 vite 退出）。
 * @returns { url, stop }；stop 幂等
 */
export async function startSim({ port = 21000, interval = 1000, commandAckMs = 300 } = {}) {
  await ensureBundle()
  const mod = await import(pathToFileURL(OUT).href + '?t=' + Date.now())
  const handle = mod.createSimServer({ port, interval, commandAckMs })
  await new Promise((resolve, reject) => {
    handle.server.once('error', reject)
    handle.server.listen(port, '127.0.0.1', resolve)
  })
  let stopped = false
  return {
    url: `http://127.0.0.1:${port}`,
    db: handle.db,
    alarms: handle.alarms,
    nudge: handle.nudge,
    stop: async () => {
      if (stopped) return
      stopped = true
      await handle.close()
    },
  }
}

// 独立进程模式
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.dirname, 'sim-server.mjs')
if (isMain) {
  const arg = (name, dflt) => {
    const i = process.argv.indexOf(name)
    return i > -1 ? Number(process.argv[i + 1]) : dflt
  }
  const port = arg('--port', 21000)
  const h = await startSim({
    port,
    interval: arg('--interval', 1000),
    commandAckMs: arg('--command-ack', 300),
  })
  console.log(`[sim-backend] listening on ${h.url}`)
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { h.stop().finally(() => process.exit(0)) })
}
