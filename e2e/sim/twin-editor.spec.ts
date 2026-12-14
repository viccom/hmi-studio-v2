import { test, expect, request } from '@playwright/test'
import { loginSim, simApi, V2_SIM_PREFIX } from './helpers'

/**
 * 阶段 2 的"所见即所得"回归（方案 E2 / E3 / E4）+ 深度审查补正的回归。
 *
 * 数据流是内核 K1 的三件套：`onDocChange`（去抖后推文档）→ 宿主投影 → MtTwinViewer；
 * 写回走 `getItem` / `patchItem` + `commitHistory`（`twin3d` 落在编辑器文档里，不是宿主旁路表）。
 * K7 保证连续推文档不重建 WebGL 场景、相机不跳——本文件用"canvas 是同一个 DOM 节点"把它锁住
 * （重建后 canvas 会被换掉；旧用例只数"有 1 个 canvas"，重建后也是 1 个，没有区分性）。
 */

// 视口按用户实际窗口（约 2000×1135）。默认 1280×720 下开着 400px 孪生窗格后，内核编辑器自带的
// 左右侧栏（200 + 260）会把画布主区压到 420px，画布右侧的图元被内核右侧栏盖住——拖动 / 点击会落在侧栏上。
test.use({ viewport: { width: 2000, height: 1135 } })

const SLUG = V2_SIM_PREFIX + 'editor-twin'

interface SeedItem {
  id: string
  title: string
  type: string
  tag: string
  binfo: { angle: number; left: number; top: number; width: number; height: number }
  common_animations: { val: string; delay: string; speed: string; repeat: string }
  events: unknown[]
  ports: unknown[]
  resize: boolean
  rotate: boolean
  lock: boolean
  active: boolean
  hide: boolean
  props: Record<string, unknown>
  binds?: unknown[]
  twin3d?: Record<string, unknown>
}

