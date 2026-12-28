import { test, expect } from '@playwright/test'
import { loginSim } from './helpers'

/**
 * 四个垂直场景演示（2026-12-28）：voltrus `scenarios/wtp-hmi` 的 Genset / Energy Meters /
 * Pump VSD / Packaging Line 移植。每张画面都是纯 2D 组态 + 自动 3D 投影，数据来自各自的
 * `*_model` 因果模型（physics-verticals.ts）。
 *
 * 断言链：2D 有 KPI 实时数字 → 切 3D 后 twin-view 可见、设备数正确、质量角标无数字
 * （新增图元/模型全部注册，无 fallback/model-missing）。
 */
test.describe('四个垂直场景（纯 2D → 自动 3D）', () => {
  const cases: Array<{ slug: string; title: string; devices: number }> = [
    { slug: 'genset', title: '柴油发电站', devices: 12 },
    { slug: 'energy-meters', title: '能源监测', devices: 16 },
    { slug: 'pump-vsd', title: '变频增压泵站', devices: 10 },
    { slug: 'packaging-line', title: 'PET 瓶包装线', devices: 11 },
  ]

  test('四张画面 2D 有数、3D 投影设备数正确、无兜底灰盒', async ({ page }) => {
    await loginSim(page)
    for (const c of cases) {
      await page.goto(`/view/${c.slug}`)
      await expect(page.getByTestId('status-bar').locator('.state[data-state="online"]')).toBeVisible({ timeout: 40_000 })
      await expect(page.locator('.fit-viewport')).toContainText(c.title, { timeout: 20_000 })
      const kpi = page.locator('.fit-viewport [data-testid="ah-kpi-card"]').first()
      await expect(kpi).toBeVisible()
      await expect(kpi).toContainText(/\d/, { timeout: 30_000 })

      await page.getByTestId('mode-3d').click()
      const host = page.getByTestId('twin-view')
      await expect(host).toBeVisible({ timeout: 40_000 })
      await expect(host.locator('.twin-title-sub')).toContainText(`${c.devices} 台设备`, { timeout: 20_000 })
      await expect(host.locator('[data-testid="twin-plate"]')).toHaveCount(c.devices)

      // 质量角标不带数字 = 没有 fallback / model-missing（新图元与新模型全部注册）
      const chip = page.getByTestId('twin-quality')
      await expect(chip).toBeVisible()
      await expect(chip.locator('.sb-badge')).toHaveCount(0)
      await expect(chip).not.toHaveClass(/sb-degraded/)
    }
  })
})
