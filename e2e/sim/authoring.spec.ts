import { test, expect, request } from '@playwright/test'
import { loginSim, simApi, sweepSimScreens, V2_SIM_PREFIX } from './helpers'

/**
 * 阶段 1 的"零代码闭环"回归（方案 2026-12-07-twin-authoring-pipeline E1 / S4 / K2）。
 *
 * 锁住三件事：
 *  1. 绑定面板列出该图元的 **3D 运行位**（图元没有 `animation` 属性也列，标"仅 3D"），默认就选它；
 *  2. 绑定改完**记入撤销栈**——阶段 0.5② 实测的缺陷是"下一次任何编辑的撤销会连带抹掉绑定"；
 *  3. 三个"管线"叫法各归其位（S4 + K2，宿主经内核 setItemTitle 起名）。
 */

const SLUG = V2_SIM_PREFIX + 'authoring-01'

function pumpDoc(): Record<string, unknown> {
  // 闸阀：**没有** `animation` 属性（7 个设备图元之一）——正好验证"仅 3D 角色项"
  const valve = {
    id: 'auth-valve', title: 'auth-valve', type: 'svg', tag: 'ah-gate-valve',
    binfo: { angle: 0, left: 200, top: 160, width: 120, height: 120 },
    common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
    events: [], ports: [], resize: true, rotate: true, lock: false, active: false, hide: false,
    props: { fill: '#8c8c8c' },
    binds: [],
  }
  const text = {
    id: 'auth-text', title: 'auth-text', type: 'vue', tag: 'text-vue',
    binfo: { angle: 0, left: 420, top: 200, width: 200, height: 40 },
    common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
    events: [], ports: [], resize: true, rotate: true, lock: false, active: false, hide: false,
    props: { fill: '#ffffff', fontSize: 18, text: '--', vertical: false },
    binds: [],
  }
  return {
    name: 'E2E 人机组态',
    canvasCfg: {
      width: 800, height: 600, scale: 1, color: '#141414', img: '',
      guide: false, adsorp: false, adsorp_diff: 3,
      transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
    },
    gridCfg: { enabled: false, align: false, size: 10 },
    json: [valve, text], eventList: [], eventFlow: [],
  }
}

/** 每个用例都先落种子：仿真库是内存态，用例之间不保证顺序执行 */
async function seed(page: import('@playwright/test').Page): Promise<void> {
  const api = await simApi(page)
  const res = await api.put('/api/v1/screens/' + SLUG, pumpDoc())
  expect(res.status()).toBe(200)
}

test.describe('人机组态闭环（E1 绑定角色项 + S4/K2 管线叫法）', () => {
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

  test('绑定运行位（仅 3D）→ 拖动图元 → 撤销 → 绑定仍在 → 存档只有一条 animation', async ({ page }) => {
    await loginSim(page)
    await seed(page)
    await page.goto('/edit/' + SLUG)
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    await expect(page.locator('#mt-edit')).toHaveCount(1)

    // 选中泵 → 绑定 tab
    await page.locator('#auth-valve').click()
    await page.waitForTimeout(400)
    await page.locator('#mt-right-aside .el-tabs__item', { hasText: '绑定' }).click()
    const panel = page.locator('.bind-panel')
    await expect(panel).toBeVisible({ timeout: 10_000 })

    // 角色项存在且默认选中（图元没有 animation 属性也列出——这正是 E1 的核心）
    await expect(panel.getByTestId('bp-role-hint')).toContainText('3D 运行位')
    await expect(panel.getByTestId('bp-role-hint')).toContainText('只喂 3D')

    // 选点位 → 添加绑定（属性保持默认 = 运行位载体）
    await panel.locator('.bp-node.is-leaf').first().click()
    await panel.getByRole('button', { name: '添加绑定' }).click()
    const badge = page.locator('#auth-valve [data-testid="bind-badge"]')
    await expect(badge).toHaveText('点位 1', { timeout: 10_000 })

    // 一次可撤销编辑：拖动泵 40px
    const box = await page.locator('#auth-valve').boundingBox()
    if (!box) throw new Error('auth-valve 不可见')
    await page.mouse.move(box.x + 60, box.y + 60)
    await page.mouse.down()
    await page.mouse.move(box.x + 100, box.y + 60, { steps: 6 })
    await page.mouse.up()
    await page.waitForTimeout(500)

    // 撤销：绑定必须还在（修复前这里会变成"无角标"）
    await page.locator('[title="撤销 Ctrl+Z"]').click()
    await page.waitForTimeout(700)
    await expect(badge).toHaveText('点位 1')

    // 存档核对：只有一条，且 bind_attr = 运行位载体
    const putReq = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().includes('/screens/' + SLUG),
      { timeout: 20_000 },
    )
    await page.locator('button .el-icon[title="保存"]').click()
    expect((await putReq).status()).toBe(200)
    await page.waitForTimeout(500)
    const api = await simApi(page)
    const got = await api.get('/api/v1/screens/' + SLUG)
    const doc = (await got.json()) as { doc: { json: Array<{ id: string; binds?: Array<{ bind_attr: string }> }> } }
    const valve = doc.doc.json.find((it) => it.id === 'auth-valve')!
    expect(valve.binds).toHaveLength(1)
    expect(valve.binds![0].bind_attr).toBe('props.animation.val')
  })

  test('颜色属性的直写提醒：非设备图元默认色属性时出现（E1 ③）', async ({ page }) => {
    await loginSim(page)
    await seed(page)
    await page.goto('/edit/' + SLUG)
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    await page.locator('#auth-text').click()
    await page.waitForTimeout(400)
    await page.locator('#mt-right-aside .el-tabs__item', { hasText: '绑定' }).click()
    const panel = page.locator('.bind-panel')
    await expect(panel.getByTestId('bp-color-hint')).toBeVisible({ timeout: 10_000 })
    await expect(panel.getByTestId('bp-color-hint')).toContainText('成对触发器')
  })

  test('左面板三个"管线"叫法各归其位（S4 + K2）', async ({ page }) => {
    await loginSim(page)
    await seed(page)
    await page.goto('/edit/' + SLUG)
    await expect(page.locator('#mt-left-aside')).toBeVisible({ timeout: 40_000 })

    const sysGroup = page.locator('.el-collapse-item', { hasText: '系统组件' }).first()
    await sysGroup.locator('.el-collapse-item__header').click()
    const line = sysGroup.locator('[data-item-id="sys-line"]').first()
    await line.hover()
    await expect(page.locator('.el-popper').filter({ hasText: '管线（进 3D）' }).first()).toBeVisible({ timeout: 8_000 })
    const vertical = sysGroup.locator('[data-item-id="sys-line-vertical"]').first()
    await vertical.hover()
    await expect(page.locator('.el-popper').filter({ hasText: '管线（竖向，进 3D）' }).first()).toBeVisible({ timeout: 8_000 })

    const fnGroup = page.locator('.el-collapse-item', { hasText: '工业功能件' }).first()
    await fnGroup.locator('.el-collapse-item__header').click()
    const pipe = fnGroup.locator('[data-item-id="ah-pipe"]').first()
    await pipe.hover()
    await expect(page.locator('.el-popper').filter({ hasText: '管线（仅 2D，带流向箭头）' }).first()).toBeVisible({ timeout: 8_000 })
  })
})

