import { test, expect } from '@playwright/test'
import { loginSim, simApi, resetSimPhysics, type SimApi } from './helpers'

/**
 * 净水工艺演示画面（plant-demo，2026-12-11 重做）端到端验证：
 *
 * 画面 = 注册图元实例 + binds（组态源 src/screen-assets/plant-demo.ts），跑在仿真后端
 * 的因果工艺模型（mock-backend/physics.ts Phase 3：过滤 → 清水池 → 供水 + 加药）上——
 * 画面上的六个位号保留作图元/3D 投影 id，读值/命令统一绑定单设备 `plant_demo`；
 * 5 条 sys-line 也都是真的物理状态，不是解析曲线。
 *
 * **隔离纪律**：因果模型有状态且所有 e2e:sim 用例共享同一服务进程——
 * 每个用例前 `resetSimPhysics`（液位回 50 / dp 15 / 余氯 0.4 / auto），
 * `afterEach` 再 reset 一次（断言抛出也不把脏状态留给后续 spec）。
 *
 * 断言链：
 * 1. **读上屏**：TK-101 液位数值块 == 权威值 `/api/v1/sim/field?field=plant_demo.tank_level`。
 * 2. **写上屏**：画面「启泵」按钮 → ElMessageBox 确认 → plant_demo.pump_run=1 → 泵状态徽标「运行」，
 *    流量按一阶惯性爬过 60 LPM。
 * 3. **因果（加药）**：画面「加药 70%」→ dose_speed=70 → 余氯在 60 s 内上升。
 * 4. **因果（反洗）**：画面「反洗」→ plant_demo.filter_backwash=1 → 滤池出水归零且压差下降；
 *    「停止反洗」→ 出水恢复。
 * 5. **3D 孪生投影**：6 台设备 + 5 条管线、中文铭牌、报告零缺漏。
 */
const SLUG = 'plant-demo'

/** 读运行页某值块（ah-value-block 的值槽） */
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

/** 点按钮 → 二次确认 → 等成功回执（ah-push-button 的 click 模板走 $rsiot.send） */
async function clickButton(page: import('@playwright/test').Page, itemId: string): Promise<void> {
  await page.locator(`#${itemId} svg`).first().click({ timeout: 20_000 })
  const box = page.locator('.el-message-box')
  await expect(box).toBeVisible({ timeout: 10_000 })
  await box.getByRole('button', { name: '确定' }).click()
  // 连续命令时上一条成功提示可能还在退场动画中；只等待最新一条即可，避免 strict mode 误报。
  await expect(page.locator('.el-message--success').last()).toBeVisible({ timeout: 20_000 })
}

