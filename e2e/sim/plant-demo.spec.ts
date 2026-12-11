import { test, expect } from '@playwright/test'
import { loginSim, simApi, resetSimPhysics, type SimApi } from './helpers'

/**
 * 水箱工艺演示画面（plant-demo，2026-12-11）端到端验证：
 *
 * 画面 = 注册图元实例 + binds（组态源 src/screen-assets/plant-demo.ts），跑在仿真后端
 * 的因果工艺模型（mock-backend/physics.ts）上——`plant_tank.*` / `plant_pump.*` 四个点位
 * 是真的物理状态，不是解析曲线。
 *
 * **隔离纪律（2026-12 审查后加）**：因果模型有状态且所有 e2e:sim 用例共享同一服务进程——
 * 每个用例前 `resetSimPhysics`（液位回初值 50 / setpoint 50 / auto / 无残留告警），
 * `afterEach` 再 reset 一次（断言抛出也不把脏状态留给后续 spec）。
 *
 * 断言链（四段）：
 * 1. **读上屏**：运行页液位数值块（ah-value-block，DOM 上 `[data-testid="vb-value"]`）
 *    的显示值 == 权威值 `/api/v1/sim/field?field=plant_tank.level`（液位是积分量，页面读数
 *    与接口读数天然有 ≤1 个采样间隔的偏差——按容差断言，不钉绝对值）。
 * 2. **写上屏**：POST /api/v1/command/send 写 plant_tank.setpoint=90 → 权威 setpoint 变 90
 *    且画面上的设定值数值块同步显示 90（写 → 生效 → 上屏）。
 * 3. **写→因果→上屏**：写 plant_pump.pump_run=1（手动直通，泵位立即跟随）→ 流量按一阶惯性
 *    爬到满流量 → 画面流量数值块与权威 plant_pump.flow 同步（因果链闭合）。
 * 4. **3D 孪生投影**：切 3D → 2 台设备 + 1 条管线（连线是 sys-line，不是 ah-pipe）、
 *    铭牌是中文位号（twin3d.label）、报告零缺漏。
 */
const SLUG = 'plant-demo'

/** 读运行页某图元的数值（ah-value-block 的值槽） */
async function readValue(page: import('@playwright/test').Page, itemId: string): Promise<number> {
  const txt = await page.locator(`#${itemId} [data-testid="vb-value"]`).first().textContent()
  const n = Number((txt ?? '').trim())
  return Number.isFinite(n) ? n : NaN
}

/** 权威值（仿真后端的点位读数） */
async function field(api: SimApi, name: string): Promise<number | null> {
  const r = await api.get(`/api/v1/sim/field?field=${name}`)
  if (!r.ok()) return null
  const v = (await r.json() as { value: unknown }).value
  return typeof v === 'number' ? v : null
}

/** 下发一条 plant 命令（真实 command/send 链路：ack 剧本 + 500ms 生效延迟） */
async function sendCmd(api: SimApi, devid: string, tag: string, value: number): Promise<void> {
  const r = await api.post('/api/v1/command/send', {
    instance: 'sim-collector-1', devid, cmd: 'write',
    data: JSON.stringify({ tag, value }),
  })
  expect(r.status()).toBe(200)
  expect((await r.json() as { status: string }).status).toBe('ok')
}

