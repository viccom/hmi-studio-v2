import { expect, test } from '@playwright/test'
import { createScene3DViaApi, loginAsAdmin, sweep3DScenes } from './helpers-3d'

/**
 * 里程碑 B3：3D 组态闭环 e2e（移植 hmi-studio scene3d.spec 的核心 11 项，
 * 场景数据用 e2e-v2-3d-* 隔离命名空间，afterAll 清理）。
 */
test.describe('3D 组态（内核 ./3d）', () => {
  test.describe.configure({ mode: 'serial' })
  let created: string[] = []

  test.beforeAll(async ({ request }) => {
    await loginAsAdmin(request)
  })

  test.afterAll(async ({ request }) => {
    await sweep3DScenes(request, created)
  })

  test('B3-1 3D 列表页渲染（导航 + 卡片墙）', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/screens3d')
    await expect(page.locator('.screen-card, [data-testid="scene-card"]').first()).toBeVisible({ timeout: 15000 })
    await expect(page.locator('.list-page')).toBeVisible()
  })

  test('B3-2 3D 编辑页：视口/场景树/物料库/属性面板挂载', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/edit3d/iot-plant-3d')
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 20000 })
    await expect(page.locator('.scene-tree-panel')).toBeVisible()
    await expect(page.locator('.properties-panel')).toBeVisible()
  })

  test('B3-3 3D 编辑页：场景树有节点（iot-plant-3d 种子场景）', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/edit3d/iot-plant-3d')
    await expect(page.locator('.scene-tree-panel')).toBeVisible({ timeout: 20000 })
    await page.waitForTimeout(2000)
    const items = await page.locator('.scene-tree-panel .tree-item, .scene-tree-panel [class*="tree-item"]').count()
    expect(items).toBeGreaterThan(0)
  })

  test('B3-4 3D 编辑页：物料库渲染（注入的 AssetLibrary）', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/edit3d/iot-plant-3d')
    await expect(page.locator('.library-panel')).toBeVisible({ timeout: 20000 })
  })

  test('B3-5 3D 运行页：canvas 渲染 + 无未捕获错误', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await loginAsAdmin(page)
    await page.goto('/view3d/iot-plant-3d')
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 20000 })
    await page.waitForTimeout(3000)
    expect(errors.filter((e) => !/widgets|favicon/.test(e))).toEqual([])
  })

  test('B3-6 3D 运行页：主机柄 __run3d 可查（调试出口）', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/view3d/iot-plant-3d')
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 20000 })
    await page.waitForTimeout(2000)
    const hasRun3d = await page.evaluate(() => typeof (window as unknown as { __run3d?: unknown }).__run3d !== 'undefined')
    expect(hasRun3d).toBe(true)
  })

  test('B3-7 新建 3D 场景 → 编辑页打开 → 空场景可编辑（e2e-v2-3d-* 隔离）', async ({ page, request }) => {
    const slug = await createScene3DViaApi(request, 'e2e-v2-3d-b3')
    created.push(slug)
    await loginAsAdmin(page)
    await page.goto(`/edit3d/${slug}`)
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 20000 })
    await expect(page.locator('.scene-tree-panel')).toBeVisible()
  })

  test('B3-8 新建 3D 场景的运行页可打开（空场景不崩）', async ({ page, request }) => {
    const slug = 'e2e-v2-3d-b3'
    await loginAsAdmin(page)
    await page.goto(`/view3d/${slug}`)
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 20000 })
    await expect(page.locator('.mt-scene-error, .run3d-error')).toHaveCount(0)
  })

  test('B3-9 编辑页 2D/3D 导航互通（列表页顶栏「3D 画面」）', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/')
    await expect(page.locator('a.topnav-item', { hasText: '3D 画面' })).toBeVisible()
    await page.click('a.topnav-item:has-text("3D 画面")')
    await expect(page).toHaveURL(/screens3d/)
  })

  test('B3-10 3D 编辑页含内核注入面板（绑定/事件 tab 存在）', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/edit3d/iot-plant-3d')
    await expect(page.locator('.mt-scene-tab, .edit3d-tab').first()).toBeVisible({ timeout: 20000 })
    const tabs = await page.locator('.mt-scene-tab, .edit3d-tab').allTextContents()
    expect(tabs.join('')).toContain('绑定')
    expect(tabs.join('')).toContain('事件')
  })

  test('B3-11 3D 运行页无未捕获异常（长时间挂载）', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await loginAsAdmin(page)
    await page.goto('/view3d/iot-plant-3d')
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 20000 })
    await page.waitForTimeout(6000)
    expect(errors).toEqual([])
  })
})
