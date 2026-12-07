/**
 * e2e:sim 的 webServer 入口（跨平台，避免 POSIX `VAR=1 cmd` 前缀在 cmd.exe 下失败）：
 * 设好仿真环境变量后以编程方式起 vite dev server。
 * 用法：node scripts/sim-vite-server.mjs（playwright.sim.config.ts 的 webServer.command）
 */
import { fileURLToPath } from 'node:url'
process.env.RSIOT_SIM = '1'
process.env.SIM_PORT = process.env.SIM_PORT ?? '21095'
process.env.SIM_INTERVAL = process.env.SIM_INTERVAL ?? '500'

const { createServer } = await import('vite')
// Windows 下 URL.pathname 会带前导斜杠（/D:/...）——必须 fileURLToPath，否则 vite 拼成 D:\D:\
const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url))
const server = await createServer({ configFile })
await server.listen(5295, '127.0.0.1')
console.log('[sim-e2e] vite on http://127.0.0.1:5295 (sim backend ' + process.env.SIM_PORT + ')')
