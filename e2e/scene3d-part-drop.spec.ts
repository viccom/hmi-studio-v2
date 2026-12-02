import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { loginAsAdmin, rsiotLogin, RSIOT } from './helpers'
import { INDUSTRIAL_PARTS } from '../src/modules3d/adapter/industrial-parts'

/**
 * 工业图元拖放（审查 B 类 · P1 批次 1 回归，2026-12-03）。
 *
 * 断言对象是**场景树与库里的文档**，不是面板状态——修复前（hmi-core ≤ v0.10.6）内核 Viewport 的
 * 对象工厂 `buildPartObjects` 声明在 `onMounted` 回调内部，而拖放处理 `onDrop` 在 setup 作用域：
 * 词法上取不到 → 拖入工业图元直接 `ReferenceError`，场景树不变、文档不涨对象。
 * 此前无任何用例覆盖该路径（e2e 只断言过物料库可见）。
 * 数据隔离：e2e-v2-3d-part（种子 = iot-plant-3d 的副本；原场景只 GET 不写）。
 */
const SLUG = 'e2e-v2-3d-part'
const SRC = 'iot-plant-3d'

type Doc = { id: string; version: number; doc: Record<string, any> }

test.describe('3D 编辑器工业图元拖放（内核 part-factory）', () => {
  let token = ''
  const headers = () => ({ Authorization: `Bearer ${token}` })
  const getDoc = async (request: APIRequestContext): Promise<Doc> =>
    (await request.get(`${RSIOT}/api/v1/scenes/${SLUG}`, { headers: headers() })).json()

  test.beforeAll(async () => {
    token = (await rsiotLogin()).token
  })

  test.beforeEach(async ({ request }) => {
    const src = await (await request.get(`${RSIOT}/api/v1/scenes/${SRC}`, { headers: headers() })).json()
    const seed = { ...(src.doc ?? src), meta: { ...src.doc.meta, name: SLUG }, bindings: [], events: [] }
    await request.delete(`${RSIOT}/api/v1/scenes/${SLUG}`, { headers: headers() })
    const put = await request.put(`${RSIOT}/api/v1/scenes/${SLUG}`, { headers: headers(), data: seed })
    expect(put.ok(), `播种 ${SLUG}`).toBeTruthy()
  })

  test.afterAll(async ({ request }) => {
    await request.delete(`${RSIOT}/api/v1/scenes/${SLUG}`, { headers: headers() })
    const gone = await request.get(`${RSIOT}/api/v1/scenes/${SLUG}`, { headers: headers() })
    expect(gone.status(), '清理后不应残留').toBe(404)
  })

  test('PD-1 物料库拖入工业图元：场景树新增 N 个子件 → 无脚本错误 → 保存后库里 objects 增加 N 个', async ({ page, request }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (e) => pageErrors.push(String(e.message ?? e)))

    await loginAsAdmin(page)
    await page.goto(`/edit3d/${SLUG}`)
    await expect(page.locator('.scene-tree-panel')).toBeVisible({ timeout: 30000 })
    await page.waitForFunction(
      () => !!(window as unknown as { editor?: { persistenceManager?: unknown } }).editor?.persistenceManager,
      null,
      { timeout: 30000 },
    )
    // 等场景装载完成（加载遮罩在完整装载 500ms 后隐藏）
    await expect(page.locator('.scene-loading-overlay')).toBeHidden({ timeout: 60000 })
    await page.waitForTimeout(500)

    const tree = page.locator('.scene-tree-panel .tree-item')
    const before = await tree.count()
    expect(before, '前置：种子场景有对象').toBeGreaterThan(0)

    const item = page.locator('.library-panel .industrial-item').first()
    const partName = (await item.getAttribute('title')) ?? ''
    const part = INDUSTRIAL_PARTS.find((p) => p.name === partName)
    expect(part, `前置：物料库首项是已登记的工业图元（「${partName}」）`).toBeTruthy()
    const n = part!.specs.length
    expect(n, '前置：该图元至少 1 个子件').toBeGreaterThan(0)

    await item.dragTo(page.locator('.viewport-container'), { targetPosition: { x: 320, y: 220 } })

    // 先断言无脚本错误（失败时直接看到根因文本），再断言场景树数量。
    // 每个子件是独立的顶层对象（不包 Group——上游按对象序列化，Group 会吞子件 bid）。
    expect(pageErrors, '拖放不得抛未捕获脚本错误').toEqual([])
    await expect(tree, '拖入后场景树新增该图元的全部子件').toHaveCount(before + n, { timeout: 10000 })

    // 落库：保存后 objects 增加同样的数量，新对象名以「<图元名> <序号>/」开头
    const docBefore = await getDoc(request)
    await page.locator('.toolbar .save-btn').click()
    await expect
      .poll(async () => (await getDoc(request)).version, { timeout: 12000 })
      .toBe(docBefore.version + 1)
    const docAfter = await getDoc(request)
    // vendor 序列化形状：每个对象顶层带 `id`/`bid`（= 入场景时的 userData.bid）与 `name`
    const objects = docAfter.doc.objects as Array<{ name?: string; bid?: string }>
    expect(objects.length, '库里 objects 增加全部子件').toBe(docBefore.doc.objects.length + n)
    const added = objects.slice(docBefore.doc.objects.length)
    for (const o of added) {
      expect(o.name?.startsWith(`${partName} `), `新对象名归属该图元：${o.name}`).toBe(true)
      expect(o.bid, '子件带独立 bid（可单独绑点位）').toMatch(/^bid_[a-z0-9]+_[a-z0-9]+$/)
    }
    expect(new Set(added.map((o) => o.bid)).size, '各子件 bid 互不相同').toBe(n)
  })
})
