import { test, expect, type Page } from '@playwright/test'
import { loginSim } from './helpers'

/**
 * demo-host 在 `/hmi/index.html` 注入 `<meta name="simulator-console-url">` 后，
 * HMI 的三个顶部导航页（2D 画面 / 3D 画面 / 3D 模型映射）都应出现直达入口；
 * 没有注入时（真实 rs-iot 部署）保持原样，不出现死链。
 */
async function injectSimulatorMeta(page: Page): Promise<void> {
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue()
    const response = await route.fetch()
    let body = await response.text()
    if (body.includes('</head>')) {
      body = body.replace(
        '</head>',
        '<meta name="simulator-console-url" content="/simulator/"></head>',
      )
    }
    await route.fulfill({ response, body })
  })
}

test.describe('demo-host 顶部导航直达入口', () => {
  test('三个顶栏页都显示 Simulator 控制台入口', async ({ page }) => {
    await injectSimulatorMeta(page)
    await loginSim(page)
    for (const path of ['/', '/screens3d', '/twin-models']) {
      await page.goto(path)
      const link = page.locator('.topnav a', { hasText: 'Simulator 控制台' })
      await expect(link, `${path} 缺 Simulator 控制台入口`).toBeVisible({ timeout: 15_000 })
      await expect(link).toHaveAttribute('href', '/simulator/')
    }
  })

  test('没有 demo-host meta 时不显示该入口', async ({ page }) => {
    await loginSim(page)
    await page.goto('/')
    await expect(page.locator('.screen-card').first()).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('.topnav a', { hasText: 'Simulator 控制台' })).toHaveCount(0)
  })
})
