import { test, expect } from '@playwright/test'
import { loginSim, simApi, type SimApi } from './helpers'

/**
 * 水箱工艺演示画面（plant-demo，2026-12-11）端到端验证：
 *
 * 画面 = 注册图元实例 + binds（组态源 src/screen-assets/plant-demo.ts），跑在仿真后端
 * 的因果工艺模型（mock-backend/physics.ts）上——`plant.*` 四个点位是真的物理状态，
 * 不是解析曲线。
 *
 * 断言链（三段）：
 * 1. **读上屏**：运行页液位数值块（ah-value-block，DOM 上 `[data-testid="vb-value"]`）
 *    的显示值 == 权威值 `/api/v1/sim/field?field=plant.level`（液位是积分量，页面读数
 *    与接口读数天然有 ≤1 个采样间隔的偏差——按容差断言，不钉绝对值）。
 * 2. **写上屏**：POST /api/v1/command/send 写 plant.setpoint=90 → 权威 setpoint 变 90
 *    且画面上的设定值数值块同步显示 90（写 → 生效 → 上屏）。
 * 3. **写→因果→上屏**：写 plant.pump_run=1（手动直通，泵位立即跟随）→ 流量按一阶惯性
 *    爬到满流量 → 画面流量数值块与权威 plant.flow 同步（因果链闭合）。
 *
 * 收尾把 setpoint 写回 50（切回 auto PI 控水位），把这条物理状态线留给后续 spec。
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
  const r = await api.get(`/api/v1/sim/field?field=plant.${name}`)
  if (!r.ok()) return null
  const v = (await r.json() as { value: unknown }).value
  return typeof v === 'number' ? v : null
}

/** 下发一条 plant 命令（真实 command/send 链路：ack 剧本 + 500ms 生效延迟） */
async function sendCmd(api: SimApi, tag: string, value: number): Promise<void> {
  const r = await api.post('/api/v1/command/send', {
    instance: 'sim-collector-1', devid: 'plant', cmd: 'write',
    data: JSON.stringify({ tag, value }),
  })
  expect(r.status()).toBe(200)
  expect((await r.json() as { status: string }).status).toBe('ok')
}

test.describe('水箱工艺演示（plant 因果模型）', () => {
  test('读上屏一致 → 写 setpoint 上屏 → 画面按钮真能下发 → 因果链（流量爬坡/衰减）', async ({ page }) => {
    await loginSim(page)
    const api = await simApi(page)
    await page.goto(`/view/${SLUG}`)
    await expect(page.getByTestId('status-bar').locator('.state[data-state="online"]')).toBeVisible({ timeout: 40_000 })

    // ── 1) 液位数值块显示值 == 权威值 ──────────────────────────────────
    // 液位是积分量（每秒 ~0.1%），页面读数（SSE 上一拍）与接口读数（此刻）天然有偏差
    // → 容差 1.0（不钉绝对值：液位初值与前序 spec 的收尾状态有关）
    await expect.poll(async () => {
      const shown = await readValue(page, 'pd-vb-level')
      const auth = await field(api, 'level')
      if (auth === null || !Number.isFinite(shown)) return Number.POSITIVE_INFINITY
      return Math.abs(shown - auth)
    }, { timeout: 30_000 }).toBeLessThan(1)

    // 罐与液位计也绑同一个 plant.level（数值块之外，工艺件同源）
    await expect(page.locator('#pd-vb-flow [data-testid="vb-value"]')).toContainText(/\d/, { timeout: 30_000 })

    // ── 2) 写 plant.setpoint=90 → 权威值与画面设定值块同步 ──────────────
    await sendCmd(api, 'setpoint', 90)
    await expect.poll(async () => await field(api, 'setpoint'), { timeout: 20_000 }).toBe(90)
    await expect.poll(async () => {
      const shown = await readValue(page, 'pd-vb-sp')
      const auth = await field(api, 'setpoint')
      if (auth === null || !Number.isFinite(shown)) return Number.POSITIVE_INFINITY
      return Math.abs(shown - auth)
    }, { timeout: 30_000 }).toBeLessThan(0.6)

    // ── 3) 画面上的「启泵」按钮真能下发（ah-push-button 自带 click 模板）──
    // 点按钮 → ElMessageBox 二次确认 → $rsiot.send('plant','pump_run',1) → 权威位回 1，
    // 状态徽标（ah-status-badge）同步显示「运行」。
    // 这是「注册图元实例 + binds + 注册项自带事件模板」这条链在运行页的真闭环。
    await page.locator('#pd-btn-run svg').first().click({ timeout: 20_000 })
    const box = page.locator('.el-message-box')
    await expect(box).toBeVisible({ timeout: 10_000 })
    await box.getByRole('button', { name: '确定' }).click()
    await expect(page.locator('.el-message--success')).toBeVisible({ timeout: 20_000 })
    await expect.poll(async () => await field(api, 'pump_run'), { timeout: 20_000 }).toBe(1)
    await expect(page.locator('#pd-badge [data-testid="sb-text"]')).toHaveText('运行', { timeout: 20_000 })

    // 因果链第二环：流量按一阶惯性爬向满流量（120 LPM，tau 3s）→ 画面流量块同步
    await expect.poll(async () => await field(api, 'flow'), { timeout: 30_000 }).toBeGreaterThan(60)
    await expect.poll(async () => {
      const shown = await readValue(page, 'pd-vb-flow')
      const auth = await field(api, 'flow')
      if (auth === null || !Number.isFinite(shown)) return Number.POSITIVE_INFINITY
      return Math.abs(shown - auth)
    }, { timeout: 30_000 }).toBeLessThan(3)

    // ── 4) 「停泵」按钮 → 泵位回 0 → 流量按惯性衰减（因果链反向闭环）──
    await page.locator('#pd-btn-stop svg').first().click({ timeout: 20_000 })
    await expect(box).toBeVisible({ timeout: 10_000 })
    await box.getByRole('button', { name: '确定' }).click()
    await expect.poll(async () => await field(api, 'pump_run'), { timeout: 20_000 }).toBe(0)
    await expect(page.locator('#pd-badge [data-testid="sb-text"]')).toHaveText('停止', { timeout: 20_000 })
    await expect.poll(async () => await field(api, 'flow'), { timeout: 30_000 }).toBeLessThan(10)

    // 收尾：setpoint 写回 50（切回 auto，PI 控水位），把物理状态线留给后续 spec
    await sendCmd(api, 'setpoint', 50)
  })
})
