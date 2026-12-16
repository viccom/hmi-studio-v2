import { test, expect } from '@playwright/test'
import { loginAsAdmin } from './helpers'

/**
 * 属性面板布局回归（2026-12-01 用户反馈：新旧 2D 编辑器右下角）。
 *
 * 现象：编辑页右侧「配置」面板底部，超长属性标题（如「报警优先级（0 正常 / 1 P1 … 4 P4）」）
 * 挤成 4~5 行、压到下一行，同时数字输入框被压到只剩几像素（385 只显示 3）。
 *
 * 根因（不是新版引入的回归，是 0.3.1 与 0.6.5 的布局参数差异）：
 *   右面板宽度   新版 200px  /  maotu 0.6.5 260px
 *   属性 label 宽 新版 60px   /  maotu 0.6.5 100px
 *   label 高度   EP 固定 24px（上游遗留缺陷：文字换行后溢出盒子，maotu 上同样压行）
 * hmi-core v0.7.1 对齐了宽度与 label 宽，并让 label 随内容增高（修复上游缺陷）。
 *
 * 本用例用「溢出」而不是「元素相交」判据：旧版 label 盒子恒 24px，
 * 文字溢出盒子（scrollHeight > clientHeight）但 rect 仍与行同高，相交判据抓不到。
 */
test.describe('属性面板：超长标题不压行、输入框不被截断', () => {
  test('选中图元后：label 不溢出盒子、数字输入框可完整显示、右面板宽度对齐 0.6.5', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/edit/iot-unit-power')
    await page.waitForSelector('#mt-edit', { timeout: 40_000 })
    await page.waitForTimeout(2500)

    // 选中 EM-301 的「功率因数」卡片。按图元文本定位，不依赖画布像素坐标：
    // 固定坐标会随字体、DPI、滚动条和编辑器布局变化而落空。
    const card = page.locator('#mtCanvasArea').getByText('功率因数', { exact: true }).first()
    await expect(card).toBeVisible({ timeout: 10_000 })
    await card.click()
    await expect(page.locator('#mt-right-aside')).toContainText('报警优先级', { timeout: 10_000 })
    await page.waitForTimeout(800)

    const r = await page.evaluate(() => {
      const aside = document.querySelector('#mt-right-aside')?.closest('.el-aside') as HTMLElement | null
      const rows = [...document.querySelectorAll('#mt-right-aside .el-form-item')]
      // 文字内容高于盒子 = 溢出（会压到下一行）
      const overflowing = rows
        .filter((row) => {
          const l = row.querySelector('.el-form-item__label') as HTMLElement | null
          return !!l && l.scrollHeight > l.clientHeight + 1
        })
        .map((row) => row.querySelector('.el-form-item__label')?.textContent?.trim().slice(0, 24))
      // 有值却被压得显示不全的数字输入框
      const clipped = [...document.querySelectorAll('#mt-right-aside .el-input__inner')]
        .filter((i) => {
          const el = i as HTMLInputElement
          return el.value !== '' && el.scrollWidth > el.clientWidth + 2
        })
        .map((i) => (i as HTMLInputElement).value)
      return { asideW: Math.round(aside?.getBoundingClientRect().width ?? 0), rows: rows.length, overflowing, clipped }
    })

    expect(r.rows).toBeGreaterThan(20)          // 面板确实渲染了属性
    expect(r.overflowing).toEqual([])           // 没有压行
    expect(r.clipped).toEqual([])               // 没有截断的输入值
    expect(r.asideW).toBeGreaterThanOrEqual(260) // 对齐 maotu 0.6.5 的面板宽度
  })
})
