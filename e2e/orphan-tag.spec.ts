import { test, expect } from '@playwright/test'
import { loginAsAdmin, putScreen, sweepV2Screens, blankScreen } from './helpers'

/**
 * 含未注册 tag 的画面不崩屏。
 *
 * 背景：hmi-core v0.8.1 修掉了一个上游遗留缺陷——`render-item` 用
 * `item_json.symbol!.symbol_id` 取符号，`!` 是假的非空断言：未注册 tag 的图元
 * 在归一化时按「浅展开透传」处理、没有 symbol 字段 → 取属性抛 TypeError →
 * **整个画布渲染中断**（整屏白掉）。上游 maotu 0.6.5 同样如此（双实现深比对实证）。
 *
 * 本仓（v2）另有 plugin-fallback 兜底（未注册 tag → 「插件缺席」占位），
 * 所以走的是宿主兜底路径；hmi-core 自身的占位（`.orphan-symbol`）在无宿主兜底时生效。
 * 断言写成**与实现无关**的形式：图元被渲染出来、界面上能看到它的 tag、没有未捕获异常。
 */
const ORPHAN = 'e2e-v2-orphan-tag'
const OK = 'e2e-v2-orphan-ok'

/** 画面里放一个未注册 tag 的 svg 图元 + 一个正常图元（验证正常图元不受影响） */
function docWithOrphan(): Record<string, unknown> {
  const base = blankScreen(ORPHAN)
  const json = (base.json as unknown[]) ?? []
  json.push({
    id: 'orphan-1', title: '未注册图元', type: 'svg', tag: 'unregistered-tag-xyz',
    binfo: { left: 40, top: 40, width: 120, height: 80, angle: 0 },
    props: {}, events: [], ports: [], active: false, hide: false, lock: false,
    resize: true, rotate: true,
    common_animations: { val: '', delay: '', speed: '', repeat: '' },
  })
  return { ...base, json }
}

test.describe('未注册 tag 的图元：占位而非崩屏', () => {
  test.beforeAll(async () => {
    await sweepV2Screens()
    await putScreen(ORPHAN, docWithOrphan())
    await putScreen(OK, blankScreen(OK))
  })

  test.afterAll(async () => {
    await sweepV2Screens()
  })

  test('运行页：无未捕获异常、页面渲染出来、占位可见', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (e) => pageErrors.push(e.message))
    await loginAsAdmin(page)
    await page.goto(`/view/${ORPHAN}`)
    // 运行页用 MtPreview（画布 class 是 .canvasArea；#mtCanvasArea 是编辑页 render-core 的）
    await page.waitForSelector('.canvasArea', { timeout: 40_000 })
    await page.waitForTimeout(1200)

    // 整屏没崩：画布在、图元被渲染出来
    await expect(page.locator('.canvasArea')).toHaveCount(1)
    await expect(page.locator('#orphan-1')).toHaveCount(1)
    // 界面上能看到缺失的 tag 名（宿主兜底占位或 hmi-core 占位，二者其一）
    await expect(page.locator('#orphan-1')).toContainText('unregistered-tag-xyz')
    // 没有未捕获异常
    expect(pageErrors, `页面异常：${pageErrors.join(' | ')}`).toEqual([])
  })

  test('编辑页：同样不崩，占位可见', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (e) => pageErrors.push(e.message))
    await loginAsAdmin(page)
    await page.goto(`/edit/${ORPHAN}`)
    await page.waitForSelector('#mt-edit', { timeout: 40_000 })
    await page.waitForTimeout(1500)

    await expect(page.locator('#orphan-1')).toHaveCount(1)
    await expect(page.locator('#orphan-1')).toContainText('unregistered-tag-xyz')
    expect(pageErrors, `页面异常：${pageErrors.join(' | ')}`).toEqual([])
  })
})
