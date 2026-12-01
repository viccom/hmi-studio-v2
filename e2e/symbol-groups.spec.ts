import { test, expect } from '@playwright/test'
import { loginAsAdmin } from './helpers'

/**
 * 左面板图元分组（批次 F5，2026-12-01 用户反馈：112 个第三方图元平铺在一组）。
 *
 * 断言两件事：
 *  1. 第三方图元按**设备语义**分组（泵类/压缩机与风机/阀门/换热器/储罐与塔器/分离与干燥/
 *     搅拌与输送/管件与管线/仪表与变送器/动力与辅件），旧的平铺组「工艺设备(扩容)」「P&ID 仪表」不再存在
 *  2. 没有超大的平铺组（单组 ≤25 个图元）——平铺组正是用户反馈的形态
 */
const PACK_GROUPS = [
  '泵类', '压缩机与风机', '阀门', '换热器', '储罐与塔器',
  '分离与干燥', '搅拌与输送', '管件与管线', '仪表与变送器', '动力与辅件',
]

test.describe('左面板：第三方图元按设备语义分组', () => {
  test('语义分组齐备且无平铺大组', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/edit/iot-unit-water')
    await page.waitForSelector('#mt-edit', { timeout: 40_000 })
    await page.waitForTimeout(3000)

    const groups = await page.evaluate(() => {
      const out: { title: string; count: number }[] = []
      for (const it of document.querySelectorAll('#mt-edit .el-collapse-item')) {
        const t = it.querySelector('.el-collapse-item__title')?.textContent?.trim()
        if (!t) continue
        // 图元缩略图格子：w-40px 容器
        const count = it.querySelectorAll('.el-collapse-item__content .w-40px').length
        out.push({ title: t, count })
      }
      return out
    })
    const titles = groups.map((g) => g.title)

    for (const g of PACK_GROUPS) {
      expect(titles, `左面板缺语义分组「${g}」`).toContain(g)
    }
    expect(titles, '旧的平铺组「工艺设备(扩容)」应已改为语义分组').not.toContain('工艺设备(扩容)')
    expect(titles, '旧的平铺组「P&ID 仪表」应已改为语义分组').not.toContain('P&ID 仪表')

    for (const g of groups) {
      if (!PACK_GROUPS.includes(g.title)) continue
      expect(g.count, `组「${g.title}」为空`).toBeGreaterThan(0)
      expect(g.count, `组「${g.title}」过大（应为语义分组而非平铺）`).toBeLessThanOrEqual(25)
    }
  })
})