const anim = (): { val: string; delay: string; speed: string; repeat: string } =>
  ({ val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' })

function svgItem(id: string, tag: string, left: number, top: number, props: Record<string, unknown> = {}, extra: Partial<SeedItem> = {}): SeedItem {
  return {
    id, title: id, type: 'svg', tag,
    binfo: { angle: 0, left, top, width: 120, height: 120 },
    common_animations: anim(), events: [], ports: [],
    resize: true, rotate: true, lock: false, active: false, hide: false,
    props, ...extra,
  }
}

/** 两台设备（罐 + 泵）+ 一条已吸附的管线：投影 2 设备 / 1 管线，报告零缺漏 */
function templateDoc(): Record<string, unknown> {
  const tank = svgItem('dev_pt1', 'ah-tank', 150, 300, { h: 0 }, {
    binds: [{ id: 'b1', pel_id: 'dev_pt1', bind_id: 'dev_pt1.level', bind_name: 'level', bind_attr: 'props.h.val', bind_mapping: [], triggers: [] }],
  })
  tank.binfo.width = 120
  const pump = svgItem('dev_em1', 'ah-pump', 380, 300, { animation: false, fill: '#8c8c8c' }, {
    binds: [{ id: 'b2', pel_id: 'dev_em1', bind_id: 'dev_em1.load_status', bind_name: 'load_status', bind_attr: 'props.animation.val', bind_mapping: [], triggers: [] }],
  })
  const line: SeedItem = {
    id: 'ln-1', title: 'ln-1', type: 'sys-line', tag: 'sys-line',
    binfo: { angle: 0, left: 270, top: 360, width: 0, height: 0 },
    common_animations: anim(), events: [], ports: [], resize: false, rotate: false, lock: false, active: false, hide: false,
    props: {
      stroke: '#8A939D', 'stroke-width': 2, 'marker-start': false, 'marker-end': true,
      point_position: [{ x: 0, y: 0 }, { x: 110, y: 0 }],
      bind_anchors: { start: { type: 'rc', id: 'dev_pt1' }, end: { type: 'lc', id: 'dev_em1' } },
      ani_type: 'flow', ani_color: '#0a7ae2', ani_dur: 3, ani_play: true, ani_reverse: false,
    },
  }
  return {
    name: 'E2E 编辑预览',
    canvasCfg: {
      width: 800, height: 600, scale: 1, color: '#141414', img: '',
      guide: false, adsorp: false, adsorp_diff: 3,
      transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
    },
    gridCfg: { enabled: false, align: false, size: 10 },
    json: [tank, pump, line], eventList: [], eventFlow: [],
  }
}

type SavedDoc = { doc: { json: Array<{ id: string; title?: string; type: string; twin3d?: Record<string, unknown> }> } }

async function seed(page: import('@playwright/test').Page, slug = SLUG, doc: Record<string, unknown> = templateDoc()): Promise<void> {
  const api = await simApi(page)
  const res = await api.put('/api/v1/screens/' + slug, doc)
  expect(res.status()).toBe(200)
}

async function openEditor(page: import('@playwright/test').Page, slug = SLUG): Promise<void> {
  await page.goto('/edit/' + slug)
  await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
}

/** 保存并取回库里的文档真相 */
async function saveAndGet(page: import('@playwright/test').Page, slug = SLUG): Promise<SavedDoc> {
  const putReq = page.waitForResponse(
    (r) => r.request().method() === 'PUT' && r.url().includes('/screens/' + slug),
    { timeout: 20_000 },
  )
  await page.locator('button .el-icon[title="保存"]').click()
  expect((await putReq).status()).toBe(200)
  await page.waitForTimeout(500)
  const api = await simApi(page)
  const got = await api.get('/api/v1/screens/' + slug)
  return (await got.json()) as SavedDoc
}

const itemOf = (doc: SavedDoc, id: string) => doc.doc.json.find((it) => it.id === id)!

/** 铭牌 style 里的 transform（= 它在屏幕上的位置）；border-color 会随状态变，不能整串比 */
function transformOf(style: string | null): string {
  const m = /transform:\s*([^;]+)/.exec(style ?? '')
  return m ? m[1]! : ''
}

async function cleanupSim(): Promise<void> {
  const ctx = await request.newContext({ baseURL: 'http://127.0.0.1:5295' })
  const login = await ctx.post('/api/v1/user/login', { data: { user_id: 'admin', pass: 'admin' } })
  const token = ((await login.json()) as { token: string }).token
  const headers = { authorization: 'Bearer ' + token }
  const list = await ctx.get('/api/v1/screens', { headers })
  if (list.ok()) {
    const body = (await list.json()) as { screens: string[] }
    for (const id of body.screens.filter((s) => s.startsWith(V2_SIM_PREFIX))) {
      await ctx.delete('/api/v1/screens/' + id, { headers })
    }
  }
  await ctx.dispose()
}

test.describe('编辑器孪生窗格（E2/E3/E4）', () => {
  test.afterAll(cleanupSim)

  test('E3 打开 3D 预览：演示数据随时间喂点、关掉即离线；拖动后画布是同一个节点且铭牌跟随', async ({ page }) => {
    await loginSim(page)
    await seed(page)
    await openEditor(page)

    await page.getByTestId('edit-mode-both').click()
    const pane = page.getByTestId('twin-pane-host')
    await expect(pane).toBeVisible()
    const view = pane.getByTestId('twin-view')
    await expect(view).toBeVisible({ timeout: 40_000 })
    await expect(view.locator('.twin-title-sub')).toContainText('2 台设备')
    await expect(view.locator('.twin-title-sub')).toContainText('1 条管线')

    // 演示数据默认开：挂载即启动、每秒一拍（用喂点计数判定，不靠"读数恰好变化"——曲线在极值附近 1 位小数可能不动）
    const stage = pane.locator('.tp-stage')
    const ticks0 = Number(await stage.getAttribute('data-demo-ticks'))
    // 轮询而不是"固定等 N 秒再比"：无头 Chrome 的 WebGL 走软件渲染，机器慢时定时器会滞后
    await expect.poll(
      async () => Number(await stage.getAttribute('data-demo-ticks')) - ticks0,
      { timeout: 15_000, message: '演示数据应随时间持续喂点（每秒一拍）' },
    ).toBeGreaterThanOrEqual(2)
    // 有运行位的设备出现运行 / 停止（不是"离线"——那是没喂数据时的状态）
    const running = view.locator('.twin-plate-state').filter({ hasText: /运行|停止/ })
    await expect(running.first()).toBeVisible({ timeout: 15_000 })

    // 关掉演示数据：已喂的点值要清掉，设备回到离线（否则铭牌继续显示"运行"，与界面提示矛盾）
    await page.getByTestId('tp-demo').uncheck()
    await expect(running).toHaveCount(0, { timeout: 10_000 })
    await expect(view.locator('.twin-plate-state').filter({ hasText: '离线' }).first()).toBeVisible({ timeout: 10_000 })

    // 拖动泵 → 去抖后预览更新；K7：canvas 仍是**同一个 DOM 节点**（没 dispose 重建），铭牌位置跟着变
    const canvasBefore = await view.locator('canvas').elementHandle()
    if (!canvasBefore) throw new Error('3D canvas 不存在')
    // 没有 twin3d.label 时铭牌文案是图元 tag（ah-pump），不是 id
    const pumpPlate = view.locator('[data-testid="twin-plate"]', { hasText: 'ah-pump' })
    const styleBefore = await pumpPlate.getAttribute('style')
    // 相机没跳回总览：没动的设备（罐）铭牌在屏幕上的位置应保持不变
    const tankPlate = view.locator('[data-testid="twin-plate"]', { hasText: 'ah-tank' })
    const tankTransformBefore = transformOf(await tankPlate.getAttribute('style'))
    const box = await page.locator('#dev_em1').boundingBox()
    if (!box) throw new Error('dev_em1 不可见')
    await page.mouse.move(box.x + 40, box.y + 40)
    await page.mouse.down()
    await page.mouse.move(box.x + 120, box.y + 40, { steps: 8 })
    await page.mouse.up()
    // 等预览真的更新（节流 200ms + 去抖 500ms + 一帧），再核对两件事
    await expect(pumpPlate, '设备挪了，铭牌在 3D 里的位置应跟着变').not.toHaveAttribute('style', styleBefore ?? '', { timeout: 15_000 })
    expect(await canvasBefore.evaluate((el) => el.isConnected && el === document.querySelector('[data-testid="twin-pane-host"] .twin-stage canvas'))).toBe(true)
    expect(transformOf(await tankPlate.getAttribute('style')), '没动的设备铭牌位置不应变（相机没跳 / 没重取景）').toBe(tankTransformBefore)
  })

  test('E2 改铭牌 → 保存 → twin3d 持久（刷新后仍在），且不抹掉文档里已有的 model / extents 覆写', async ({ page }) => {
    await loginSim(page)
    const doc = templateDoc()
    const extents = { hx: 1, hz: 1, top: 2 }
    // 文档作者已经写了模型 / 占地覆写（本页不编辑这两项）
    ;(doc.json as SeedItem[]).find((it) => it.id === 'dev_em1')!.twin3d = { model: 'tank', extents, label: '原铭牌' }
    await seed(page, SLUG, doc)
    await openEditor(page)
    // 先选图元再切并排：单选设备时打开窗格会直接落到「3D 属性」
    await page.locator('#dev_em1').click()
    await page.waitForTimeout(400)
    await page.getByTestId('edit-mode-both').click()
    await page.getByTestId('tp-tab-props').click()
    const input = page.getByTestId('tp-label')
    await expect(input).toHaveValue('原铭牌')
    // 页面明示：还有本页不编辑的覆写（model 自 2026-12-08 起归 UI，foreign 只剩 extents）
    await expect(page.getByTestId('tp-foreign-keys')).toContainText('extents')
    // 模型键进下拉并显示成年人话（文档里的 tank）
    await expect(page.getByTestId('tp-model-current')).toContainText('tank')
    await input.fill('P-901 测试泵')
    await input.press('Enter')
    await page.waitForTimeout(600)

    const saved = await saveAndGet(page)
    expect(itemOf(saved, 'dev_em1').twin3d).toEqual({ model: 'tank', extents, label: 'P-901 测试泵' })

    // 刷新 → 3D 属性页回填
    await page.reload()
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    await page.locator('#dev_em1').click()
    await page.waitForTimeout(400)
    await page.getByTestId('edit-mode-both').click()
    await page.getByTestId('tp-tab-props').click()
    await expect(page.getByTestId('tp-label')).toHaveValue('P-901 测试泵')
  })

  test('人工路径①：3D 属性页换模型键 → 保存 → 刷新仍在；选「默认」恢复图元语义', async ({ page }) => {
    await loginSim(page)
    await seed(page, SLUG, templateDoc())
    await openEditor(page)
    await page.locator('#dev_em1').click()
    await page.waitForTimeout(400)
    await page.getByTestId('edit-mode-both').click()
    await page.getByTestId('tp-tab-props').click()

    // 下拉是 filterable 的：输入键名回车即选中（避开 teleport 到 body 的下拉项）
    await page.getByTestId('tp-model').click()
    await page.locator('.el-select-dropdown__item', { hasText: 'valve:ball' }).first().click()
    await page.waitForTimeout(600)
    await expect(page.getByTestId('tp-model-current')).toContainText('valve:ball')

    const saved = await saveAndGet(page)
    expect(itemOf(saved, 'dev_em1').twin3d?.model).toBe('valve:ball')

    // 刷新：表单从文档回填
    await page.reload()
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    await page.locator('#dev_em1').click()
    await page.waitForTimeout(400)
    await page.getByTestId('edit-mode-both').click()
    await page.getByTestId('tp-tab-props').click()
    await expect(page.getByTestId('tp-model-current')).toContainText('valve:ball')

    // 选回「默认」→ 覆写里的 model 被删（恢复图元语义；extents 之类非 UI 键不受影响）
    await page.getByTestId('tp-model').click()
    await page.locator('.el-select-dropdown__item', { hasText: '默认（跟随图元语义）' }).first().click()
    await page.waitForTimeout(600)
    const saved2 = await saveAndGet(page)
    expect(itemOf(saved2, 'dev_em1').twin3d?.model).toBeUndefined()
  })

  test('人工路径②：编辑器导入 .glb → 下拉出现 glb: 键并自动挂到图元 → 保存持久', async ({ page }) => {
    await loginSim(page)
    await seed(page, SLUG, templateDoc())
    await openEditor(page)
    await page.locator('#dev_em1').click()
    await page.waitForTimeout(400)
    await page.getByTestId('edit-mode-both').click()
    await page.getByTestId('tp-tab-props').click()

    // 真实的 Forma 产物（4 孔支架，44 KB，glTF 魔数已验）——隐藏 input 也能直接 setInputFiles
    // 选择器按 accept 收紧：模型设计器也有一个 .json 的隐藏 input 在同一个 .twin-pane 里
    await page.locator('.twin-pane input[type="file"][accept*="glb"]').setInputFiles('public/models/bracket.glb')
    await page.waitForTimeout(1200)

    await expect(page.getByTestId('tp-model-current')).toContainText('glb:')
    const saved = await saveAndGet(page)
    expect(String(itemOf(saved, 'dev_em1').twin3d?.model)).toMatch(/^glb:bracket-[0-9a-f]{8}$/)

    // 资产存在本机 localStorage，键可在下拉的「我导入的 GLB」组里再次选到
    const keys = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('webhmi_twin_glb_assets') ?? '{}')))
    expect(keys).toHaveLength(1)
  })

  // 说明：这不是缺陷修复用例，是**行为锁定**——撤销会清空选中（内核 onUndo 末尾 setSelectItems([])），
  // 3D 属性页随之回到"未选中"，重新选中必然从文档重载。若将来内核改成撤销时保留选中，
  // 本用例会红：那时需要给 3D 属性页补"twin3d 变了就重载草稿"，否则会把已撤销的铭牌写回。
  test('所见即所得：改铭牌后**不保存**，切回 3D 预览铭牌文字已经变了', async ({ page }) => {
    await loginSim(page)
    await seed(page)
    await openEditor(page)
    await page.locator('#dev_em1').click()
    await page.waitForTimeout(400)
    await page.getByTestId('edit-mode-both').click()
    await page.getByTestId('tp-tab-props').click()
    const input = page.getByTestId('tp-label')
    await input.fill('P-901 即时铭牌')
    await input.press('Enter')
    await page.waitForTimeout(900) // 内核节流 200ms + 宿主去抖 500ms + 一帧

    // 不点保存：预览里的铭牌已是新文字
    const view = page.getByTestId('twin-pane-host').getByTestId('twin-view')
    await page.getByTestId('tp-tab-preview').click()
    await expect(view.locator('[data-testid="twin-plate"]', { hasText: 'P-901 即时铭牌' })).toBeVisible({ timeout: 10_000 })
    await expect(view.locator('[data-testid="twin-plate"]', { hasText: 'ah-pump' })).toHaveCount(0)
  })

  test('E2 撤销上一次 3D 属性编辑后，再选中时表单反映撤销后的文档；接着只改偏航不会把铭牌写回', async ({ page }) => {
    await loginSim(page)
    await seed(page)
    await openEditor(page)
    await page.locator('#dev_em1').click()
    await page.waitForTimeout(400)
    await page.getByTestId('edit-mode-both').click()
    await page.getByTestId('tp-tab-props').click()
    const input = page.getByTestId('tp-label')
    await input.fill('会被撤销的铭牌')
    await input.press('Enter')
    await page.waitForTimeout(600)
    await expect(input).toHaveValue('会被撤销的铭牌')

    // 工具栏撤销 → 内核清空选中 → 3D 属性页回到"未选中"
    await page.locator('[title="撤销 Ctrl+Z"]').click()
    await page.waitForTimeout(900)
    await expect(page.getByTestId('tp-label')).toHaveCount(0)

    // 重新选中：表单是撤销后的文档（空），不是上一次输入的旧铭牌
    await page.locator('#dev_em1').click()
    await page.waitForTimeout(500)
    await expect(page.getByTestId('tp-label')).toHaveValue('')

    // 只改偏航 → 存档里不该出现铭牌
    const yaw = page.getByTestId('tp-yaw')
    await yaw.fill('10')
    await yaw.press('Enter')
    await page.waitForTimeout(600)
    const saved = await saveAndGet(page)
    expect(itemOf(saved, 'dev_em1').twin3d).toEqual({ yawDeg: 10 })
  })

  test('E2 对不进 3D 的图元给提示；区域只允许「在 3D 隐藏」', async ({ page }) => {
    await loginSim(page)
    const doc = templateDoc()
    const json = doc.json as SeedItem[]
    const zone = svgItem('zone-1', 'ah-zone-frame', 80, 200, { title: '示例区域' })
    zone.binfo = { angle: 0, left: 80, top: 200, width: 600, height: 260 }
    zone.resize = true
    const text: SeedItem = {
      id: 'txt-1', title: 'txt-1', type: 'vue', tag: 'text-vue',
      binfo: { angle: 0, left: 560, top: 520, width: 160, height: 30 },
      common_animations: anim(), events: [], ports: [], resize: true, rotate: true, lock: false, active: false, hide: false,
      props: { text: '只是文字', fill: '#ffffff' },
    }
    json.push(zone, text)
    await seed(page, SLUG, doc)
    await openEditor(page)

    // 区域：只有「在 3D 隐藏」生效，其余字段禁用并说明
    await page.locator('#zone-1').click()
    await page.waitForTimeout(400)
    await page.getByTestId('edit-mode-both').click()
    await page.getByTestId('tp-tab-props').click()
    await expect(page.getByTestId('tp-props')).toContainText('只支持「在 3D 隐藏」')
    await expect(page.getByTestId('tp-label')).toBeDisabled()
    await expect(page.getByTestId('tp-hidden')).toBeEnabled()

    // 展示件：不进 3D，整页不给可写的表单
    await page.getByTestId('edit-mode-2d').click() // 收起窗格，露出整张画布
    await page.locator('#txt-1').click()
    await page.waitForTimeout(400)
    await page.getByTestId('edit-mode-both').click()
    await page.getByTestId('tp-tab-props').click()
    await expect(page.getByTestId('tp-props-ineffective')).toContainText('不进 3D')
    await expect(page.getByTestId('tp-label')).toHaveCount(0)
  })

  test('投影报告：零缺漏；清空 3D 覆写后 twin3d 键被删掉', async ({ page }) => {
    await loginSim(page)
    await seed(page)
    await openEditor(page)
    await page.getByTestId('edit-mode-both').click()
    await page.getByTestId('tp-tab-report').click()
    await expect(page.getByTestId('tp-report')).toContainText('报告零缺漏')
    await expect(page.getByTestId('tp-report')).toContainText('2 台设备')
    await expect(page.getByTestId('tp-report-badge')).toHaveCount(0)

    // 加一个铭牌覆写 → 清空 → 文档里不该再有 twin3d
    await page.getByTestId('tp-tab-preview').click() // 回到预览再点画布（并排下画布不被盖住）
    await page.locator('#dev_em1').click({ force: true })
    await page.waitForTimeout(400)
    await page.getByTestId('tp-tab-props').click()
    const input = page.getByTestId('tp-label')
    await input.fill('临时铭牌')
    await input.press('Enter')
    await page.waitForTimeout(500)
    await page.getByTestId('tp-reset').click()
    await page.waitForTimeout(600)
    const saved = await saveAndGet(page)
    expect('twin3d' in itemOf(saved, 'dev_em1')).toBe(false)
  })

  /**
   * R57：3D 摆位（内核 CHANGES R57）。这一段只能靠真浏览器验——jsdom 里 WebGL 起不来，
   * 「pointerdown 走 capture 才能赶在 OrbitControls 之前接管手势」「按住设备拖拽时相机不许转」
   * 这两条都是 DOM 事件时序，替身舞台测不到。
   *
   * 判据一律走**库里的文档真相**（saveAndGet），不看画面像素：拖拽的产物是 `twin3d.offset`，
   * 写回通路就是 K1 三件套（patchItem + commitHistory），与 3D 属性页共用一条。
   */
  test('3D 摆位：按住设备拖地面 → twin3d.offset 落档并持久；关掉后同样拖拽不改文档', async ({ page }) => {
    await loginSim(page)
    await seed(page)
    await openEditor(page)
    await page.getByTestId('edit-mode-both').click()
    const view = page.getByTestId('twin-pane-host').getByTestId('twin-view')
    await expect(view).toBeVisible({ timeout: 40_000 })

    // 开关默认关：只读预览不该多一行手势说明（内核 R57 的提示挂在标题卡里）
    await expect(view.getByTestId('twin-drag-hint')).toHaveCount(0)
    await page.getByTestId('tp-placing').check()
    await expect(view.getByTestId('twin-drag-hint')).toContainText('Shift')

    // 罐子最高，铭牌下方一点必然命中模型本体（铭牌是 DOM 叠层，点它会走选中而不是拖拽）
    const plate = view.locator('[data-testid="twin-plate"]', { hasText: 'ah-tank' }).first()
    const box = await plate.boundingBox()
    if (!box) throw new Error('3D 里找不到罐子的铭牌')
    const grab = { x: box.x + box.width / 2, y: box.y + box.height + 12 }

    await page.mouse.move(grab.x, grab.y)
    await page.mouse.down()
    await page.mouse.move(grab.x + 150, grab.y, { steps: 10 }) // 远超 ±1 m 量程，必然撞限幅
    await page.mouse.up()
    await page.waitForTimeout(800) // 去抖推文档 + 一次投影

    const dragged = await saveAndGet(page)
    const offset = (itemOf(dragged, 'dev_pt1').twin3d ?? {}).offset as { x?: number; z?: number }
    expect(offset, '拖拽没写出 offset：手势没被摆位接管（capture 时序或拾取失效）').toBeTruthy()
    // 屏幕上的水平拖拽投到地面后落在 x 还是 z，取决于相机方位角（用户可转）——不断言方向，
    // 只断言「真的挪了」且「没越过宿主量程 ±1 m」（越界会被截断到边界，这里 60px 的拖距本该超界）
    const moved = Math.hypot(offset.x ?? 0, offset.z ?? 0)
    expect(moved).toBeGreaterThan(0.01)
    expect(Math.abs(offset.x ?? 0)).toBeLessThanOrEqual(1)
    expect(Math.abs(offset.z ?? 0)).toBeLessThanOrEqual(1)
    expect([Math.abs(offset.x ?? 0), Math.abs(offset.z ?? 0)].some((v) => v === 1),
      '150px 的拖距应当撞上限幅（否则量程这条没被检验到）').toBe(true)

    // 刷新后仍在（覆写进了文档，不是运行时旁路表）
    await page.reload()
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    await page.getByTestId('edit-mode-both').click()
    await page.getByTestId('tp-placing').check()
    const plate2 = page.getByTestId('twin-pane-host').getByTestId('twin-view')
      .locator('[data-testid="twin-plate"]', { hasText: 'ah-tank' }).first()
    await expect(plate2).toBeVisible({ timeout: 40_000 })
    // 关掉摆位：同样的拖拽应当归轨道相机（转视角），文档一个字都不许多
    await page.getByTestId('tp-placing').uncheck()
    const b2 = await plate2.boundingBox()
    await page.mouse.move(b2!.x + b2!.width / 2, b2!.y + b2!.height + 12)
    await page.mouse.down()
    await page.mouse.move(b2!.x + b2!.width / 2 + 60, b2!.y + b2!.height + 12, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(800)
    const after = await saveAndGet(page)
    expect(itemOf(after, 'dev_pt1').twin3d).toEqual(itemOf(dragged, 'dev_pt1').twin3d)
  })

  test('3D 摆位：Shift + 拖拽按 15° 改朝向；原地按下再松手仍算选中', async ({ page }) => {
    await loginSim(page)
    await seed(page)
    await openEditor(page)
    await page.getByTestId('edit-mode-both').click()
    const view = page.getByTestId('twin-pane-host').getByTestId('twin-view')
    await expect(view).toBeVisible({ timeout: 40_000 })
    await page.getByTestId('tp-placing').check()

    const plate = view.locator('[data-testid="twin-plate"]', { hasText: 'ah-tank' }).first()
    const box = await plate.boundingBox()
    if (!box) throw new Error('3D 里找不到罐子的铭牌')
    const grab = { x: box.x + box.width / 2, y: box.y + box.height + 12 }

    // Shift + 水平拖：只转朝向，不挪位置
    await page.keyboard.down('Shift')
    await page.mouse.move(grab.x, grab.y)
    await page.mouse.down()
    await page.mouse.move(grab.x + 60, grab.y, { steps: 8 })
    await page.mouse.up()
    await page.keyboard.up('Shift')
    await page.waitForTimeout(800)
    const saved = await saveAndGet(page)
    const ov = itemOf(saved, 'dev_pt1').twin3d ?? {}
    const yaw = Number(ov.yawDeg)
    expect(yaw, 'Shift 拖拽没写出 yawDeg：旋转分支没接上').not.toBe(0)
    expect(yaw % 15).toBe(0) // 步进吸附（内核 TWIN_ROTATE_STEP_DEG）
    expect(ov.offset).toBeUndefined()

    // 原地按下 + 松手（没有移动）= 一次点击：仍然选中该图元并切到 3D 属性页
    await page.getByTestId('tp-tab-preview').click()
    const plate2 = page.getByTestId('twin-pane-host').getByTestId('twin-view')
      .locator('[data-testid="twin-plate"]', { hasText: 'ah-tank' }).first()
    const b2 = await plate2.boundingBox()
    await page.mouse.move(b2!.x + b2!.width / 2, b2!.y + b2!.height + 12)
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForTimeout(400)
    await expect(page.getByTestId('tp-props')).toContainText('dev_pt1')
  })
})

