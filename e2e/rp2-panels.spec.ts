import { test, expect } from '@playwright/test'
import { loginAsAdmin, putScreen, getScreen, sweepV2Screens, blankScreen } from './helpers'

// R-P2：右侧属性面板的帧动画 / 子画面（model）编辑入口 → 保存落库
const slug = 'e2e-v2-rp2'

test.describe('R-P2 编辑器 UI（帧动画 / 子画面）', () => {
  test.beforeAll(async () => {
    await sweepV2Screens()
    await putScreen(slug, blankScreen('E2E-V2 R-P2'))
  })
  test.afterAll(async () => {
    await sweepV2Screens()
  })

  test('帧动画：拖入图元 → 添加帧动画 → 保存 → doc.animations 落库', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    const canvas = page.locator('#mtCanvasArea')
    await expect(canvas).toBeVisible({ timeout: 40_000 })

    const group = page.locator('.el-collapse-item', { hasText: '过程设备' }).first()
    await group.locator('.el-collapse-item__header').click()
    const draggable = group.locator('div[draggable="true"]:has(img[src*="ah-pump"])')
    await expect(draggable).toHaveCount(1)
    await draggable.dragTo(canvas, { targetPosition: { x: 220, y: 180 } })
    await expect(canvas.locator('[id^="ah-pump-"]')).toHaveCount(1)

    const aside = page.locator('#mt-right-aside')
    await expect(aside).toContainText('帧动画（关键帧）')
    await aside.locator('.el-collapse-item__header', { hasText: '帧动画（关键帧）' }).click()
    await aside.getByRole('button', { name: '添加帧动画' }).click()
    await expect(aside).toContainText('动画1')

    const putReq = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().includes(`/screens/${slug}`),
    )
    await page.locator('button .el-icon[title="保存"]').click()
    expect((await putReq).status()).toBe(200)

    const saved = await getScreen(slug)
    const json = saved!.doc.json as Array<{ animations?: Array<{ name: string; frames: unknown[] }> }>
    expect(json).toHaveLength(1)
    expect(json[0].animations?.[0]?.name).toBe('动画1')
    expect(json[0].animations?.[0]?.frames.length).toBe(1)
  })

  test('子画面：面板存在 → 应用子画面 JSON → 保存 → doc.model_json 落库', async ({ page }) => {
    // 直接播种一个 model 图元（拖放路径由 edit-roundtrip 的同类机制覆盖；这里聚焦面板→落库）
    const doc = blankScreen('E2E-V2 R-P2 子画面')
    doc.json = [{
      id: 'sys-model-e2e',
      title: '子画面',
      type: 'model',
      binfo: { left: 80, top: 80, width: 400, height: 300, angle: 0 },
      props: {},
      resize: true, rotate: true, lock: false, active: false, hide: false,
      common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
      events: [], ports: [],
      model_json: { canvasCfg: { width: 800, height: 600, scale: 1, color: '', img: '' }, gridCfg: { enabled: false, align: false, size: 10 }, json: [] },
    }]
    await putScreen(slug, doc)
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    const canvas = page.locator('#mtCanvasArea')
    await expect(canvas).toBeVisible({ timeout: 40_000 })

    // 左侧图库已注册内置「子画面」项（稳定 data-item-id）
    const group = page.locator('.el-collapse-item', { hasText: '系统组件' }).first()
    await group.locator('.el-collapse-item__header').first().click()
    await expect(group.locator('div[data-item-id="sys-model"]')).toHaveCount(1)

    // 选中画面上的 model 图元 → 右侧出现子画面面板
    await canvas.locator('#sys-model-e2e').click()
    const aside = page.locator('#mt-right-aside')
    await expect(aside).toContainText('子画面（model）')
    await aside.locator('.el-collapse-item__header', { hasText: '子画面（model）' }).click()
    await aside.locator('textarea').fill('[{"id":"child-1","tag":"text-vue"}]')
    await aside.getByRole('button', { name: '应用 JSON' }).click()
    await expect(aside).toContainText('子图元数')

    const putReq = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().includes(`/screens/${slug}`),
    )
    await page.locator('button .el-icon[title="保存"]').click()
    expect((await putReq).status()).toBe(200)

    const saved = await getScreen(slug)
    const json = saved!.doc.json as Array<{ type: string; model_json?: { json: unknown[] } }>
    expect(json).toHaveLength(1)
    expect(json[0].type).toBe('model')
    expect(json[0].model_json?.json).toHaveLength(1)
  })
})
