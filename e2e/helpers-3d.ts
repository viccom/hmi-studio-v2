import type { APIRequestContext, Page } from '@playwright/test'
import { loginAsAdmin as uiLogin, rsiotLogin } from './helpers'

const BASE = process.env.RSIOT_BASE ?? 'http://127.0.0.1:20000'

/** Page 形态 = 复用 helpers.ts 的 UI 登录；request 形态 = token 仅存变量（API 面） */
let apiToken: string | null = null
export async function loginAsAdmin(target: Page | APIRequestContext): Promise<void> {
  if ((target as Page).goto) {
    await uiLogin(target as Page)
    return
  }
  const { token } = await rsiotLogin()
  apiToken = token
}

function authOf(): Record<string, string> {
  if (!apiToken) throw new Error('先调 loginAsAdmin(request)')
  return { Authorization: `Bearer ${apiToken}` }
}

/** API 建空 3D 场景（PUT /api/v1/scenes/<id>；走登录 token） */
export async function createScene3DViaApi(request: APIRequestContext, id: string): Promise<string> {
  await request.put(`${BASE}/api/v1/scenes/${id}`, {
    headers: authOf(),
    data: {
      $schema: 'agent-hmi.scene3d/1',
      meta: { name: id, group: '', unit_m: 1, home: { pos: [15, 11, 17], target: [-2, 1, -1] } },
      nodes: [], links: [], objects: [], bindings: [], events: [],
    },
  })
  return id
}

/** 清理本 spec 创建的 3D 场景 */
export async function sweep3DScenes(request: APIRequestContext, ids: string[]): Promise<void> {
  for (const id of ids) {
    await request.delete(`${BASE}/api/v1/scenes/${id}`, { headers: authOf() })
  }
}