test.describe('投影报告能指出问题（E4）', () => {
  const SLUG2 = V2_SIM_PREFIX + 'editor-report'

  test.afterAll(cleanupSim)

  test('未接设备的管线 + 未知图元 + 只画 2D 的工艺管线 → 角标计数与三条建议', async ({ page }) => {
    await loginSim(page)
    const doc = templateDoc()
    const json = doc.json as SeedItem[]
    // 一条端点没吸附的连线
    json.push({
      id: 'ln-unbound', title: 'ln-unbound', type: 'sys-line', tag: 'sys-line',
      binfo: { angle: 0, left: 500, top: 500, width: 0, height: 0 },
      common_animations: anim(), events: [], ports: [], resize: false, rotate: false, lock: false, active: false, hide: false,
      props: {
        stroke: '#8A939D', 'stroke-width': 2, 'marker-start': false, 'marker-end': true,
        point_position: [{ x: 0, y: 0 }, { x: 60, y: 0 }],
        bind_anchors: { start: null, end: null },
        ani_type: 'none', ani_color: '#0a7ae2', ani_dur: 3, ani_play: true, ani_reverse: false,
      },
    })
    // 一个没有孪生语义的图元（S5 兜底）+ 一条 ah-pipe（名字最像管线、却永不进 3D）
    json.push(svgItem('mystery', 'third-party-widget', 40, 40, { text: '?' }))
    json.push(svgItem('pipe-2d', 'ah-pipe', 640, 60, { fill: '#5b6570' }))
    await seed(page, SLUG2, doc)

    await openEditor(page, SLUG2)
    await page.getByTestId('edit-mode-both').click()
    await page.getByTestId('tp-tab-report').click()
    const rep = page.getByTestId('tp-report')
    await expect(page.getByTestId('tp-report-badge')).toHaveText('3')
    await expect(rep).toContainText('端点小圆点')
    await expect(rep).toContainText('兜底灰盒')
    // 生产 classify 下 ah-pipe 是显式 skip（不进 skipped / notes）——编辑器报告要专门把它列出来
    await expect(rep).toContainText('改用系统组件里的「管线（进 3D）」')
  })
})

