import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { loginAsAdmin, rsiotLogin, RSIOT } from './helpers'

/**
 * 3D 编辑器保存往返（审查 H1 回归，2026-12-02）：绑定 / 事件 / 初始视角 / 乐观锁冲突。
 *
 * 断言对象是**库里的文档**（GET /api/v1/scenes/<id>），不是面板状态——修复前（hmi-core ≤ v0.10.5）
 * 面板显示「已添加」、保存也成功（版本 +1），但库里 bindings=[]，刷新即丢。
 * 数据隔离：e2e-v2-3d-rt-*（种子 = iot-plant-3d 的副本；原场景只 GET 不写）。
 */
const SLUG = 'e2e-v2-3d-rt'
const SRC = 'iot-plant-3d'
/** 宿主给编辑器的自动保存间隔（Scene3DEditHost.vue `:auto-save-ms`）；冲突用例等一个周期多 */
const AUTO_SAVE_MS = 15000

type Doc = { id: string; version: number; doc: Record<string, any> }

test.describe('3D 编辑器保存往返（内核语义层合并）', () => {
  // 每条用例在 beforeEach 重新播种，互不依赖（workers:1 顺序执行）；不用 serial——
  // 一条红不应掩盖其余三条的结果
  let token = ''
  const headers = () => ({ Authorization: `Bearer ${token}` })
  const getDoc = async (request: APIRequestContext): Promise<Doc> =>
    (await request.get(`${RSIOT}/api/v1/scenes/${SLUG}`, { headers: headers() })).json()

  test.beforeAll(async () => {
    token = (await rsiotLogin()).token
  })

  test.beforeEach(async ({ request }) => {
    // 每条用例重新播种：种子副本 + 语义层清空（initialView 保留种子基线，供 RT-3 比对）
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

  /** 打开编辑页并等 vendor 装配完成（window.editor.persistenceManager 就绪） */
  async function openEditor(page: Page): Promise<void> {
    await loginAsAdmin(page)
    await page.goto(`/edit3d/${SLUG}`)
    await expect(page.locator('.scene-tree-panel')).toBeVisible({ timeout: 30000 })
    await page.waitForFunction(() => !!(window as unknown as { editor?: { persistenceManager?: unknown } }).editor?.persistenceManager, null, { timeout: 30000 })
    await page.waitForTimeout(800)
  }

  /** 选中场景树第一个对象 */
  async function selectFirst(page: Page): Promise<void> {
    await page.locator('.scene-tree-panel .tree-item').first().click()
    await page.waitForTimeout(400)
  }

  async function openTab(page: Page, label: string): Promise<void> {
    await page.locator('.mt-scene-tab', { hasText: label }).click()
  }

  /** 轮询库中文档直到谓词成立（超时返回最后一次读数，由断言报出） */
  async function waitDoc(request: APIRequestContext, pred: (d: Doc) => boolean, timeout = 12000): Promise<Doc> {
    const t0 = Date.now()
    let d = await getDoc(request)
    while (!pred(d) && Date.now() - t0 <= timeout) {
      await new Promise((r) => setTimeout(r, 400))
      d = await getDoc(request)
    }
    return d
  }

  /** 💾 保存并等库版本前进（保存真发生） */
  async function saveAndBump(request: APIRequestContext, page: Page): Promise<{ before: Doc; after: Doc }> {
    const before = await getDoc(request)
    await page.locator('.toolbar .save-btn').click()
    const after = await waitDoc(request, (d) => d.version > before.version)
    return { before, after }
  }

  const bidsOf = (d: Doc) => new Set<string>((d.doc.objects as Array<{ bid: string }>).map((o) => o.bid))

  test('RT-1 绑定往返：面板新增绑定 → 保存 → 库里有 → 刷新后面板仍在', async ({ page, request }) => {
    await openEditor(page)
    await selectFirst(page)
    await openTab(page, '绑定')
    const panel = page.locator('.bind-panel')
    await panel.locator('.bind-add .el-select').first().click()
    await page.locator('.el-select-dropdown:visible .el-select-dropdown__item').first().click()
    await panel.getByRole('button', { name: '添加' }).click()
    await expect(panel.locator('.bind-list .bind-item')).toHaveCount(1)

    const { before, after } = await saveAndBump(request, page)
    expect(after.version, '保存应写入新版本').toBe(before.version + 1)
    const bindings = after.doc.bindings as Array<{ targetBid: string; field: string }>
    expect(bindings, '绑定应落库（修复前为 []）').toHaveLength(1)
    expect(bidsOf(after).has(bindings[0].targetBid), '绑定指向场景内对象').toBe(true)
    expect(bindings[0].field).toMatch(/^[a-z0-9_]+\.[a-z0-9_]+$/i)

    await page.reload()
    await expect(page.locator('.scene-tree-panel')).toBeVisible({ timeout: 30000 })
    await page.waitForTimeout(1500)
    await selectFirst(page)
    await openTab(page, '绑定')
    await expect(page.locator('.bind-panel .bind-list .bind-item'), '刷新后绑定仍在（不是只在内存）').toHaveCount(1)
  })

  test('RT-2 事件往返：面板新增点击规则 → 保存 → 库里有 → 刷新后面板仍在', async ({ page, request }) => {
    await openEditor(page)
    await selectFirst(page)
    await openTab(page, '事件')
    await page.locator('.evt-add-btn', { hasText: '相机聚焦对象' }).click()
    await expect(page.locator('.evt-panel .evt-item')).toHaveCount(1)

    const { before, after } = await saveAndBump(request, page)
    expect(after.version).toBe(before.version + 1)
    const events = after.doc.events as Array<{ on: { type: string; targetBid: string }; do: { type: string } }>
    expect(events, '事件应落库（修复前为 []）').toHaveLength(1)
    expect(events[0].on.type).toBe('click')
    expect(events[0].do.type).toBe('focus')
    expect(bidsOf(after).has(events[0].on.targetBid)).toBe(true)

    await page.reload()
    await expect(page.locator('.scene-tree-panel')).toBeVisible({ timeout: 30000 })
    await page.waitForTimeout(1500)
    await selectFirst(page)
    await openTab(page, '事件')
    await expect(page.locator('.evt-panel .evt-item'), '刷新后事件仍在').toHaveCount(1)
  })

  test('RT-3 初始视角往返：「保存视角」→ 库里 initialView 改变 → 刷新后仍是新视角（后续保存不回退）', async ({ page, request }) => {
    const before = await getDoc(request)
    const view0 = JSON.stringify(before.doc.scene?.initialView)
    await openEditor(page)

    // 转动轨道相机（在空白处拖拽）；确认相机确实移动了再保存
    const getView = () => page.evaluate(() => (window as unknown as { editor: { sceneManager: { getView(): unknown } } }).editor.sceneManager.getView())
    const canvas = page.locator('.mt-scene-stage canvas').first()
    const box = (await canvas.boundingBox())!
    const v0 = await getView()
    for (const [fx, fy] of [[0.2, 0.3], [0.7, 0.6], [0.4, 0.8]]) {
      await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * fx + 160, box.y + box.height * fy + 60, { steps: 12 })
      await page.mouse.up()
      await page.waitForTimeout(300)
      if (JSON.stringify(await getView()) !== JSON.stringify(v0)) break
    }
    expect(JSON.stringify(await getView()), '前置：相机已移动').not.toBe(JSON.stringify(v0))

    await openTab(page, '场景')
    await page.locator('.save-view-btn').click()
    const after = await waitDoc(request, (d) => JSON.stringify(d.doc.scene?.initialView) !== view0)
    const view1 = JSON.stringify(after.doc.scene?.initialView)
    expect(view1, 'initialView 应落库（修复前提示已保存但库里不变）').not.toBe(view0)
    expect(after.doc.scene.initialView, '形状为 {position:{x,y,z}, target:{x,y,z}}（不是布尔值）').toEqual(
      expect.objectContaining({ position: expect.objectContaining({ x: expect.any(Number) }), target: expect.objectContaining({ x: expect.any(Number) }) }),
    )

    // 刷新：编辑器按新 initialView 装配；再等一个自动保存周期，确认后续保存不会把它改回旧值
    await page.reload()
    await expect(page.locator('.scene-tree-panel')).toBeVisible({ timeout: 30000 })
    await page.waitForFunction(() => !!(window as unknown as { editor?: { persistenceManager?: unknown } }).editor?.persistenceManager, null, { timeout: 30000 })
    // 相机位置是 Float32、文档里是 double：按坐标容差比较（1e-5 相对误差内）
    const near = (a: unknown, b: unknown) =>
      Math.abs((a as number) - (b as number)) <= 1e-5 * Math.max(1, Math.abs(b as number))
    const viewNow = (await getView()) as { position: Record<'x' | 'y' | 'z', number>; target: Record<'x' | 'y' | 'z', number> }
    const saved = JSON.parse(view1) as typeof viewNow
    for (const k of ['position', 'target'] as const) {
      for (const axis of ['x', 'y', 'z'] as const) {
        expect(near(viewNow[k][axis], saved[k][axis]), `刷新后相机在新视角 ${k}.${axis}`).toBe(true)
      }
    }
    // 再做一次绑定保存，确认后续保存不会把 initialView 改回旧值
    await selectFirst(page)
    await openTab(page, '绑定')
    const panel = page.locator('.bind-panel')
    await panel.locator('.bind-add .el-select').first().click()
    await page.locator('.el-select-dropdown:visible .el-select-dropdown__item').first().click()
    await panel.getByRole('button', { name: '添加' }).click()
    const { after: after2 } = await saveAndBump(request, page)
    expect(after2.version, '后续保存确实写入新版本').toBeGreaterThan(after.version)
    expect(JSON.stringify(after2.doc.scene?.initialView), '后续保存不回退 initialView').toBe(view1)
  })

  test('RT-4 乐观锁冲突：他人先保存 → 本窗口保存被拒且不覆盖 → 冲突后不再发保存请求', async ({ page, request }) => {
    const before = await getDoc(request)
    await openEditor(page)
    await selectFirst(page)
    await openTab(page, '绑定')
    const panel = page.locator('.bind-panel')
    await panel.locator('.bind-add .el-select').first().click()
    await page.locator('.el-select-dropdown:visible .el-select-dropdown__item').first().click()
    await panel.getByRole('button', { name: '添加' }).click()
    await expect(panel.locator('.bind-list .bind-item')).toHaveCount(1)

    // 另一「窗口」先落库（带 if_version）→ 服务端版本 +1
    const ext = { ...before.doc, meta: { ...before.doc.meta, name: '外部窗口的修改' } }
    const extPut = await request.put(`${RSIOT}/api/v1/scenes/${SLUG}?if_version=${before.version}`, { headers: headers(), data: ext })
    expect(extPut.status(), '外部保存应成功').toBeLessThan(300)

    // 本窗口保存 → 冲突：提示用户、不写入（他人的修改不被覆盖）
    await page.locator('.toolbar .save-btn').click()
    await expect(page.locator('.el-message').filter({ hasText: '其他窗口修改' })).toBeVisible({ timeout: 10000 })
    await page.waitForTimeout(800)
    const after = await getDoc(request)
    expect(after.doc.meta.name, '他人的修改未被覆盖').toBe('外部窗口的修改')
    expect(after.doc.bindings, '冲突不写入（本窗口改动未落库）').toHaveLength(0)

    // 冲突后自动保存即停：一个周期内零保存请求（修复前 vendor 定时器每周期仍 PUT 一次撞 409）
    let puts = 0
    const onRequest = (req: { method(): string; url(): string }) => {
      if (req.method() === 'PUT' && req.url().includes(`/api/v1/scenes/${SLUG}`)) puts++
    }
    page.on('request', onRequest)
    await page.waitForTimeout(AUTO_SAVE_MS + 2000)
    page.off('request', onRequest)
    expect(puts, '冲突后不应再有保存请求').toBe(0)
    expect((await getDoc(request)).version, '版本不再变化').toBe(after.version)
  })

  test('RT-5 场景名往返（审查 A1）：场景面板改名 → 保存 → 库里 meta.name 更新 → 刷新仍显示新名', async ({ page, request }) => {
    await openEditor(page)
    await openTab(page, '场景')
    const nameInput = page.locator('.scene-settings-panel input[type="text"]').first()
    await nameInput.fill('改名后的测试场景')
    await nameInput.dispatchEvent('input')

    const { before, after } = await saveAndBump(request, page)
    expect(after.version).toBe(before.version + 1)
    expect(after.doc.meta?.name, '新场景名应落库').toBe('改名后的测试场景')

    await page.reload()
    await expect(page.locator('.scene-tree-panel')).toBeVisible({ timeout: 30000 })
    await page.waitForFunction(() => !!(window as unknown as { editor?: { persistenceManager?: unknown } }).editor?.persistenceManager, null, { timeout: 30000 })
    await openTab(page, '场景')
    await expect(page.locator('.scene-settings-panel input[type="text"]').first()).toHaveValue('改名后的测试场景')
  })

  test('RT-6 无改动不写库（审查 A2）：打开后不做任何编辑，等一个自动保存周期版本不涨', async ({ page, request }) => {
    await openEditor(page)
    // 等首次装配稳定后记录基线版本
    await page.waitForTimeout(1000)
    const before = await getDoc(request)
    let puts = 0
    const onRequest = (req: { method(): string; url(): string }) => {
      if (req.method() === 'PUT' && req.url().includes(`/api/v1/scenes/${SLUG}`)) puts++
    }
    page.on('request', onRequest)
    await page.waitForTimeout(AUTO_SAVE_MS + 2000)
    page.off('request', onRequest)
    expect(puts, '无改动时不应发 PUT').toBe(0)
    expect((await getDoc(request)).version, '无改动时版本不应涨').toBe(before.version)
  })
})
