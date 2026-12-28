import { test, expect } from '@playwright/test'
import { loginSim } from './helpers'

/**
 * 「3D 模型映射」工具页（2026-12-08）：全库图元 → 模型键的四类清单。
 *
 * 断言的是**口径数字**而不是"页面能打开"：四类计数、筛选后行数、按键分组、抽屉明细。
 * 数字与 `src/twin/symbol-twin-map.test.ts` 的 14 条单测同源——页面读的是同一个纯函数。
 */
test.describe('3D 模型映射清单', () => {
  test('四类计数 → 筛选 → 模型键分组 → 图元明细', async ({ page }) => {
    await loginSim(page)
    await page.goto('/twin-models')
    const table = page.getByTestId('tm-table')
    await expect(table).toBeVisible({ timeout: 30_000 })

    // 四类计数（总 218 = 30 + 28 + 112 + 48；2026-12-09 加入新能源六件，2026-12-14 加入电气柜一件，2026-12-28 加入场景设备四件 + 水厂设备三件）
    await expect(page.getByTestId('tm-count-1')).toHaveText('30')
    await expect(page.getByTestId('tm-count-2')).toHaveText('28')
    await expect(page.getByTestId('tm-count-3')).toHaveText('112')
    await expect(page.getByTestId('tm-count-4')).toHaveText('48')

    // ① 专属：30 行；点第二次恢复全库
    await page.getByTestId('tm-stat-1').click()
    await expect(table.locator('.el-table__body tr')).toHaveCount(30)
    await page.getByTestId('tm-stat-1').click()
    await expect(table.locator('.el-table__body tr')).toHaveCount(218)

    // ③ 灰盒：112 行全是 hp-*（行业包未建模设备）
    await page.getByTestId('tm-stat-3').click()
    await expect(table.locator('.el-table__body tr')).toHaveCount(112)
    await expect(table.locator('.el-table__body tr').first()).toContainText('hp-')
    await page.getByTestId('tm-stat-3').click()

    // 搜索：球阀两家（宿主 + 行业包）同键 → 同键数 1，点同键数进入按键筛选
    await page.getByTestId('tm-search').fill('ball')
    await expect(table.locator('.el-table__body tr')).toHaveCount(2)
    await page.getByTestId('tm-shared-ah-ball-valve').click()
    await expect(table.locator('.el-table__body tr')).toHaveCount(2)
    await expect(table.locator('.el-table__body tr').first()).toContainText('valve:ball')

    // 清空搜索 + 清除键筛选（筛选条改为可关闭的 chip），点行 → 明细抽屉（类别 + 模型键 + 同键图元）
    await page.getByTestId('tm-search').fill('')
    await page.locator('.tm-chip', { hasText: 'valve:ball' }).locator('.tm-chip-x').click()
    await expect(table.locator('.el-table__body tr')).toHaveCount(218)
    await table.locator('.el-table__body tr').filter({ hasText: 'ah-pump' }).first().click()
    const drawer = page.getByTestId('tm-drawer')
    await expect(drawer).toBeVisible()
    await expect(drawer).toContainText('族共用')
    await expect(drawer).toContainText('pump')
    await expect(drawer).toContainText('pi-pump-centrifugal')

    // 抽屉里的 3D 预览：同一套 classify 生成的模型 + 喂了演示值（铭牌显示运行）
    await expect(drawer.locator('.tm-preview-2d img')).toBeVisible()
    await expect(drawer.locator('.tm-preview-3d canvas')).toBeVisible()
    await expect(drawer.locator('[data-testid="twin-plate"]')).toContainText('ah-pump')

    // ④ 类（展示件）没有 3D：抽屉里不出 canvas，只给"不进 3D"说明
    await page.keyboard.press('Escape')
    await page.getByTestId('tm-search').fill('ah-panel-title')
    await page.locator('.el-table__body tr').first().click()
    const drawer2 = page.getByTestId('tm-drawer')
    await expect(drawer2).toContainText('不进 3D')
    await expect(drawer2.locator('.tm-preview-3d canvas')).toHaveCount(0)
  })
})
