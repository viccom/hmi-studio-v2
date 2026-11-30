import { test, expect } from '@playwright/test'
import { loginAsAdmin, putScreen, sweepV2Screens, blankScreen } from './helpers'

// 编辑器壳：DOM 锚点 + footer 隐藏 + 主题 + 右面板 + 画面切换器
const slug = 'e2e-v2-shell'

test.describe('编辑器壳（锚点与外壳行为）', () => {
  test.beforeAll(async () => {
    await sweepV2Screens()
    await putScreen(slug, blankScreen('E2E-V2 壳验证'))
  })
  test.afterAll(async () => {
    await sweepV2Screens()
  })

  test('关键 DOM 锚点齐全（#mt-edit / #mtCanvasArea / .mt-edit-aside / #mt-right-aside）', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    await expect(page.locator('#mt-edit')).toHaveCount(1)
    await expect(page.locator('.mt-edit-aside').first()).toHaveCount(1)
    await expect(page.locator('#mt-right-aside')).toHaveCount(1)
  })

  test('左面板 7 个图元组全部注册（挂载后注册的响应性）', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    const aside = page.locator('.mt-edit-aside').first()
    for (const g of ['过程设备', '阀门管件', '仪表计量', '电气与操作', '导航与趋势', '工业功能件', 'BI 数据图表']) {
      await expect(aside).toContainText(g, { timeout: 15_000 })
    }
  })

  test('npm footer 存在但被宿主 CSS 隐藏（w7 兼容契约）', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    const footer = page.locator('footer.el-footer:has(a[href*="npmjs.com/package/maotu"])')
    await expect(footer).toHaveCount(1)
    expect(await footer.evaluate((el) => getComputedStyle(el).display)).toBe('none')
  })

  test('宿主自有主题切换按钮存在，maotu 内置主题按钮被 useThemeToggle=false 隐藏', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    // 宿主自绘按钮（element-plus 图标 title 来自 ThemeToggle 组件）
    await expect(page.locator('[data-testid="theme-toggle"]').first()).toBeVisible()
    // maotu 内置主题按钮标题必须为 0（已由 :use-theme-toggle="false" 收起）
    await expect(page.locator('[title="切换到夜间模式"], [title="切换到日间模式"]')).toHaveCount(0)
  })

  test('工具栏保存/预览/返回 按钮存在', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    for (const t of ['保存', '预览', '返回']) {
      await expect(page.locator(`button .el-icon[title="${t}"]`)).toHaveCount(1)
    }
  })
})
