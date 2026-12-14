import type { APIResponse, Page } from '@playwright/test'

/**
 * 仿真模式 e2e 专用 helpers（docs/plans/2026-12-07-sim-backend.md M5）。
 *
 * 与真后端 helpers.ts 的关键差异：
 * - 后端 = sim server（经 vite 插件同进程拉起，REST/SSE 同源经 /api proxy），不需要 rs-iot
 * - 登录走真实 /login 表单（顺带端到端验证登录链），或直连 sim 拿 token 注入
 * - 写断言只用 `e2e-sim-*` 命名空间；仿真内存态，进程重启即回 seed，无需 afterAll 硬清
 * - token 由 SIM 进程固定（与 src/mock-backend/server.ts 的 SIM_TOKEN 同值；e2e 从 health
 *   引导登录取回，不在测试里硬编——口令也走真实登录，最贴用户路径）
 */
export const V2_SIM_PREFIX = 'e2e-sim-'

/** 从 API 基址（默认 baseURL 同源）登录仿真后端拿 token；cookie 由浏览器自管 */
async function simLogin(page: Page): Promise<string> {
  const res = await page.request.post('/api/v1/user/login', {
    data: { user_id: 'admin', pass: 'admin' },
  })
  if (!res.ok()) throw new Error(`simLogin: ${res.status()}`)
  const body = (await res.json()) as { token: string }
  return body.token
}

/** 登录态注入：localStorage 镜像 token（路由守卫判据）+ cookie（SSE 依赖） */
export async function loginSim(page: Page): Promise<void> {
  const token = await simLogin(page)
  await page.addInitScript(
    ([t]) => {
      localStorage.setItem('webhmi_token', t)
      localStorage.setItem('webhmi_user', JSON.stringify({ userid: 'admin', username: '仿真用户' }))
    },
    [token],
  )
  // SSE 走同源 cookie（EventSource 无 header）——addCookies 需要真实 domain，从 baseURL 取
  await page.context().addCookies([
    { name: 'token', value: token, url: 'http://127.0.0.1:5295' },
  ])
}

export interface SimApi {
  get: (path: string) => Promise<APIResponse>
  put: (path: string, body: unknown) => Promise<APIResponse>
  del: (path: string) => Promise<APIResponse>
  post: (path: string, body: unknown) => Promise<APIResponse>
}

/** 带 Bearer 的 API 客户端（page.request 复用浏览器网络栈，走 vite proxy） */
export async function simApi(page: Page): Promise<SimApi> {
  const token = await simLogin(page)
  const H = { authorization: `Bearer ${token}` }
  return {
    get: (p) => page.request.get(p, { headers: H }),
    put: (p, b) => page.request.put(p, { headers: H, data: b }),
    del: (p) => page.request.delete(p, { headers: H }),
    post: (p, b) => page.request.post(p, { headers: H, data: b }),
  }
}

/**
 * 仿真物理模型全量复位（因果模型用例的隔离手段）。
 *
 * 因果模型是**有状态**的（setpoint/pump_run/液位积分），所有 e2e:sim 用例共享同一服务进程与同一
 * 实例——前序用例留下的 setpoint=95 / 残留告警会让后序用例的前置断言红（实测复用旧服务时
 * `l0∈(45,55)` 必红）。纪律：**每个动因果模型的用例开头先 reset**（起点确定），
 * 用 `test.afterEach` 兜底再 reset 一次（断言抛出也不留脏状态——收尾不能靠用例末行）。
 *
 * reset 三件事：物理回初态（level≈50 / setpoint=50 / auto）+ 清命令 + 清活动告警与去抖累计。
 */
export async function resetSimPhysics(page: Page): Promise<void> {
  const api = await simApi(page)
  const res = await api.post('/api/v1/sim/reset', {})
  if (res.status() !== 200) throw new Error(`sim/reset 失败：${res.status()} ${await res.text()}`)
}

/** 读某仿真字段当前值（免解析 SSE；未知字段返回 null） */
export async function simField(api: SimApi, field: string): Promise<unknown> {
  const res = await api.get(`/api/v1/sim/field?field=${encodeURIComponent(field)}`)
  if (res.status() !== 200) return null
  return ((await res.json()) as { value: unknown }).value
}

/** 只清理 e2e-sim-* 前缀（绝不碰 seed 的演示画面） */
export async function sweepSimScreens(page: Page): Promise<void> {
  const api = await simApi(page)
  const res = await api.get('/api/v1/screens')
  if (!res.ok()) return
  const { screens } = (await res.json()) as { screens: string[] }
  for (const id of screens.filter((s) => s.startsWith(V2_SIM_PREFIX))) {
    await api.del(`/api/v1/screens/${id}`)
  }
}

export function putSimScreen(api: SimApi, id: string, doc: unknown): Promise<{ status: () => number }> {
  return api.put(`/api/v1/screens/${id}`, doc)
}

/** 空画面（与 lib/screens.ts blankScreen 同构，保存态平面 props） */
export function simBlankScreen(slug: string): Record<string, unknown> {
  return {
    name: slug,
    canvasCfg: {
      width: 800, height: 600, scale: 1, color: '#F0F0F0', img: '',
      guide: true, adsorp: true, adsorp_diff: 3,
      transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
    },
    gridCfg: { enabled: true, align: true, size: 10 },
    json: [], eventList: [], eventFlow: [],
  }
}

/** 带 SSE 绑定 + 阈值变色的画面（文本图元读 dev_wm1.flow_rate，>31.5 变红） */
export function simBindScreen(slug: string): Record<string, unknown> {
  return {
    name: slug,
    canvasCfg: {
      width: 800, height: 600, scale: 1, color: '#F0F0F0', img: '',
      guide: false, adsorp: false, adsorp_diff: 3,
      transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
    },
    gridCfg: { enabled: false, align: false, size: 10 },
    json: [
      {
        id: 'txt-val', title: '文字', type: 'vue', tag: 'text-vue',
        binfo: { angle: 0, left: 40, top: 40, width: 240, height: 40 },
        common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
        events: [], ports: [], resize: true, rotate: true, lock: false, active: false, hide: false,
        props: { fill: '#1F2328', fontFamily: 'monospace', fontSize: 22, text: '--', vertical: false },
        binds: [{
          id: 'b1', pel_id: 'txt-val', bind_id: 'dev_wm1.flow_rate', bind_name: 'flow_rate',
          bind_attr: 'props.text.val', bind_mapping: [], triggers: [],
        }],
      },
    ],
    eventList: [], eventFlow: [],
  }
}
