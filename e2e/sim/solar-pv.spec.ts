import { test, expect } from '@playwright/test'
import { loginSim } from './helpers'

/**
 * 光伏电站演示（2026-12-09）——「3D 孪生线」的端到端验收：
 * seed 画面 `solar-pv`（src/screen-assets/solar-pv.ts）**只有 2D 组态**，
 * 3D 全部由投影自动生成（不写 3D 场景、无 twin3d 实例覆写）。
 *
 * 断言链：2D 8 台逆变器 + 4 KPI 有数（pv_model 因果模型）→ 3D 投影 24 设备 /
 * 11 条电力线 / 24 铭牌
 * → 质量角标无数字（无 fallback / model-missing）→ 报告零缺漏 → 点铭牌出操作面板 → 并排共存。
 */
test.describe('光伏电站演示（纯 2D → 自动 3D）', () => {
  test('2D 有 8 台逆变器与实时 KPI；3D 投影 24 设备 / 11 管线、无兜底', async ({ page }) => {
    await loginSim(page)
    await page.goto('/view/solar-pv')
    await expect(page.getByTestId('status-bar').locator('.state[data-state="online"]')).toBeVisible({ timeout: 40_000 })

    // ── 2D：4 张 KPI + 8 台逆变器 + 8 张阵列（id 前缀 pv_inv）──
    await expect(page.locator('.fit-viewport [data-testid="ah-kpi-card"]')).toHaveCount(4)
    await expect(page.locator('.fit-viewport [id^="pv_inv"]')).toHaveCount(16)
    await expect(page.locator('#pv_inv1')).toHaveCount(1)
    await expect(page.locator('#pv-sub')).toContainText('pv_model')
    // KPI 有实时数字（pv_model.* 由 PlantPhysics 推进，不需要任何 3D）
    await expect(page.locator('.fit-viewport [data-testid="ah-kpi-card"]').first()).toContainText(/\d/, { timeout: 30_000 })

    // 1080P 字体兜底：2D 可切 125% 放大查看（放大后视口出现滚动条）
    await page.getByTestId('zoom-125').click()
    await expect(page.locator('.fit-stage')).toHaveAttribute('data-zoom', '1.25')
    await expect(page.locator('.fit-viewport')).toHaveClass(/manual-zoom/)
    const zoomed = await page.locator('.fit-viewport').evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }))
    expect(zoomed.scrollWidth).toBeGreaterThan(zoomed.clientWidth)
    await page.getByTestId('zoom-fit').click()

    // ── 3D：同一份文档投影出 24 台设备 / 11 条电力线 ──
    await page.getByTestId('mode-3d').click()
    const host = page.getByTestId('twin-view')
    await expect(host).toBeVisible({ timeout: 40_000 })
    await expect(host.locator('.twin-title-sub')).toContainText('24 台设备', { timeout: 20_000 })
    await expect(host.locator('.twin-title-sub')).toContainText('11 条管线')
    await expect(host.locator('[data-testid="twin-plate"]')).toHaveCount(24)

    // 质量角标不带数字 = 没有 fallback / model-missing（六个 pv-* 键都注册了）
    const chip = page.getByTestId('twin-quality')
    await expect(chip).toBeVisible()
    await expect(chip.locator('.sb-badge')).toHaveCount(0)
    await expect(chip).not.toHaveClass(/sb-degraded/)

    // 投影报告零缺漏（所有图元都有判定：设备 / 区域 / 连线 / 展示件）
    await host.getByTestId('twin-report').click()
    await expect(host.getByTestId('twin-report-panel')).toContainText('没有未投影的图元')

    // 点逆变器铭牌 = 选中 → 宿主操作面板
    await host.getByText('INV-01').first().click()
    await expect(page.getByTestId('twin-panel')).toBeVisible({ timeout: 10_000 })

    // 并排：2D 与 3D 同时在场（同一份文档两套渲染）
    await page.getByTestId('mode-both').click()
    await expect(page.getByTestId('twin-pane')).toBeVisible()
    await expect(page.locator('.fit-viewport [data-testid="ah-kpi-card"]').first()).toBeVisible({ timeout: 20_000 })
  })
})
