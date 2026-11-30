import { test, expect } from '@playwright/test'
import { loginAsAdmin, putScreen, sweepV2Screens, blankScreen } from './helpers'

// A2：事件设置 UI 补齐 maotu 0.6.x 的 8 种图元级事件类型
// （此前仅 4 种：click/dblclick/mouseover/mouseout）
// 对应 hmi-core commit be26004 / v0.2.0
const slug = 'e2e-v2-event-types'

test.describe('A2 事件类型下拉（编辑器右面板）', () => {
  test.beforeAll(async () => {
    await sweepV2Screens()
    await putScreen(slug, blankScreen('E2E-V2 事件类型'))
  })

  test.afterAll(async () => {
    await sweepV2Screens()
  })

  test('事件 tab 的事件类型下拉含 8 种（maotu 0.6.5 对齐）', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    const canvas = page.locator('#mtCanvasArea')
    await expect(canvas).toBeVisible({ timeout: 40_000 })

    // 拖入一个图元（右侧属性面板需要选中项）
    const group = page.locator('.el-collapse-item', { hasText: '过程设备' }).first()
    await group.locator('.el-collapse-item__header').click()
    const draggable = group.locator('div[draggable="true"]:has(img[src*="ah-pump"])')
    await expect(draggable).toHaveCount(1)
    await draggable.dragTo(canvas, { targetPosition: { x: 200, y: 150 } })
    await expect(canvas.locator('[id^="ah-pump-"]')).toHaveCount(1)

    // 右面板 → 事件 tab
    const right = page.locator('#mt-right-aside')
    await expect(right).toBeVisible({ timeout: 20_000 })
    await right.locator('.el-tabs__item', { hasText: '事件' }).first().click()
    await expect(right.locator('text=添加事件')).toBeVisible({ timeout: 20_000 })

    // 添加一条事件 → 展开该事件条目（el-collapse 默认折叠）→ 打开事件类型下拉
    await right.locator('button', { hasText: '添加事件' }).first().click()
    // 事件条目标题形如「事件1」
    const eventItem = right.locator('.el-collapse-item').filter({ hasText: '事件1' }).first()
    await expect(eventItem).toHaveCount(1, { timeout: 20_000 })
    await eventItem.locator('.el-collapse-item__header').click()

    const typeSelect = eventItem.locator('.el-form-item').filter({ hasText: '事件类型' }).locator('.el-select').first()
    await expect(typeSelect).toBeVisible({ timeout: 20_000 })
    await typeSelect.click()

    // 8 种类型都在下拉里
    const options = page.locator('.el-select-dropdown__item:visible')
    await expect(options).toHaveCount(8, { timeout: 20_000 })
    const labels = await options.allInnerTexts()
    for (const l of ['单击', '双击', '鼠标移入', '鼠标移出', '获取焦点', '失去焦点', '输入', '变更']) {
      expect(labels.map((x) => x.trim())).toContain(l)
    }
  })
})
