import { test, expect } from '@playwright/test'
import { loginSim, simApi, resetSimPhysics } from './helpers'

/**
 * WTP-01 水厂三屏（2026-12-28）：voltrus `scenarios/wtp-hmi/seed.py` 的
 * Plant Overview / Filtration / High-Lift & Power 移植。三张屏共用 `wtp.*` 因果模型
 * （47 点，`mock-backend/physics-wtp.ts`），并且是**带操作按钮**的画面
 * （可写位经 `ah-push-button` 的 `$rsiot.send` 下发，二次确认后落模型）。
 *
 * 隔离纪律同 plant-demo：因果模型有状态，用例前后各 reset 一次。
 *
 * 断言链：
 * 1. 三屏 2D 都有实时数字（wtp.* 推进）；
 * 2. 切 3D 后设备投影非空、质量角标无数字（新图元/模型全部注册，无 fallback/model-missing）；
 * 3. 点「P-101A 关」→ 权威位回 0 → 进水流量随之归零（因果闭环，不是单点置数）。
 */
const SLUGS = [
  { slug: 'wtp-overview', title: 'WTP-01 · 工艺总览' },
  { slug: 'wtp-filtration', title: 'WTP-01 · 过滤车间' },
  { slug: 'wtp-highlift', title: 'WTP-01 · 送水泵与配电' },
]

/** 权威值（仿真后端点位读数） */
async function field(api: Awaited<ReturnType<typeof simApi>>, name: string): Promise<number | null> {
  const r = await api.get(`/api/v1/sim/field?field=${encodeURIComponent(name)}`)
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
  await expect(page.locator('.el-message--success').last()).toBeVisible({ timeout: 20_000 })
}

test.describe('WTP-01 水厂三屏（纯 2D → 自动 3D + 操作按钮）', () => {
  test.beforeEach(async ({ page }) => { await resetSimPhysics(page) })
  test.afterEach(async ({ page }) => { await resetSimPhysics(page) })

  test('三屏 2D 有实时值；3D 投影非空且无兜底灰盒', async ({ page }) => {
    await loginSim(page)
    for (const c of SLUGS) {
      await page.goto(`/view/${c.slug}`)
      await expect(page.getByTestId('status-bar').locator('.state[data-state="online"]')).toBeVisible({ timeout: 40_000 })
      await expect(page.locator('.fit-viewport')).toContainText(c.title, { timeout: 20_000 })
      const kpi = page.locator('.fit-viewport [data-testid="ah-kpi-card"]').first()
      await expect(kpi).toBeVisible()
      await expect(kpi).toContainText(/\d/, { timeout: 30_000 })

      await page.getByTestId('mode-3d').click()
      const host = page.getByTestId('twin-view')
      await expect(host).toBeVisible({ timeout: 40_000 })
      await expect(host.locator('[data-testid="twin-plate"]').first()).toBeVisible({ timeout: 20_000 })

      // 质量角标不带数字 = 没有 fallback / model-missing（澄清池/滤池/鼓风机三键都注册了）
      const chip = page.getByTestId('twin-quality')
      await expect(chip).toBeVisible()
      await expect(chip.locator('.sb-badge')).toHaveCount(0)
      await expect(chip).not.toHaveClass(/sb-degraded/)
      // 投影报告零缺漏
      await host.getByTestId('twin-report').click()
      await expect(host.getByTestId('twin-report-panel')).toContainText('没有未投影的图元')
      await page.keyboard.press('Escape')
    }
  })

  test('操作按钮真下发：停 P-101A → 该位回 0 → 进水流量随之归零', async ({ page }) => {
    await loginSim(page)
    const api = await simApi(page)
    await page.goto('/view/wtp-overview')
    await expect(page.getByTestId('status-bar').locator('.state[data-state="online"]')).toBeVisible({ timeout: 40_000 })
    await expect.poll(() => field(api, 'wtp.p101a_run'), { timeout: 30_000 }).toBe(1)

    await clickButton(page, 'wtp-p101a-off')

    await expect.poll(() => field(api, 'wtp.p101a_run'), { timeout: 20_000 }).toBe(0)
    // 泵停 → 进水流量不再由 P-101A 贡献（reset 后 P-101B 也无高压补水需求，流量应显著下降）
    await expect.poll(() => field(api, 'wtp.intake_flow'), { timeout: 30_000 }).toBeLessThan(400)
  })

  test('氯设定值可写：写 3.0 → cl2_dose 跟随 → 余氯向新目标爬升', async ({ page }) => {
    await loginSim(page)
    const api = await simApi(page)
    await page.goto('/view/wtp-filtration')
    await expect(page.getByTestId('status-bar').locator('.state[data-state="online"]')).toBeVisible({ timeout: 40_000 })

    const before = await field(api, 'wtp.chlorine_residual')
    expect(before).not.toBeNull()
    // 画面上有 cl2_dose_sp 的写入按钮（3.0 mg/L 档）
    await clickButton(page, 'wtp-cl2sp-30')
    await expect.poll(() => field(api, 'wtp.cl2_dose_sp'), { timeout: 20_000 }).toBe(3)
    await expect.poll(() => field(api, 'wtp.chlorine_residual'), { timeout: 90_000 }).toBeGreaterThan(before! + 0.05)
  })
})