test.describe('孪生模板（T1）', () => {
  test('新建对话框选「孪生模板」→ 画面就地可编辑且有 4 设备 / 3 管线', async ({ page }) => {
    await loginSim(page)
    await sweepSimScreens(page)
    await page.goto('/')
    await page.locator('.new-btn').click()
    const dlg = page.locator('.el-dialog')
    await expect(dlg).toBeVisible()
    await dlg.getByText('孪生模板（4 设备 / 3 管线 / 1 区域，已绑演示点位）').click()
    await dlg.getByPlaceholder('screen-id').fill(V2_SIM_PREFIX + 'tpl-01')
    await dlg.getByPlaceholder('画面名称').fill('E2E 模板画面')
    await dlg.getByRole('button', { name: '创建' }).click()
    // 列表页的"创建"停留原页（只有编辑页的新建才跳转）——用 API 核对落库内容，再进编辑器看画布
    const api = await simApi(page)
    await expect
      .poll(async () => {
        const r = await api.get('/api/v1/screens/' + V2_SIM_PREFIX + 'tpl-01')
        if (!r.ok()) return 0
        const body = (await r.json()) as { doc: { json: Array<{ tag?: string; type: string }> } }
        return body.doc.json.filter((it) => it.type === 'sys-line').length
      }, { timeout: 20_000 })
      .toBe(3)
    await page.goto('/edit/' + V2_SIM_PREFIX + 'tpl-01')
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    // 模板内容落进画布：4 个设备 id + 3 条 sys-line
    await expect(page.locator('#dev_pt1')).toHaveCount(1)
    await expect(page.locator('#dev_em1')).toHaveCount(1)
    await expect(page.locator('#gate-101')).toHaveCount(1)
    await expect(page.locator('#flow-101')).toHaveCount(1)
    await expect(page.locator('[id^="ln-"]')).toHaveCount(3)
  })

  test('运行页 3D：模板画面 4 台设备 / 3 条管线 / 报告零缺漏', async ({ page }) => {
    await loginSim(page)
    await page.goto('/view/twin-template?mode=3d')
    const host = page.getByTestId('twin-view')
    await expect(host).toBeVisible({ timeout: 40_000 })
    await expect(host.locator('.twin-title-sub')).toContainText('4 台设备', { timeout: 20_000 })
    await expect(host.locator('.twin-title-sub')).toContainText('3 条管线')
    await host.getByTestId('twin-report').click()
    await expect(host.getByTestId('twin-report-panel')).toContainText('没有未投影的图元')
  })
})