test.describe('水箱工艺演示（plant 因果模型）', () => {
  test.beforeEach(async ({ page }) => { await resetSimPhysics(page) })
  test.afterEach(async ({ page }) => { await resetSimPhysics(page) })

  test('读上屏一致 → 写 setpoint 上屏 → 画面按钮真能下发 → 因果链（流量爬坡/衰减）', async ({ page }) => {
    await loginSim(page)
    const api = await simApi(page)
    await page.goto(`/view/${SLUG}`)
    await expect(page.getByTestId('status-bar').locator('.state[data-state="online"]')).toBeVisible({ timeout: 40_000 })

    // ── 0) reset 保证的起点（显式断言，不让"前序残留"伪装成通过）────────────
    const l0 = await field(api, 'plant_tank.level')
    expect(l0).not.toBeNull()
    expect(l0!).toBeGreaterThan(48)
    expect(l0!).toBeLessThan(52)

    // ── 1) 液位数值块显示值 == 权威值 ──────────────────────────────────
    // 液位是积分量（每秒 ~0.1%），页面读数（SSE 上一拍）与接口读数（此刻）天然有偏差 → 容差 1.0
    await expect.poll(async () => {
      const shown = await readValue(page, 'pd-vb-level')
      const auth = await field(api, 'plant_tank.level')
      if (auth === null || !Number.isFinite(shown)) return Number.POSITIVE_INFINITY
      return Math.abs(shown - auth)
    }, { timeout: 30_000 }).toBeLessThan(1)

    // 流量数值块有数字（泵受 PI 控制会周期启停，值在 0~120 之间变化）
    await expect(page.locator('#pd-vb-flow [data-testid="vb-value"]')).toContainText(/\d/, { timeout: 30_000 })

    // ── 2) 写 plant_tank.setpoint=90 → 权威值与画面设定值块同步 ─────────
    await sendCmd(api, 'plant_tank', 'setpoint', 90)
    await expect.poll(async () => await field(api, 'plant_tank.setpoint'), { timeout: 20_000 }).toBe(90)
    await expect.poll(async () => {
      const shown = await readValue(page, 'pd-vb-sp')
      const auth = await field(api, 'plant_tank.setpoint')
      if (auth === null || !Number.isFinite(shown)) return Number.POSITIVE_INFINITY
      return Math.abs(shown - auth)
    }, { timeout: 30_000 }).toBeLessThan(0.6)

    // ── 3) 画面上的「启泵」按钮真能下发（ah-push-button 自带 click 模板）──
    // 点按钮 → ElMessageBox 二次确认 → $rsiot.send('plant_pump','pump_run',1) → 权威位回 1，
    // 状态徽标（ah-status-badge）同步显示「运行」。
    // 这是「注册图元实例 + binds + 注册项自带事件模板」这条链在运行页的真闭环。
    await page.locator('#pd-btn-run svg').first().click({ timeout: 20_000 })
    const box = page.locator('.el-message-box')
    await expect(box).toBeVisible({ timeout: 10_000 })
    await box.getByRole('button', { name: '确定' }).click()
    await expect(page.locator('.el-message--success')).toBeVisible({ timeout: 20_000 })
    await expect.poll(async () => await field(api, 'plant_pump.pump_run'), { timeout: 20_000 }).toBe(1)
    await expect(page.locator('#pd-badge [data-testid="sb-text"]')).toHaveText('运行', { timeout: 20_000 })

    // 因果链第二环：流量按一阶惯性爬向满流量（120 LPM，tau 3s）→ 画面流量块同步
    await expect.poll(async () => await field(api, 'plant_pump.flow'), { timeout: 30_000 }).toBeGreaterThan(60)
    await expect.poll(async () => {
      const shown = await readValue(page, 'pd-vb-flow')
      const auth = await field(api, 'plant_pump.flow')
      if (auth === null || !Number.isFinite(shown)) return Number.POSITIVE_INFINITY
      return Math.abs(shown - auth)
    }, { timeout: 30_000 }).toBeLessThan(3)

    // ── 4) 「停泵」按钮 → 泵位回 0 → 流量按惯性衰减（因果链反向闭环）──
    await page.locator('#pd-btn-stop svg').first().click({ timeout: 20_000 })
    await expect(box).toBeVisible({ timeout: 10_000 })
    await box.getByRole('button', { name: '确定' }).click()
    await expect.poll(async () => await field(api, 'plant_pump.pump_run'), { timeout: 20_000 }).toBe(0)
    await expect(page.locator('#pd-badge [data-testid="sb-text"]')).toHaveText('停止', { timeout: 20_000 })
    await expect.poll(async () => await field(api, 'plant_pump.flow'), { timeout: 30_000 }).toBeLessThan(10)
    // 收尾交给 afterEach 的 resetSimPhysics（不再靠用例末行——断言抛出也照样复位）
  })

  /**
   * 3D 孪生投影（孪生纪律的可观测面）：
   * - 设备数 = 2（plant_tank 罐 + plant_pump 泵）——一个 devid = 一个设备图元；
   * - 管线数 = 1（连线是 sys-line；ah-pipe 会被 classify 判 skip，进不了 3D）；
   * - 铭牌是中文位号（twin3d.label，不退化成图元 tag）；
   * - 投影报告零缺漏（没有未投影的图元）。
   */
  test('3D 孪生：2 台设备 + 1 条管线 + 中文铭牌 + 报告零缺漏', async ({ page }) => {
    await loginSim(page)
    await page.goto(`/view/${SLUG}?mode=3d`)
    const host = page.getByTestId('twin-view')
    await expect(host).toBeVisible({ timeout: 40_000 })

    // 设备数 / 管线数（内核 3D 标题副栏）
    await expect(host.locator('.twin-title-sub')).toContainText('2 台设备', { timeout: 20_000 })
    await expect(host.locator('.twin-title-sub')).toContainText('1 条管线')
    // 铭牌数 = 设备数
    await expect(host.locator('[data-testid="twin-plate"]')).toHaveCount(2)
    // 中文位号（twin3d.label，不是 ah-tank / ah-pump 这类 tag）
    await expect(host.getByText('TK-101 水箱')).toBeVisible()
    await expect(host.getByText('P-101 泵')).toBeVisible()

    // 投影报告：没有未投影的图元（连线端点都锚在设备上）
    await host.getByTestId('twin-report').click()
    await expect(host.getByTestId('twin-report-panel')).toContainText('没有未投影的图元')
  })

  /** 并排模式：2D 与 3D 共存，3D 侧同样有 2 台设备 + 1 条管线 */
  test('并排模式：2D 与 3D 双 pane，3D 侧设备/管线数一致', async ({ page }) => {
    await loginSim(page)
    await page.goto(`/view/${SLUG}?mode=both`)
    await expect(page.getByTestId('twin-pane')).toBeVisible({ timeout: 40_000 })
    await expect(page.getByTestId('twin-view')).toBeVisible({ timeout: 40_000 })
    const host = page.getByTestId('twin-view')
    await expect(host.locator('.twin-title-sub')).toContainText('2 台设备', { timeout: 20_000 })
    await expect(host.locator('.twin-title-sub')).toContainText('1 条管线')
    // 2D 侧的三个数值块仍在（读数块是 2D 展示件，不进 3D）
    await expect(page.locator('#pd-vb-level')).toBeVisible()
  })
})