/**
 * P1 布局（2026-12-08 方案 §3）：顶部三态分段导航 + 常挂载窗格 + 可拖分栏。
 * 锁的是**用户能看见的布局契约**，不是实现：三态各自的尺寸、同一个 canvas 节点、
 * 单选落点、分栏记忆、窄屏降级。
 */
test.describe('编辑器三态布局（P1）', () => {
  const SLUG3 = V2_SIM_PREFIX + 'editor-layout'

  test.afterAll(async () => {
    const ctx = await request.newContext({ baseURL: 'http://127.0.0.1:5295' })
    const login = await ctx.post('/api/v1/user/login', { data: { user_id: 'admin', pass: 'admin' } })
    const token = ((await login.json()) as { token: string }).token
    await ctx.delete('/api/v1/screens/' + SLUG3, { headers: { authorization: 'Bearer ' + token } })
    await ctx.dispose()
  })

  const widthOf = async (page: import('@playwright/test').Page, sel: string): Promise<number> =>
    Math.round((await page.locator(sel).boundingBox())?.width ?? 0)

  test('三态尺寸正确、画布始终是同一个 DOM 节点；单选设备打开窗格直接落「3D 属性」', async ({ page }) => {
    await loginSim(page)
    await seed(page, SLUG3)
    await openEditor(page, SLUG3)
    await expect(page.getByTestId('edit-mode-both')).toHaveClass(/on/)

    // 记下节点身份：三次切换后必须仍是它（重建会把 canvas 换掉）
    await page.evaluate(() => {
      ;(window as unknown as { __c?: Element | null }).__c = document.querySelector('#mtCanvasArea')
    })

    // 2D 组态：编辑器占满，窗格隐藏（display:none，但仍挂载）
    await page.getByTestId('edit-mode-2d').click()
    await expect(page.getByTestId('edit-mode-2d')).toHaveClass(/on/)
    await expect(page.locator('.twin-pane')).toBeHidden()
    expect(await widthOf(page, '.edit-body')).toBeGreaterThan(1900)

    // 3D 预览：编辑器隐藏，窗格占满
    await page.getByTestId('edit-mode-3d').click()
    await expect(page.locator('.edit-body')).toBeHidden()
    await expect(page.locator('.twin-pane')).toBeVisible()
    expect(await widthOf(page, '.twin-pane')).toBeGreaterThan(1900)

    // 并排：默认 62/38（±1.5% 容忍滚动条 / 取整）
    await page.getByTestId('edit-mode-both').click()
    await expect(page.locator('.edit-body')).toBeVisible()
    const bodyW = await widthOf(page, '.edit-body')
    const paneW = await widthOf(page, '.twin-pane')
    expect(Math.abs(bodyW / (bodyW + paneW) - 0.62)).toBeLessThan(0.015)
    // 3D 侧 display:none 期间尺寸是 0，切回后 ResizeObserver 必须把画布重算到窗格宽度。
    // 用轮询而不是一次性读：RO 回调在切回后几十~几百 ms 才落地（实测 400 ms 内稳定），
    // 一次性读会读到切换中途的旧尺寸（2026-12-09 全量跑时偶发）。
    await expect.poll(
      () => page.evaluate(() => Number(document.querySelector('.twin-stage canvas')?.getAttribute('width') ?? 0)),
      { timeout: 5_000, message: '切回并排后 3D 画布应重算到窗格宽度' },
    ).toBeLessThan(1000)
    const canvasW = await page.evaluate(() => Number(document.querySelector('.twin-stage canvas')?.getAttribute('width') ?? 0))
    expect(Math.abs(canvasW - paneW)).toBeLessThan(4)

    expect(await page.evaluate(() => document.querySelector('#mtCanvasArea') === (window as unknown as { __c?: Element | null }).__c)).toBe(true)

    // 单选设备 → 窗格已开且停在预览 → 自动切属性页（点选设备的意图就是改它）
    await page.getByTestId('tp-tab-preview').click()
    await page.locator('#dev_em1').click()
    await expect(page.getByTestId('tp-tab-props')).toHaveClass(/on/)
    await expect(page.getByTestId('tp-props')).toContainText('dev_em1')

    // 「单选 + 从 2D 打开窗格」→ 直接落 3D 属性
    await page.getByTestId('edit-mode-2d').click()
    await page.locator('#dev_pt1').click()
    await page.getByTestId('edit-mode-both').click()
    await expect(page.getByTestId('tp-tab-props')).toHaveClass(/on/)
    await expect(page.getByTestId('tp-props')).toContainText('dev_pt1')
  })

  test('拖分栏改比例并记住；双击复位；<1200px 强制 2D 并给提示', async ({ page }) => {
    await loginSim(page)
    await seed(page, SLUG3)
    await openEditor(page, SLUG3)
    await page.getByTestId('edit-mode-both').click()

    // 拖到 x≈1100（2000 宽 → 55%）
    const sp = await page.getByTestId('edit-split').boundingBox()
    if (!sp) throw new Error('分隔条不存在')
    await page.mouse.move(sp.x + sp.width / 2, sp.y + 200)
    await page.mouse.down()
    await page.mouse.move(1100, sp.y + 200, { steps: 6 })
    await page.mouse.up()
    await page.waitForTimeout(300)
    expect(await widthOf(page, '.edit-body')).toBeGreaterThan(1020)
    expect(await widthOf(page, '.edit-body')).toBeLessThan(1180)
    const saved = await page.evaluate(() => localStorage.getItem('webhmi_editor_layout'))
    expect(saved).toContain('"mode":"both"')

    // 刷新 → 比例仍是拖过的（不是默认 62）
    await page.reload()
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    await page.waitForTimeout(600)
    expect(await widthOf(page, '.edit-body')).toBeLessThan(1180)

    // 双击分隔条复位 62%
    const sp2 = await page.getByTestId('edit-split').boundingBox()
    if (!sp2) throw new Error('分隔条不存在')
    await page.mouse.dblclick(sp2.x + sp2.width / 2, sp2.y + 200)
    await page.waitForTimeout(300)
    const bodyW = await widthOf(page, '.edit-body')
    const paneW = await widthOf(page, '.twin-pane')
    expect(Math.abs(bodyW / (bodyW + paneW) - 0.62)).toBeLessThan(0.02)

    // 窄屏：强制 2D，模式记忆保留（拉宽自动恢复）
    await page.setViewportSize({ width: 1100, height: 900 })
    await expect(page.getByTestId('edit-mode-2d')).toHaveClass(/on/, { timeout: 5_000 })
    await expect(page.locator('.twin-pane')).toBeHidden()
    await expect(page.getByTestId('edit-modes')).toHaveAttribute('title', /窗口太窄/)
    await page.setViewportSize({ width: 2000, height: 1135 })
    await expect(page.getByTestId('edit-mode-both')).toHaveClass(/on/, { timeout: 5_000 })
  })

  test('3D 独占下点铭牌 → 切到「3D 属性」并指向该图元', async ({ page }) => {
    await loginSim(page)
    await seed(page, SLUG3)
    await openEditor(page, SLUG3)
    await page.getByTestId('edit-mode-3d').click()
    const view = page.getByTestId('twin-pane-host').getByTestId('twin-view')
    await expect(view).toBeVisible({ timeout: 40_000 })
    await view.locator('[data-testid="twin-plate"]', { hasText: 'ah-tank' }).first().click()
    await expect(page.getByTestId('tp-tab-props')).toHaveClass(/on/)
    await expect(page.getByTestId('tp-props')).toContainText('dev_pt1')
  })
})

