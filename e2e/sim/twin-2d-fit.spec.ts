import { test, expect, request } from '@playwright/test'
import { loginSim, simApi, V2_SIM_PREFIX } from './helpers'

/**
 * 运行页 2D 取景必须按**渲染坐标**算：MtPreview 会给画布施加 `transform: scale(canvasCfg.scale)`，
 * 宿主适配若按 binfo 原值取景，画布缩放 ≠ 1 时会再乘一次、把内容推出视口
 * （2026-12-08 用户实测：canvasCfg.scale=1.8 的运行页并排模式"看不到 2D"）。
 *
 * 这里用一张 scale=1.8 的画面同时验 2D 单视图与并排模式：图元必须真的落在 2D 窗格视口内。
 */

const SLUG = V2_SIM_PREFIX + 'fit-18'
const SIZE = 2000

test.use({ viewport: { width: 2000, height: 1135 } })

function doc(): Record<string, unknown> {
  const anim = { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' }
  const item = (id: string, left: number, top: number): Record<string, unknown> => ({
    id, title: id, type: 'svg', tag: 'ah-pump',
    binfo: { angle: 0, left, top, width: 50, height: 50 },
    common_animations: anim, events: [], ports: [],
    resize: true, rotate: true, lock: false, active: false, hide: false,
    props: { animation: false, fill: '#8c8c8c' }, binds: [],
  })
  return {
    name: 'E2E 2D 取景（画布缩放 1.8）',
    canvasCfg: {
      // 用户实测的取值：设计画布 800×600，编辑器里把缩放调到了 1.8
      width: 800, height: 600, scale: 1.8, color: '#141414', img: '',
      guide: false, adsorp: false, adsorp_diff: 3,
      transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
    },
    gridCfg: { enabled: false, align: false, size: 10 },
    // pump-c 贴着设计画布右缘（700..750）：画布缩放 1.8 时视觉上超出 MtPreview 的 800 宽窗口，
    // 修复前会被滚动容器裁掉——这正是用户报的"球阀末端被遮住"
    json: [item('pump-a', 270, 260), item('pump-b', 430, 260), item('pump-c', 700, 260)],
    eventList: [], eventFlow: [],
  }
}

test.describe('运行页 2D 取景（画布缩放 ≠ 1）', () => {
  test.beforeAll(async ({ request: req }) => {
    // 用 request 上下文直接落种子（不需要页面）
    const ctx = await request.newContext({ baseURL: 'http://127.0.0.1:5295' })
    const login = await ctx.post('/api/v1/user/login', { data: { user_id: 'admin', pass: 'admin' } })
    const token = ((await login.json()) as { token: string }).token
    await ctx.put('/api/v1/screens/' + SLUG, { headers: { authorization: 'Bearer ' + token }, data: doc() })
    await ctx.dispose()
    void req
  })

  test.afterAll(async () => {
    const ctx = await request.newContext({ baseURL: 'http://127.0.0.1:5295' })
    const login = await ctx.post('/api/v1/user/login', { data: { user_id: 'admin', pass: 'admin' } })
    const token = ((await login.json()) as { token: string }).token
    const headers = { authorization: 'Bearer ' + token }
    const list = await ctx.get('/api/v1/screens', { headers })
    if (list.ok()) {
      const body = (await list.json()) as { screens: string[] }
      for (const id of body.screens.filter((s) => s.startsWith(V2_SIM_PREFIX))) {
        await ctx.delete('/api/v1/screens/' + id, { headers })
      }
    }
    await ctx.dispose()
  })

  /** 图元必须在 2D 视口里（与视口相交且面积足够），而不是被推到视口外 */
  async function expectInside(page: import('@playwright/test').Page, itemId: string): Promise<void> {
    const viewport = page.locator('.fit-viewport')
    const target = viewport.locator(`#${itemId}`)
    await expect(target).toHaveCount(1)
    const vp = await viewport.boundingBox()
    const it = await target.boundingBox()
    if (!vp || !it) throw new Error(`${itemId} 或视口不可见`)
    expect(it.x).toBeGreaterThanOrEqual(vp.x - 1)
    expect(it.y).toBeGreaterThanOrEqual(vp.y - 1)
    expect(it.x + it.width).toBeLessThanOrEqual(vp.x + vp.width + 1)
    expect(it.y + it.height).toBeLessThanOrEqual(vp.y + vp.height + 1)
    // 不能缩成 0 宽高（另一种"看不见"）
    expect(it.width).toBeGreaterThan(SIZE * 0.02)
    expect(it.height).toBeGreaterThan(SIZE * 0.02)
  }

  /** 图元最右 95% 处 elementFromPoint 必须仍命该图元（被祖先裁剪时会命中别的容器） */
  async function expectHitInside(page: import('@playwright/test').Page, id: string): Promise<void> {
    const hit = await page.evaluate((itemId) => {
      const el = document.querySelector(`.fit-viewport [id="${itemId}"]`)
      if (!el) return 'no-el'
      const b = el.getBoundingClientRect()
      const at = document.elementFromPoint(b.x + b.width * 0.95, b.y + b.height / 2)
      if (!at) return null
      return at.closest('[data-mt-item]')?.id ?? `other:${String(at.className)}`
    }, id)
    expect(hit, `${id} 的右端被裁掉了（应命中它自己）`).toBe(id)
  }

  test('并排：2D 侧三台泵都落在 2D 视口内，且贴右缘的那台没有被裁', async ({ page }) => {
    await loginSim(page)
    await page.goto('/view/' + SLUG + '?mode=both')
    await expect(page.locator('.fit-viewport')).toBeVisible({ timeout: 40_000 })
    await page.waitForTimeout(800)
    await expectInside(page, 'pump-a')
    await expectInside(page, 'pump-b')
    await expectInside(page, 'pump-c')
    // 修复前 pump-c 在 MtPreview 的 800 宽窗口外，右端被裁；这里直接命中验证
    await expectHitInside(page, 'pump-c')
  })

  test('仅 2D：同样落在视口内（ResizeObserver 重算后）', async ({ page }) => {
    await loginSim(page)
    await page.goto('/view/' + SLUG + '?mode=2d')
    await expect(page.locator('.fit-viewport')).toBeVisible({ timeout: 40_000 })
    await page.waitForTimeout(800)
    await expectInside(page, 'pump-a')
    await expectHitInside(page, 'pump-c')
  })
})