test.describe('净水工艺演示（plant 因果模型 Phase 3）', () => {
  test.beforeEach(async ({ page }) => { await resetSimPhysics(page) })
  test.afterEach(async ({ page }) => { await resetSimPhysics(page) })

  test('读上屏 → 启泵 → 加药余氯上升 → 反洗断流且压差回落', async ({ page }) => {
    await loginSim(page)
    const api = await simApi(page)
    await page.goto(`/view/${SLUG}`)
    await expect(page.getByTestId('status-bar').locator('.state[data-state="online"]')).toBeVisible({ timeout: 40_000 })

    // ── 0) reset 保证的起点 ───────────────────────────────────────────────
    const l0 = await field(api, 'plant_demo.tank_level')
    expect(l0).not.toBeNull()
    expect(l0!).toBeGreaterThan(48)
    expect(l0!).toBeLessThan(52)
    const dp0 = await field(api, 'plant_demo.filter_dp')
    expect(dp0).toBeGreaterThan(15)
    expect(dp0).toBeLessThan(40) // reset 后只跑了很短时间

    // ── 1) 液位数值块显示值 == 权威值（积分量，按容差断言） ───────────────
    await expect.poll(async () => {
      const shown = await readValue(page, 'pd-vb-tk101')
      const auth = await field(api, 'plant_demo.tank_level')
      if (auth === null || !Number.isFinite(shown)) return Number.POSITIVE_INFINITY
      return Math.abs(shown - auth)
    }, { timeout: 30_000 }).toBeLessThan(1)

    // ── 2) 「启泵」按钮真能下发 → 权威位回 1 → 徽标同步「运行」 ────────────
    await clickButton(page, 'pd-btn-run')
    await expect.poll(async () => await field(api, 'plant_demo.pump_run'), { timeout: 20_000 }).toBe(1)
    await expect(page.locator('#pd-badge-pump [data-testid="sb-text"]')).toHaveText('运行', { timeout: 20_000 })
    await expect.poll(async () => await field(api, 'plant_demo.pump_flow'), { timeout: 30_000 }).toBeGreaterThan(60)
    await expect(page.locator('#pd-badge-pump-mode [data-testid="sb-text"]')).toHaveText('手动', { timeout: 20_000 })

    // ── 3) 因果（加药）：加药 70% → 余氯在 60 s 内上升 ─────────────────────
    const c0 = await field(api, 'plant_demo.clear_chlorine')
    expect(c0).not.toBeNull()
    await clickButton(page, 'pd-btn-dose')
    await expect.poll(async () => await field(api, 'plant_demo.dose_speed'), { timeout: 20_000 }).toBe(70)
    await expect.poll(async () => await field(api, 'plant_demo.clear_chlorine'), { timeout: 60_000 })
      .toBeGreaterThan(c0! + 0.05)

    // ── 4) 因果（反洗）：出水归零、压差回落到清洁下限；停止反洗后出水恢复、压差重新累积 ──
    // 断言口径（2026-12-12 修正）：压差下限是 DP_CLEAN=15 kPa，反洗再久也降不到 15 以下。
    // 原写法"比反洗前低 2 kPa"在起点低时必红——反洗生效到读数之间已过 1~2 s（回落 2 kPa/s），
    // 读到的"反洗前"值离下限已不足 2。改为断言**回落到下限**，再用"停止反洗后重新爬升"证因果仍在。
    await clickButton(page, 'pd-btn-bw-on')
    await expect.poll(async () => await field(api, 'plant_demo.filter_backwashing'), { timeout: 20_000 }).toBe(1)
    await expect.poll(async () => await field(api, 'plant_demo.filter_flow'), { timeout: 20_000 }).toBe(0)
    await expect.poll(async () => await field(api, 'plant_demo.filter_dp'), { timeout: 30_000 }).toBeLessThanOrEqual(15.5)
    await clickButton(page, 'pd-btn-bw-off')
    await expect.poll(async () => await field(api, 'plant_demo.filter_flow'), { timeout: 20_000 }).toBeGreaterThan(0)
    // 停止反洗：过滤恢复 → 堵塞重新累积（0.25 kPa/s，几秒内即可见）
    await expect.poll(async () => await field(api, 'plant_demo.filter_dp'), { timeout: 30_000 }).toBeGreaterThan(15.5)
    // 收尾交给 afterEach 的 resetSimPhysics
  })

  /**
   * 3D 孪生投影（孪生纪律的可观测面）：
   * - 设备数 = 6（六个 devid 各一台；一个 devid = 一个设备图元）；
   * - 管线数 = 5（连线都是 sys-line；ah-pipe 会被 classify 判 skip，进不了 3D）；
   * - 铭牌是中文位号（twin3d.label，不退化成图元 tag）；
   * - 投影报告零缺漏（没有未投影的图元）。
   */
  test('3D 孪生：6 台设备 + 5 条管线 + 中文铭牌 + 报告零缺漏', async ({ page }) => {
    await loginSim(page)
    await page.goto(`/view/${SLUG}?mode=3d`)
    const host = page.getByTestId('twin-view')
    await expect(host).toBeVisible({ timeout: 40_000 })

    await expect(host.locator('.twin-title-sub')).toContainText('6 台设备', { timeout: 20_000 })
    await expect(host.locator('.twin-title-sub')).toContainText('5 条管线')
    await expect(host.locator('[data-testid="twin-plate"]')).toHaveCount(6)
    for (const label of ['TK-101 原水池', 'P-101 进水泵', 'FIL-101 滤池', 'TK-102 清水池', 'DOS-101 计量泵', 'P-102 供水泵']) {
      await expect(host.getByText(label)).toBeVisible()
    }

    await host.getByTestId('twin-report').click()
    await expect(host.getByTestId('twin-report-panel')).toContainText('没有未投影的图元')
  })

  /** 并排模式：2D 与 3D 共存，3D 侧同样是 6 台设备 + 5 条管线 */
  test('并排模式：2D 与 3D 双 pane，3D 侧设备/管线数一致', async ({ page }) => {
    await loginSim(page)
    await page.goto(`/view/${SLUG}?mode=both`)
    await expect(page.getByTestId('twin-pane')).toBeVisible({ timeout: 40_000 })
    await expect(page.getByTestId('twin-view')).toBeVisible({ timeout: 40_000 })
    const host = page.getByTestId('twin-view')
    await expect(host.locator('.twin-title-sub')).toContainText('6 台设备', { timeout: 20_000 })
    await expect(host.locator('.twin-title-sub')).toContainText('5 条管线')
    // 2D 侧的读数块仍在（读数块是 2D 展示件，不进 3D）
    await expect(page.locator('#pd-vb-tk101')).toBeVisible()
  })
})
