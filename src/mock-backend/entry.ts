/**
 * esbuild 入口（scripts/sim-server.mjs 打包这个文件）：透出 server 工厂，
 * 统一返回 { server, db, alarms, nudge, close }（close 会清定时器/收尾 SSE 连接）。
 */
export { createSimServer, startSimServer } from './server'
export { MockDb, HttpError } from './store'