/**
 * P3：模型设计器（2026-12-08 方案 §4 / §8）。
 * 走用户真实路径：选中设备 → 「模型设计」页签 → 空白新建 + 加部件 → 保存（自动挂到当前图元）
 * → 存画面 → 运行页 3D 里真的长出来（质量角标不带数字 = 无 fallback / model-missing）。
 * 再改一次尺寸，锁住 modelsRev / 预览重建的行为：草图变了，预览 canvas 必须换新节点。
 */
test.describe('模型设计器（P3）', () => {
  const SLUG4 = V2_SIM_PREFIX + 'designer'

  test.afterAll(cleanupSim)

  test('造 3 件 spec → 保存自动挂到图元 → 运行页 3D 正常；再改尺寸预览重建', async ({ page }) => {
    await loginSim(page)
    await seed(page, SLUG4)
    await openEditor(page, SLUG4)
    await page.locator('#dev_em1').click()
    await page.waitForTimeout(300)
    await page.getByTestId('tp-tab-design').click()
    await expect(page.getByTestId('tmd-root')).toBeVisible()

    // 空白新建 = 默认 1 个 body；再加 2 件 → 3 件
    await page.getByTestId('tmd-new').click()
    await page.getByTestId('tmd-new-blank').click()
    await page.getByTestId('tmd-add-box').click()
    await page.getByTestId('tmd-add-cylinder').click()
    await page.getByTestId('tmd-name').fill('E2E 自建三件套')
    await expect(page.getByTestId('tmd-validation')).toContainText('校验通过')
    await expect(page.getByTestId('tmd-save')).toBeEnabled()
    await page.getByTestId('tmd-save').click()

    // 落库 + 列表出现 + 预览 canvas 挂上
    await expect(page.locator('[data-testid^="tmd-spec-"]').filter({ hasText: 'E2E 自建三件套' })).toHaveCount(1)
    const specId = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('webhmi_twin_specs') || '{}'))[0]!)
    expect(specId).toMatch(/^[a-z0-9][a-z0-9-]*$/)
    await expect(page.locator('[data-testid="tmd-preview"] canvas')).toHaveCount(1)

    // 设计器预览里不渲染内核导航条（hide-nav）；3D 预览页签的 viewer 仍有导航（不能误伤）
    await expect(page.locator('[data-testid="tmd-preview"] .twin-nav')).toHaveCount(0)
    await expect(page.locator('.tp-stage .twin-nav')).toHaveCount(1)

    // 切到「3D 属性」（页签切换，不是关抽屉）→ 回填刚挂上的键
    await page.getByTestId('tp-tab-props').click()
    await expect(page.getByTestId('tp-model-current')).toContainText(`spec:${specId}`)

    // 存画面 → 库里是"只改这一台"的覆写
    const saved = await saveAndGet(page, SLUG4)
    expect(itemOf(saved, 'dev_em1').twin3d?.model).toBe(`spec:${specId}`)

    // 运行页 3D：两台设备都在；质量角标不带数字 = 无 fallback / model-missing
    await page.goto('/view/' + SLUG4 + '?mode=3d')
    await expect(page.locator('[data-testid="twin-plate"]')).toHaveCount(2, { timeout: 40_000 })
    await expect(page.getByTestId('twin-quality').locator('.sb-badge')).toHaveCount(0)

    // 再改 spec：改 body 的 x 尺寸 → 预览 canvas 必须重建（草稿变了形状跟着变）
    await page.goto('/edit/' + SLUG4)
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    await page.getByTestId('tp-tab-design').click()
    await expect(page.getByTestId('tmd-root')).toBeVisible()
    await page.evaluate(() => {
      ;(window as unknown as { __pc?: Element | null }).__pc = document.querySelector('[data-testid="tmd-preview"] canvas')
    })
    const sizeInput = page.getByTestId('tmd-size-0').locator('input')
    await sizeInput.fill('0.5')
    await sizeInput.press('Enter')
    await expect.poll(
      () => page.evaluate(() => {
        const c = document.querySelector('[data-testid="tmd-preview"] canvas')
        return !!c && c !== (window as unknown as { __pc?: Element | null }).__pc
      }),
      { timeout: 10_000, message: '改尺寸后预览场景应重建（canvas 换新节点）' },
    ).toBe(true)
    await page.getByTestId('tmd-save').click()
    await expect(page.locator('[data-testid^="tmd-spec-"]').first()).toContainText('E2E 自建三件套')
  })

  test('模板（inline 闸阀）挂到立视泵上 → 提示朝向不一致并自动写 twin3d.orientation；复制/删除可用', async ({ page }) => {
    await loginSim(page)
    await seed(page, SLUG4)
    await openEditor(page, SLUG4)
    await page.locator('#dev_em1').click()
    await page.waitForTimeout(300)
    await page.getByTestId('tp-tab-design').click()
    await page.getByTestId('tmd-new').click()
    await page.getByTestId('tmd-new-gate-valve').click()
    await page.getByTestId('tmd-name').fill('E2E 闸阀')
    await page.getByTestId('tmd-save').click()

    // 泵是 elevation、模型按 inline 搭 → 弹朝向确认；选「改朝向」
    const box = page.locator('.el-message-box')
    await expect(box).toContainText('朝向不一致')
    await box.getByRole('button', { name: '改朝向' }).click()
    await page.waitForTimeout(800)
    const saved = await saveAndGet(page, SLUG4)
    const twin = itemOf(saved, 'dev_em1').twin3d
    expect(String(twin?.model)).toMatch(/^spec:/)
    expect(twin?.orientation).toBe('inline')

    // 复制 → 列表出现「副本」；再删除副本 → 回到 1 个
    await page.getByTestId('tp-tab-design').click()
    await expect(page.getByTestId('tmd-root')).toBeVisible()
    await page.getByTestId('tmd-copy').first().click()
    await page.waitForTimeout(600)
    await expect(page.locator('[data-testid^="tmd-spec-"]')).toHaveCount(2)
    await expect(page.locator('[data-testid^="tmd-spec-"]').first()).toContainText('副本')
    await page.getByTestId('tmd-delete').first().click()
    await page.locator('.el-message-box').getByRole('button', { name: '删除' }).click()
    await page.waitForTimeout(600)
    await expect(page.locator('[data-testid^="tmd-spec-"]')).toHaveCount(1)
  })

  test('导入 JSON：合法件入库并出现在「我的模型」，键可被 3D 属性选中', async ({ page }) => {
    await loginSim(page)
    await seed(page, SLUG4)
    await openEditor(page, SLUG4)
    await page.getByTestId('tp-tab-design').click()
    await expect(page.getByTestId('tmd-root')).toBeVisible()
    const bundle = {
      version: 1,
      specs: [{
        version: 1, id: 'imported-valve', name: '导入的阀', orientation: 'elevation',
        ref: { w: 0.5, h: 0.5, d: 0.5 },
        parts: [
          { id: 'body', shape: 'box', size: [0.4, 0.3, 0.3], pos: [0, 0.15, 0], mat: 'paint' },
          { id: 'lamp', shape: 'sphere', size: { r: 0.03 }, pos: [0.2, 0.32, 0], mat: 'steel' },
        ],
        behaviors: [{ part: 'lamp', type: 'lamp', colorOn: '#34c47a', colorOff: '#9aa3ad' }],
      }],
    }
    await page.locator('[data-testid="tmd-root"] input[type="file"]').setInputFiles({
      name: 'spec.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bundle)),
    })
    await expect(page.locator('[data-testid="tmd-spec-imported-valve"]')).toHaveCount(1)
    // 下拉里也能选到（导入即注册）
    await page.locator('#dev_em1').click()
    await page.getByTestId('tp-tab-props').click()
    await page.getByTestId('tp-model').click()
    await expect(page.locator('.el-select-dropdown__item', { hasText: '导入的阀' })).toHaveCount(1)
  })

  test('未选设备：明确提示"不会挂到任何图元"，保存只进「我的模型」，画面里不出现任何 spec: 引用', async ({ page }) => {
    await loginSim(page)
    await seed(page, SLUG4)
    await openEditor(page, SLUG4)
    // 不选任何图元（点空白处取消选中）
    await page.locator('#mtCanvasArea').click({ position: { x: 4, y: 4 } })
    await page.waitForTimeout(300)
    await page.getByTestId('tp-tab-design').click()
    await expect(page.getByTestId('tmd-root')).toBeVisible()
    // 明确提示 + 按钮文案变化
    await expect(page.getByTestId('tmd-target')).toContainText('不会挂到任何图元')
    await expect(page.getByTestId('tmd-save')).toContainText('未选设备，只存模型')

    await page.getByTestId('tmd-new').click()
    await page.getByTestId('tmd-new-vessel').click()
    await page.getByTestId('tmd-name').fill('E2E 无关联件')
    await page.getByTestId('tmd-save').click()
    await expect(page.locator('[data-testid^="tmd-spec-"]').filter({ hasText: 'E2E 无关联件' })).toHaveCount(1)

    // 画面文档里没有任何图元挂上 spec: 键
    const saved = await saveAndGet(page, SLUG4)
    const models = saved.doc.json.map((it) => it.twin3d?.model).filter(Boolean)
    expect(models.filter((m) => String(m).startsWith('spec:'))).toHaveLength(0)
  })
})

