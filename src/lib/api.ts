/**
 * rs-iot REST 客户端：JWT 头自动注入 + 非 2xx 抛 ApiError + 401 回调（登出跳转）。
 * base 传 '' 时走同源（vite proxy / gateway 部署两种形态都覆盖）；
 * 缺省 base = endpoints.API_BASE（T18 gateway 部署 build 烘入 '/api/rsiot'）。
 * 契约标注（Phase 3，类型级零运行时）：api() 返回面 = contract/index.ts 的 RestClient
 * （get/post/put/del → Promise<unknown>，非 2xx 统一 ApiError）。
 */
import { API_BASE } from './endpoints'
import type { RestClient } from './contract'

export class ApiError extends Error {
  constructor(readonly status: number, readonly body: unknown, message?: string) {
    super(message ?? `api ${status}`)
  }
}

export interface ApiOptions { base?: string; onUnauthorized?: () => void }

// 全局 401 兜底（main.ts 接线：清 token 回登录页）；api({onUnauthorized}) 显式传入者优先
let defaultOnUnauthorized: (() => void) | undefined
export function setOnUnauthorized(fn: (() => void) | undefined): void {
  defaultOnUnauthorized = fn
}

// 统一会话键（与 rs-iot 控制台共享，同源两 SPA 一次登录互通）：webhmi_token 是
// JWT 镜像——权威凭证是 login 下发的 HttpOnly cookie（fetch/EventSource 同源自动携带），
// 镜像做守卫判据与 Bearer 注入。旧键一次性迁移（hmi_* / rsiot_* → webhmi_*）。
const TOKEN_KEY = 'webhmi_token'
;(function migrateLegacyTokenKey(): void {
  if (!localStorage.getItem(TOKEN_KEY)) {
    const legacy = localStorage.getItem('hmi_token') ?? localStorage.getItem('rsiot_token')
    if (legacy) localStorage.setItem(TOKEN_KEY, legacy)
  }
  localStorage.removeItem('hmi_token')
  localStorage.removeItem('rsiot_token')
})()
export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

async function parseBody(res: Response): Promise<unknown> {
  const text = await res.text()
  try { return text ? JSON.parse(text) : null } catch { return text }
}

async function request(opts: ApiOptions, method: string, path: string, body?: unknown): Promise<unknown> {
  const token = tokenStore.get()
  // REST 15s 上限：登录/保存等 UI 路径不因后端僵死无限挂起（超时抛 AbortError，按既有
  // 网络错误路径被调用方 catch）；SSE 探测有自身 5s 超时（sse.ts），不走此通道
  const signal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
    ? AbortSignal.timeout(15_000)
    : undefined
  const res = await fetch((opts.base ?? API_BASE) + path, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  })
  if (res.status === 401) { (opts.onUnauthorized ?? defaultOnUnauthorized)?.(); throw new ApiError(401, await parseBody(res), 'unauthorized') }
  if (!res.ok) throw new ApiError(res.status, await parseBody(res))
  return parseBody(res)
}

export function api(opts: ApiOptions = {}): RestClient {
  return {
    get: (p: string) => request(opts, 'GET', p),
    post: (p: string, b?: unknown) => request(opts, 'POST', p, b),
    put: (p: string, b?: unknown) => request(opts, 'PUT', p, b),
    del: (p: string) => request(opts, 'DELETE', p),
  }
}
