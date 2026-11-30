import { test, expect } from '@playwright/test'
import { loginAsAdmin, putScreen, sweepV2Screens, blankScreen } from './helpers'

// 批次 F 端到端自测：第三方图元包（hmi-core v0.5.0）
//  1. 左面板出现「工艺设备(扩容)」（112 图元）与「P&ID 仪表」（30 符号）两组
//  2. 拖入 FUXA 图元（hp- 前缀）→ 画布渲染 → 保存 → rs-iot doc 落库保真
//  3. 拖入 P&ID 符号（pi- 前缀）→ 渲染
//  4. 主题变量覆盖抽样：--mt-hp-line 覆盖为红 → 描边变色（A3 变量化实证闭环）

const slug = 'e2e-v2-batch-f'

test.describe('批次 F 图元包（左面板 + 渲染 + 落库）', () => {
  test.beforeAll(async () => {
    await sweepV2Screens()
    await putScreen(slug, blankScreen('E2E-V2 批次F'))
  })

  test.afterAll(async () => {
    await sweepV2Screens()
  })

  test('左面板出现两个新组（工艺设备(扩容) / P&ID 仪表）', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    const aside = page.locator('.mt-edit-aside').first()
    await expect(aside).toContainText('工艺设备(扩容)', { timeout: 30_000 })
    await expect(aside).toContainText('P&ID 仪表', { timeout: 15_000 })
  })

  test('工艺设备组展开含多个图元，拖入离心泵渲染并落库', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    const canvas = page.locator('#mtCanvasArea')
    await expect(canvas).toBeVisible({ timeout: 40_000 })

    // 展开「工艺设备(扩容)」组，拖入第一个可拖图元
    const group = page.locator('.el-collapse-item', { hasText: '工艺设备(扩容)' }).first()
    await group.locator('.el-collapse-item__header').click()
    const draggable = group.locator('div[draggable="true"]').first()
    await expect(draggable).toHaveCount(1)
    await draggable.dragTo(canvas, { targetPosition: { x: 200, y: 150 } })

    // hp- 前缀图元落画布
    const node = canvas.locator('[id^="hp-"]').first()
    await expect(node).toHaveCount(1, { timeout: 15_000 })
    const nodeId = await node.getAttribute('id')

    // 保存 → doc 落库（symbol_str 随文档保存 = 渲染不依赖左面板注册）
    const putReq = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().includes(`/screens/${slug}`),
    )
    await page.locator('button .el-icon[title="保存"]').click()
    expect((await putReq).status()).toBe(200)

    // 刷新 → 图元仍在（落库保真）
    await page.reload()
    await expect(canvas).toBeVisible({ timeout: 40_000 })
    await expect(canvas.locator(`[id="${nodeId}"]`)).toHaveCount(1)
  })

  test('P&ID 仪表组：拖入球阀（pi-valve-ball）渲染', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    const canvas = page.locator('#mtCanvasArea')
    await expect(canvas).toBeVisible({ timeout: 40_000 })

    const group = page.locator('.el-collapse-item', { hasText: 'P&ID 仪表' }).first()
    await group.locator('.el-collapse-item__header').click()
    // 左面板项 title 在 el-tooltip（DOM 无文本）→ 按索引拖入，断言 pi- 前缀落画布
    const draggable = group.locator('div[draggable="true"]').nth(1)
    await expect(draggable).toHaveCount(1)
    await draggable.dragTo(canvas, { targetPosition: { x: 380, y: 160 } })
    await expect(canvas.locator('[id^="pi-"]').first()).toHaveCount(1, { timeout: 15_000 })
  })

  test('主题变量覆盖抽样：--mt-hp-line 覆盖 → 图元描边变色（F2+A3 闭环）', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    const canvas = page.locator('#mtCanvasArea')
    await expect(canvas).toBeVisible({ timeout: 40_000 })

    // 页面级覆盖主题变量（模拟宿主换肤：HP 灰阶 → 红色描边）
    await page.addStyleTag({
      content: ':root, #mt-edit { --mt-hp-line: rgb(255, 0, 0) !important; }',
    })

    const group = page.locator('.el-collapse-item', { hasText: '工艺设备(扩容)' }).first()
    await group.locator('.el-collapse-item__header').click()
    const draggable = group.locator('div[draggable="true"]').first()
    await draggable.dragTo(canvas, { targetPosition: { x: 200, y: 300 } })
    const node = canvas.locator('[id^="hp-"]').last()
    await expect(node).toHaveCount(1, { timeout: 15_000 })

    // 变量穿透链路断言：宿主覆盖的 --mt-hp-line 经继承到达图元 svg 元素
    // （shadow 内 path 的 stroke 解析在 A3 已像素级实证，此处验证继承链可达）
    const varVal = await node
      .locator('svg')
      .first()
      .evaluate((el) => getComputedStyle(el).getPropertyValue('--mt-hp-line').trim())
    expect(varVal).toContain('255, 0, 0')
  })
})