test.describe('K2：画线模式的产物标题跟随左面板显示名', () => {
  const SLUG3 = V2_SIM_PREFIX + 'editor-drawline'

  test.afterAll(cleanupSim)

  test('「连线编辑模式」画出的管线，2D 标题是「管线（进 3D）」而不是内核旧名「自由连线」', async ({ page }) => {
    await loginSim(page)
    await seed(page, SLUG3)
    await openEditor(page, SLUG3)
    await page.locator('[title="连线编辑模式"]').click()
    await page.waitForTimeout(300)

    // 在空白处按下 → 拖出一条线 → 松开
    const canvas = page.locator('#mtCanvasArea')
    const box = await canvas.boundingBox()
    if (!box) throw new Error('画布不可见')
    await page.mouse.move(box.x + 560, box.y + 470)
    await page.mouse.down()
    await page.mouse.move(box.x + 690, box.y + 470, { steps: 6 })
    await page.mouse.up()
    await page.waitForTimeout(800)

    const saved = await saveAndGet(page, SLUG3)
    const lines = saved.doc.json.filter((it) => it.type === 'sys-line')
    expect(lines.length, '应新增一条连线').toBe(2)
    expect(lines.find((it) => it.id !== 'ln-1')!.title).toBe('管线（进 3D）')
  })
})

