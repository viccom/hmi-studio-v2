/**
 * `npm run dev:sim` 入口（跨平台——POSIX `VAR=1 cmd` 前缀在 cmd.exe 下失败）：
 * 设仿真环境变量后以编程方式起 vite dev server（5274，vite 插件同进程拉起 sim backend）。
 * 需要 rs-iot 在场时用普通 `npm run dev`；两条路径的应用代码完全一致（只换 proxy 目标）。
 */
import { fileURLToPath } from 'node:url'
process.env.RSIOT_SIM = '1'
process.env.SIM_PORT = process.env.SIM_PORT ?? '21000'
process.env.SIM_INTERVAL = process.env.SIM_INTERVAL ?? '1000'

const { createServer } = await import('vite')
const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url))
const server = await createServer({ configFile })
await server.listen(5274, '127.0.0.1')
server.printUrls()
console.log('[dev:sim] 登录 admin/任意口令；画面/实时/告警/命令全部来自内置仿真（不需要 rs-iot）')
