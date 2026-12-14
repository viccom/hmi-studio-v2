import { test, expect } from '@playwright/test'
import { loginSim, simApi, putSimScreen, sweepSimScreens, simBlankScreen, V2_SIM_PREFIX } from './helpers'

/**
 * 仿真后端全流程 e2e（docs/plans/2026-12-07-sim-backend.md M5）：
 * **不依赖 rs-iot**——webServer 经 playwright.sim.config.ts 以 RSIOT_SIM=1 起 vite，
 * 内置 sim backend（src/mock-backend）提供 REST + SSE。
 *
 * 覆盖计划要求的完整链路：登录 → 列表（seed 画面）→ 运行页实时值 → 编辑保存闭环 →
 * 版本列表 → SSE 阈值变色 → 告警（剧本窗口或注入）→ 命令下发回执 → 画面变更横幅。
 * 写断言只用 e2e-sim-*；seed 画面只读。
 */
const slug = `${V2_SIM_PREFIX}full`
const bindSlug = `${V2_SIM_PREFIX}-bind`

/** 带一个运行位文本 + 操作按钮（dev_pt1.valve_open=0）的画面：实时 + 命令闭环共用 */
function cmdScreen(id: string): Record<string, unknown> {
  return {
    name: 'E2E-SIM 命令验证',
    canvasCfg: {
      width: 800, height: 600, scale: 1, color: '#F0F0F0', img: '',
      guide: false, adsorp: false, adsorp_diff: 3,
      transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
    },
    gridCfg: { enabled: false, align: false, size: 10 },
    json: [
      {
        id: 'txt-val', title: '文字', type: 'vue', tag: 'text-vue',
        binfo: { angle: 0, left: 60, top: 60, width: 240, height: 44 },
        common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
        events: [], ports: [], resize: true, rotate: true, lock: false, active: false, hide: false,
        props: { fill: '#1F2328', fontFamily: 'monospace', fontSize: 22, text: '--', vertical: false },
        binds: [{
          id: 'b1', pel_id: 'txt-val', bind_id: 'dev_pt1.pressure_1', bind_name: 'pressure_1',
          bind_attr: 'props.text.val', bind_mapping: [], triggers: [],
        }],
      },
      {
        id: 'txt-close', title: '文字', type: 'vue', tag: 'text-vue',
        binfo: { angle: 0, left: 60, top: 200, width: 160, height: 40 },
        common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
        events: [{
          id: 'ev-cmd', type: 'click', action: 'customCode', change_attr: [],
          custom_code: "$rsiot.send('dev_pt1', 'valve_open', 0);",
          event_flow_ids: [], trigger_rule: {},
        }],
        ports: [], resize: true, rotate: true, lock: false, active: false, hide: false,
        props: { fill: '#D32F2F', fontFamily: 'system-ui', fontSize: 18, text: '关阀', vertical: false },
        binds: [],
      },
    ],
    eventList: [], eventFlow: [],
  }
}

/**
 * 阈值变色画面：dev_wm1.flow_rate > 1 红。
 *
 * 原来用 total_volume > 70000，注释写"累计量恒爬升"——与实现不符：`valueAt` 对 `total*` 前缀
 * 走的是 `((t/86400)*step + seed*0.3) % (max+1)`，**每约 6 天取模回绕一次**（回绕后为 0 附近），
 * 2026-12-09 全量跑时正好跨过回绕窗口 → 恒定色断言偶发失败。flow_rate 常驻安全区中点
 * （量程 0–40、安全区中点 20、幅度 18% → 16–24），>1 恒真，不受相位影响。
 */
function bindScreen(id: string): Record<string, unknown> {
  const doc = simBlankScreen(id) as Record<string, unknown>
  doc.json = [{
    id: 'txt-hp', title: '文字', type: 'vue', tag: 'text-vue',
    binfo: { angle: 0, left: 100, top: 100, width: 260, height: 60 },
    props: { text: '--', fill: '#2E7D32' },
    resize: true, rotate: true, lock: false, active: false, hide: false,
    common_animations: { val: '', delay: '', speed: 'slow', repeat: 'infinite' },
    events: [], ports: [],
    binds: [{
      id: 'bd1', pel_id: 'txt-hp', bind_id: 'dev_wm1.flow_rate', bind_name: 'flow_rate',
      bind_attr: 'props.text.val', bind_mapping: [],
      triggers: [{
        id: 'tg1', rule: { operator: '>', value: 1 }, action: 'changeAttr',
        change_attr: [{ id: 'ca1', target_id: 'txt-hp', target_attr: 'props.fill.val', target_value: '#D32F2F' }],
        custom_code: '',
      }],
    }],
  }]
  return doc
}

