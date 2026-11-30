import { test, expect } from '@playwright/test'
import { loginAsAdmin, sweepV2Screens } from './helpers'

test.describe('冒烟：登录守卫 + 画面列表', () => {
  test.afterAll(async () => {
    await sweepV2Screens()
  })

  test('未登录访问 / 被守卫重定向到 /login', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.locator('input').first()).toBeVisible()
  })

  test('admin 登录后进入画面列表并渲染卡片', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/')
    await expect(page).toHaveURL(/\/$/)
    // 列表页骨架：顶栏 + 卡片墙（至少长期资产卡片存在）
    await expect(page.locator('.screen-card').first()).toBeVisible({ timeout: 30_000 })
  })
})
