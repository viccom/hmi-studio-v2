import type { Page } from '@playwright/test'

// hmi-studio-v2 e2e helpers
// 关键隔离约定（红队审查结论）：
//  1. 后端是 rs-iot :20000（:8790 是 safebot-agentd，不是 rs-iot）
//  2. 只用 e2e-v2-* 命名空间，绝不 PUT/DELETE 长期资产（water-demo-m3 / iot-* 等）
//  3. 不跑 hmi-studio 的 globalSetup（它会无条件覆盖 27 个 protected slug）

export const RSIOT = process.env.RSIOT_BASE ?? 'http://127.0.0.1:20000'
export const V2_PREFIX = 'e2e-v2-'

export async function rsiotLogin(): Promise<{ token: string }> {
  const res = await fetch(`${RSIOT}/api/v1/user/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user_id: 'admin', pass: 'admin' }),
  })
  if (!res.ok) throw new Error(`rsiotLogin: rs-iot ${res.status}`)
  return (await res.json()) as { token: string }
}

async function authedFetch(path: string, init?: RequestInit): Promise<Response> {
  const { token } = await rsiotLogin()
  return fetch(`${RSIOT}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...init?.headers },
  })
}

/** 登录态注入：localStorage Bearer + cookie（SSE 依赖 cookie；domain 与 baseURL host 一致） */
export async function loginAsAdmin(page: Page): Promise<void> {
  const { token } = await rsiotLogin()
  await page.addInitScript(
    ([t]) => {
      localStorage.setItem('webhmi_token', t)
      localStorage.setItem('webhmi_user', JSON.stringify({ userid: 'admin', username: '管理员' }))
    },
    [token],
  )
  await page.context().addCookies([
    { name: 'token', value: token, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' as const },
  ])
}

export async function putScreen(id: string, doc: unknown): Promise<void> {
  const res = await authedFetch(`/api/v1/screens/${id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(doc),
  })
  if (!res.ok) throw new Error(`putScreen(${id}): ${res.status}`)
}

export async function getScreen(id: string): Promise<{ id: string; doc: any } | null> {
  const res = await authedFetch(`/api/v1/screens/${id}`)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`getScreen(${id}): ${res.status}`)
  return (await res.json()) as { id: string; doc: any }
}

export async function deleteScreen(id: string): Promise<void> {
  await authedFetch(`/api/v1/screens/${id}`, { method: 'DELETE' })
}

/** 只清理 e2e-v2-* 前缀（绝不匹配长期资产） */
export async function sweepV2Screens(): Promise<void> {
  const res = await authedFetch('/api/v1/screens')
  if (!res.ok) return
  const { screens } = (await res.json()) as { screens: string[] }
  for (const id of screens.filter((s) => s.startsWith(V2_PREFIX))) {
    await deleteScreen(id)
  }
}

/** 仅当画面不存在时创建（绝不覆盖已存在的长期资产） */
export async function ensureScreen(id: string, doc: unknown): Promise<void> {
  const existing = await getScreen(id)
  if (!existing) await putScreen(id, doc)
}

/** 空画面文档（与 hmi-studio blankScreen 同构） */
export function blankScreen(slug: string): Record<string, unknown> {
  return {
    name: slug,
    canvasCfg: {
      width: 800, height: 600, scale: 1, color: '#141414', img: '',
      guide: true, adsorp: true, adsorp_diff: 3,
      transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
    },
    gridCfg: { enabled: true, align: true, size: 10 },
    json: [],
    eventList: [],
    eventFlow: [],
  }
}