test.describe('阶段 3：行业包语义与兜底（S3/S5/K4/E6）', () => {
  const SLUG4 = V2_SIM_PREFIX + 'stage3'

  test.afterAll(cleanupSim)

  test('行业包：pi-* 有专属语义、hp-* 落兜底灰盒；运行页质量角标显示 1', async ({ page }) => {
    await loginSim(page)
    const custom = (id: string, tag: string, left: number): Record<string, unknown> => ({
      id, title: id, type: 'svg', tag,
      binfo: { angle: 0, left, top: 240, width: 90, height: 90 },
      common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
      events: [], ports: [], resize: true, rotate: true, lock: false, active: false, hide: false,
      props: {}, binds: [],
    })
    const doc = templateDoc()
    const json = doc.json as Array<Record<string, unknown>>
    json.length = 0 // 只要这三台：行业包泵（S3 语义）+ 压缩机（K4 宿主形状）+ FUXA 图元（S5 兜底）
    json.push(custom('pi-pump', 'pi-pump-centrifugal', 120))
    json.push(custom('pi-compressor', 'pi-compressor', 320))
    json.push(custom('hp-thing', 'hp-boiler-shell', 520))
    await seed(page, SLUG4, doc)

    await page.goto('/view/' + SLUG4 + '?mode=3d')
    const host = page.getByTestId('twin-view')
    await expect(host).toBeVisible({ timeout: 40_000 })
    await expect(host.locator('.twin-title-sub')).toContainText('3 台设备', { timeout: 20_000 })
    // 运行页质量角标（E6）：兜底 1 项 → 角标数字 1
    const chip = page.getByTestId('twin-quality')
    await expect(chip).toBeVisible()
    await expect(chip.locator('.sb-badge')).toHaveText('1')
    await chip.click()
    await expect(page.locator('.twin-quality-popper')).toContainText('兜底灰盒')
  })

  test('报告零缺漏的画面：质量角标不带数字（不着色）', async ({ page }) => {
    await loginSim(page)
    await page.goto('/view/twin-template?mode=3d')
    await expect(page.getByTestId('twin-view')).toBeVisible({ timeout: 40_000 })
    const chip = page.getByTestId('twin-quality')
    await expect(chip).toBeVisible()
    await expect(chip.locator('.sb-badge')).toHaveCount(0)
    await expect(chip).not.toHaveClass(/sb-degraded/)
  })
})
