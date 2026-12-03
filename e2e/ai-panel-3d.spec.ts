import { expect, test } from '@playwright/test'
import { createScene3DViaApi, loginAsAdmin as loginApi, sweep3DScenes } from './helpers-3d'
import { loginAsAdmin } from './helpers'
import { mockAgent, drawerOf, entryOf } from './helpers-ai'

/**
 * AI 助手 × 3D 组态（v0.15.0 配套）：3D 页也要进「[页面上下文]」。
 *
 * 断言面：`/view3d/:id` 与 `/edit3d/:id` 被 parseHmiLocation 识别（模式 view3d/edit3d）、
 * 场景级元数据（名称/分组）随页注入。3D **选中对象**走内核 v0.15.0 的
 * `MtSceneEditor.onSelectionChange`——canvas 命中测试不适合 e2e，由 emit 接线 + 单测覆盖。
 *
 * 场景数据用 e2e-v2-3d-* 隔离命名空间，afterAll 清理。
 */

const sceneId = 'e2e-v2-3d-ai'

test.describe('AI 面板 × 3D 上下文', () => {
  test.beforeAll(async ({ request }) => {
    await loginApi(request)
    await createScene3DViaApi(request, sceneId)
  })
  test.afterAll(async ({ request }) => {
    await sweep3DScenes(request, [sceneId])
  })

  test('3D 运行页：上下文含 模式 view3d / 画面 / 场景名 / 分组 空间层', async ({ page }) => {
    const mocks = await mockAgent(page)
    await loginAsAdmin(page)
    await page.goto(`/view3d/${sceneId}`)
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 60_000 })

    await entryOf(page).click()
    const drawer = drawerOf(page)
    await drawer.getByRole('textbox').fill('这个 3D 场景有哪些设备')
    await drawer.getByRole('button', { name: '发送' }).click()

    await expect.poll(() => mocks.submitBodies.length).toBe(1)
    const input = (mocks.submitBodies[0] as { input: string }).input
    expect(input).toContain('模式: view3d')
    expect(input).toContain(`画面: ${sceneId}`)
    expect(input).toContain(`画面名称: ${sceneId}`)
    expect(input).toContain('分组: 空间层')
    expect(input).toContain(`页面路径: /view3d/${sceneId}`)
  })

  test('3D 编辑页：上下文含 模式 edit3d 与编辑态分组', async ({ page }) => {
    const mocks = await mockAgent(page)
    await loginAsAdmin(page)
    await page.goto(`/edit3d/${sceneId}`)
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 60_000 })

    await entryOf(page).click()
    const drawer = drawerOf(page)
    await drawer.getByRole('textbox').fill('帮我加一台泵')
    await drawer.getByRole('button', { name: '发送' }).click()

    await expect.poll(() => mocks.submitBodies.length).toBe(1)
    const input = (mocks.submitBodies[0] as { input: string }).input
    expect(input).toContain('模式: edit3d')
    expect(input).toContain(`画面: ${sceneId}`)
    expect(input).toContain('分组: 3D 空间（编辑）')
  })
})