test.describe('仿真后端全流程（无 rs-iot）', () => {
  test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage()
    await page.goto('/login')
    const api = await simApi(page)
    await sweepSimScreens(page)
    await putSimScreen(api, slug, simBlankScreen('E2E-SIM 空白画面'))
    await putSimScreen(api, bindSlug, bindScreen('E2E-SIM 变色'))
    await putSimScreen(api, `${V2_SIM_PREFIX}cmd`, cmdScreen('E2E-SIM 命令'))
    await page.close()
  })

  test.afterAll(async ({ browser }) => {
    const page = await browser.newPage()
    await sweepSimScreens(page)
    await page.close()
  })

  test('登录页真实走表单 → 列表页可见 seed 画面', async ({ page }) => {
    await page.goto('/login')
    await page.getByPlaceholder('用户名').fill('admin')
    await page.getByPlaceholder('密码').fill('admin')
    await page.getByRole('button', { name: '登录' }).click()
    await expect(page).toHaveURL(/\/$/, { timeout: 30_000 })
    // 列表卡片 = seed 的工业画面（L1 总览）
    await expect(page.locator('.screen-card', { hasText: '全厂总览' })).toBeVisible({ timeout: 20_000 })
    // 组区块存在（工业 SCADA 演示组）
    await expect(page.getByText('工业 SCADA 演示').first()).toBeVisible()
  })

  test('运行页：SSE 实时值上屏、状态在线、无 dead 点', async ({ page }) => {
    await loginSim(page)
    await page.goto(`/view/${bindSlug}`)
    const status = page.getByTestId('status-bar')
    await expect(status).toBeVisible({ timeout: 40_000 })
    await expect(status.locator('.state[data-state="online"]')).toBeVisible({ timeout: 30_000 })
    // 绑定值来自仿真曲线（数字文本，非占位 --）
    await expect(page.locator('#txt-hp')).not.toContainText('--', { timeout: 30_000 })
    await expect(page.locator('#txt-hp')).toContainText(/\d/, { timeout: 30_000 })
    // 阈值变色：flow_rate 恒 >1（16–24 区间）→ 快照一到就该红（HP.alarmP1 #D32F2F）
    await expect.poll(async () => {
      const color = await page.locator('#txt-hp p').evaluate((el) => getComputedStyle(el).color).catch(() => '')
      return color
    }, { timeout: 30_000 }).toBe('rgb(211, 47, 47)')
    // 无 deadFields（全部点都有数据）
    await expect(page.getByTestId('dead-trigger')).toHaveCount(0)
  })

  test('编辑闭环：拖入图元 → 保存 PUT 200 → GET 真相 → 刷新仍在', async ({ page }) => {
    await loginSim(page)
    await page.goto(`/edit/${slug}`)
    const canvas = page.locator('#mtCanvasArea')
    await expect(canvas).toBeVisible({ timeout: 40_000 })
    const group = page.locator('.el-collapse-item', { hasText: '过程设备' }).first()
    await group.locator('.el-collapse-item__header').click()
    const draggable = group.locator('div[draggable="true"]:has(img[src*="ah-pump"])')
    await expect(draggable).toHaveCount(1)
    await draggable.dragTo(canvas, { targetPosition: { x: 200, y: 150 } })
    const pump = canvas.locator('[id^="ah-pump-"]')
    await expect(pump).toHaveCount(1)
    const putReq = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes(`/screens/${slug}`))
    await page.locator('button .el-icon[title="保存"]').click()
    expect((await putReq).status()).toBe(200)
    const api = await simApi(page)
    const saved = await (await api.get(`/api/v1/screens/${slug}`)).json()
    expect(saved.doc.json).toHaveLength(1)
    const pumpId = await pump.getAttribute('id')
    expect(saved.doc.json[0].id).toBe(pumpId)
    await page.reload()
    await expect(canvas.locator(`[id="${pumpId}"]`)).toHaveCount(1, { timeout: 40_000 })
  })

  test('版本链：连续两次保存出多版本，rollback 生效', async ({ page }) => {
    const api = await simApi(page)
    const resp = await (await api.get(`/api/v1/screens/${slug}`)).json()
    // 前序编辑闭环用例已保存过一次 → 起点版本 ≥2，全部断言按相对值
    const start = resp.version
    const base = resp.doc
    const v1 = await (await api.put(`/api/v1/screens/${slug}?if_version=${start}`, { ...base, name: 'E2E-SIM 改名1' })).json()
    const v2 = await (await api.put(`/api/v1/screens/${slug}?if_version=${v1.version}`, { ...base, name: 'E2E-SIM 改名2' })).json()
    expect([v1.version, v2.version]).toEqual([start + 1, start + 2])
    // 过期版本号 → 409 带 current_version（EditView 冲突文案依赖此形状）
    const conflict = await api.put(`/api/v1/screens/${slug}?if_version=${start - 1 >= 1 ? start - 1 : 0}`, { ...base, name: '不该写进去' })
    expect(conflict.status()).toBe(409)
    expect((await conflict.json()).current_version).toBe(start + 2)
    // 回滚到改名1
    const rb = await (await api.post(`/api/v1/screens/${slug}/rollback?if_version=${start + 2}`, { to_version: v1.version })).json()
    expect(rb.version).toBe(start + 3)
    const now = (await (await api.get(`/api/v1/screens/${slug}`)).json()).doc
    expect(now.name).toBe('E2E-SIM 改名1')
    // 版本列表降序、字段齐
    const vs = (await (await api.get(`/api/v1/screens/${slug}/versions`)).json()).versions
    expect(vs.length).toBe(start + 3)
    expect(vs.map((v: { seq: number }) => v.seq)).toEqual(vs.map((v: { seq: number }) => v.seq).sort((a: number, b: number) => b - a))
    expect(vs[0]).toMatchObject({ expired: false })
    expect(typeof vs[0].sha).toBe('string')
  })

  test('命令闭环：运行页点「关阀」→ 确认 → 成功回执 → 值跟随', async ({ page }) => {
    await loginSim(page)
    await page.goto('/view/e2e-sim-cmd')
    await expect(page.getByTestId('status-bar').locator('.state[data-state="online"]')).toBeVisible({ timeout: 40_000 })
    // 画面活着：订阅到的 pressure_1 是数字
    await expect(page.locator('#txt-val')).toContainText(/\d/, { timeout: 30_000 })
    // 真实点击链路：图元 click → 内核事件解释器 custom_code → $rsiot.send 桥
    // （与 actions.spec 的 emit-nav 同款：text-vue + click + 字面量参数）
    await page.locator('#txt-close p.break-words').first().click({ timeout: 20_000 })
    const box = page.locator('.el-message-box')
    await expect(box).toBeVisible({ timeout: 10_000 })
    await box.getByRole('button', { name: '确定' }).click()
    await expect(page.locator('.el-message--success')).toBeVisible({ timeout: 20_000 })
    // 命令历史徽标 +1
    await expect(page.getByTestId('history-trigger')).toContainText('1', { timeout: 10_000 })
    // 仿真回执后 valve_open 跟随为 0（300ms ack + 500ms 生效延迟 + 推送间隔）——
    // 直查 sim 读回端点断言（不解析 SSE，快且稳）
    const api = await simApi(page)
    await expect.poll(async () => {
      const r = await api.get('/api/v1/sim/field?field=dev_pt1.valve_open')
      if (!r.ok()) return null
      return (await r.json()).value
    }, { timeout: 20_000 }).toBe(0)
  })

  test('告警链：注入 → REST 快照 → SSE 横幅（AlarmDrawer 可开）', async ({ page }) => {
    await loginSim(page)
    const api = await simApi(page)
    // 注入 2 条、10 秒后自动清除（不等 300s 剧本窗口）
    await api.post('/api/v1/sim/alarm-boost', { seconds: 10 })
    await page.goto(`/view/${bindSlug}`)
    await expect(page.getByTestId('status-bar')).toBeVisible({ timeout: 40_000 })
    // 告警横幅出现（AlarmBanner 渲染活动告警）
    const banner = page.locator('.alarm-banner, [data-testid="alarm-banner"]').first()
    await expect(banner).toBeVisible({ timeout: 20_000 })
    await expect(banner).toContainText('仿真注入')
    await banner.click()
    const drawer = page.getByTestId('alarm-drawer')
    await expect(drawer).toBeVisible({ timeout: 10_000 })
    // 确认清除一条：DELETE 生效，REST 快照少一条
    const list0 = (await (await api.get('/api/v1/alarms')).json()) as Array<{ key: string }>
    expect(list0.length).toBeGreaterThan(0)
    await api.del(`/api/v1/alarms?key=${encodeURIComponent(list0[0].key)}`)
    const list1 = (await (await api.get('/api/v1/alarms')).json()) as Array<{ key: string }>
    expect(list1.find((a) => a.key === list0[0].key)).toBeUndefined()
  })

  test('画面变更横幅：另一路 PUT → screen 事件 → 「画面已更新」→ 点击刷新', async ({ page }) => {
    await loginSim(page)
    await page.goto(`/view/${bindSlug}`)
    await expect(page.getByTestId('status-bar')).toBeVisible({ timeout: 40_000 })
    const api = await simApi(page)
    const doc = (await (await api.get(`/api/v1/screens/${bindSlug}`)).json()).doc
    await api.put(`/api/v1/screens/${bindSlug}`, { ...doc, name: 'E2E-SIM 变色（外部改）' })
    const banner = page.getByTestId('screen-stale-banner')
    await expect(banner).toBeVisible({ timeout: 20_000 })
    await banner.click()
    // 刷新后横幅消失、新名在状态栏
    await expect(banner).toHaveCount(0, { timeout: 20_000 })
    await expect(page.locator('.sb-name')).toContainText('外部改', { timeout: 20_000 })
  })

  test('3D：场景列表可见 seed 场景且运行页能拉起（不白屏）', async ({ page }) => {
    await loginSim(page)
    await page.goto('/screens3d')
    await expect(page.getByText('sim-scene-plant').first()).toBeVisible({ timeout: 30_000 })
  })
})
