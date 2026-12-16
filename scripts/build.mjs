/**
 * 跨平台生产构建入口。
 *
 * npm 在 Windows 下用 cmd 执行脚本，不识别 POSIX 的 `VAR=... command` 前缀；
 * 这里在调用 Vite 前设置与旧脚本相同的构建期变量。
 */
import { fileURLToPath } from 'node:url'

process.env.VITE_API_BASE = '/api/rsiot'
process.env.VITE_LOGIN_PATH = '/api/gw/login'

const { build } = await import('vite')

await build({
  root: fileURLToPath(new URL('..', import.meta.url)),
})
