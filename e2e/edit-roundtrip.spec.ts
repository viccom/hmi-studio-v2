import { test, expect } from '@playwright/test'
import { loginAsAdmin, putScreen, getScreen, sweepV2Screens, blankScreen } from './helpers'

// 编辑闭环：新建空画面 → 拖入图元 → 保存 → GET 断言 → 刷新仍在
// 隔离：只用 e2e-v2-* slug，afterAll 清理
const slug = 'e2e-v2-edit-roundtrip'

test.describe('编辑闭环（拖入 → 保存 → 刷新保真）', () => {
  test.beforeAll(async () => {
    await sweepV2Screens()
    await putScreen(slug, blankScreen('E2E-V2 编辑验证'))
  })

  test.afterAll(async () => {
    await sweepV2Screens()
  })

  test('拖入离心泵 → 保存 → doc 与画布同 id → 刷新仍在', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)

    const canvas = page.locator('#mtCanvasArea')
    await expect(canvas).toBeVisible({ timeout: 40_000 })
    await expect(page.locator('#mt-edit')).toHaveCount(1)

    // 展开「过程设备」组并拖入离心泵
    const group = page.locator('.el-collapse-item', { hasText: '过程设备' }).first()
    await group.locator('.el-collapse-item__header').click()
    const draggable = group.locator('div[draggable="true"]:has(img[src*="ah-pump"])')
    await expect(draggable).toHaveCount(1)

    const pumpNode = canvas.locator('[id^="ah-pump-"]')
    await draggable.dragTo(canvas, { targetPosition: { x: 200, y: 150 } })
    await expect(pumpNode).toHaveCount(1)

    // 保存
    const putReq = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().includes(`/screens/${slug}`),
    )
    await page.locator('button .el-icon[title="保存"]').click()
    expect((await putReq).status()).toBe(200)

    // rs-iot 真相断言
    const saved = await getScreen(slug)
    expect(saved).not.toBeNull()
    const json = saved!.doc.json as Array<{ id: string }>
    expect(json.length).toBe(1)
    expect(json[0].id.startsWith('ah-pump-')).toBe(true)
    const pumpId = await pumpNode.getAttribute('id')
    expect(json[0].id).toBe(pumpId)

    // 刷新重进 → 图元仍在（同 id）
    await page.reload()
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    await expect(page.locator(`#mtCanvasArea [id="${pumpId}"]`)).toHaveCount(1)

    const reloaded = await getScreen(slug)
    expect(reloaded!.doc).toEqual(saved!.doc)
  })

  test('返回按钮回列表页', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    await page.locator('button .el-icon[title="返回"]').click()
    await expect(page).toHaveURL(/\/$/)
  })
})
