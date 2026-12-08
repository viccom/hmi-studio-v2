import { test, expect, request, type Locator, type Page } from '@playwright/test'
import { loginSim, simApi, V2_SIM_PREFIX } from './helpers'

/**
 * 阶段 1 的核心承诺，按《孪生画面组态指引》（docs/twin-authoring-guide.md）**逐步照做**：
 *
 *   1. 画面列表 → 新建画面 → 孪生模板 → 创建 → 点卡片进编辑器
 *   2. 左侧「阀门管件」→ 把球阀拖进画布
 *   3. 左侧「系统组件」→ 拖「管线（进 3D）」→ 拖两端点吸附到设备边中点
 *   4. 选中设备 → 绑定页 → 选点位 → 添加绑定（默认就是 3D 运行位）
 *   5. 打开 3D 预览窗格 → 投影报告零缺漏
 *   6. 保存 → 运行页并排：5 台设备 / 4 条管线、有实时状态
 *
 * 这条用例存在的意义：别的 e2e 都是"种子文档直接给好连线"，只有这里**真的从左面板拖设备、
 * 真的拖端点吸附**——"不写代码也能做出来"靠的是这两条内核既有能力。
 * 它同时是指引的可执行性检验：用例里每一步都对应指引的一句话，哪一步做不下去，要么是产品缺了入口，
 * 要么是指引没写清楚——两者都要改。
 */

// 用户的实际窗口约 2000×1135；默认 1280 宽下内核左右侧栏会把画布主区压得很窄
test.use({ viewport: { width: 2000, height: 1135 } })

const SLUG = V2_SIM_PREFIX + 'journey-01'
const SCREEN_NAME = 'E2E 零代码旅程'

test.describe('零代码闭环：只按指引从孪生模板做出 5 设备 / 4 管线', () => {
  test.afterAll(async () => {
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
  })

  /**
   * 让连线处于选中态（端点手柄才会出现）。拖进画布的连线不会自动选中；2px 的描边也不好点——
   * 指引给的可靠办法：工具栏「组件树」→ 在树里点这根线的名字（节点文字 = 图元标题）。
   */
  async function ensureLineSelected(page: Page, canvas: Locator, lineId: string, title: string): Promise<void> {
    if (await canvas.locator(`circle[id="point-${lineId}-0"]`).count()) return
    await page.locator('[title="组件树"]').click()
    const drawer = page.getByRole('dialog', { name: '图形结构树' }) // 页面上还有动画 / 版本等抽屉，按标题限定
    await expect(drawer).toBeVisible()
    await drawer.getByText(title, { exact: true }).last().click()
    await page.keyboard.press('Escape') // 收起抽屉，别挡住画布
    await expect(drawer).toBeHidden()
    await expect(canvas.locator(`circle[id="point-${lineId}-0"]`)).toHaveCount(1)
  }

  /**
   * 把连线的某个端点拖到目标设备某条边的中点上。
   *
   * 手势（内核 main-panel `onItemMouseEnter`）：吸附点不是"靠近就出现"——拖着端点时鼠标**进入某台设备的图元**，
   * 内核才缓存并浮出**这一台**设备四个边的中点。所以要先拖到设备上方，再把端点放到浮出的那个点上松手。
   *
   * @param target 想吸的那条边的中点（屏幕坐标）
   * @param hover  目标设备的中心（屏幕坐标）——先移到这里触发它的吸附点
   */
  async function dragEndpointTo(
    page: Page, canvas: Locator, lineId: string, index: 0 | 1,
    target: { x: number; y: number }, hover: { x: number; y: number },
  ): Promise<void> {
    const handle = canvas.locator(`circle[id="point-${lineId}-${index}"]`)
    await expect(handle).toHaveCount(1)
    const hb = await handle.boundingBox()
    if (!hb) throw new Error(`连线 ${lineId} 的端点 ${index} 不可见（连线没被选中？）`)
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2)
    await page.mouse.down()
    await page.mouse.move(hover.x, hover.y, { steps: 10 })
    const dots = page.locator('.adsorb-point')
    await expect(dots).toHaveCount(4, { timeout: 5000 }) // 这一台设备的四条边
    const n = await dots.count()
    let best = { x: 0, y: 0, d: Number.POSITIVE_INFINITY }
    for (let i = 0; i < n; i++) {
      const bb = await dots.nth(i).boundingBox()
      if (!bb) continue
      const cx = bb.x + bb.width / 2
      const cy = bb.y + bb.height / 2
      const d = Math.hypot(cx - target.x, cy - target.y)
      if (d < best.d) best = { x: cx, y: cy, d }
    }
    expect(best.d, `目标 (${target.x}, ${target.y}) 附近应有吸附点`).toBeLessThan(12)
    await page.mouse.move(best.x, best.y, { steps: 4 })
    await page.waitForTimeout(350)
    await page.mouse.up()
    await page.waitForTimeout(450)
  }

  test('模板 → 拖设备 → 拖管线并吸附 → 绑运行位 → 报告零缺漏 → 保存 → 运行页并排', async ({ page }) => {
    await loginSim(page)

    // ── 1. 从「孪生模板」开始：画面列表 → 新建画面 → 内容选孪生模板 ──
    await page.goto('/')
    await page.locator('.new-btn').click()
    const dlg = page.locator('.el-dialog')
    await expect(dlg).toBeVisible()
    await dlg.getByText('孪生模板（4 设备 / 3 管线 / 1 区域，已绑演示点位）').click()
    await dlg.getByPlaceholder('screen-id').fill(SLUG)
    await dlg.getByPlaceholder('画面名称').fill(SCREEN_NAME)
    await dlg.getByRole('button', { name: '创建' }).click()
    // 创建后回到列表：点一下这张画面的卡片进入编辑器
    const card = page.locator(`[data-screen-id="${SLUG}"]`)
    await expect(card).toBeVisible({ timeout: 20_000 })
    await card.click()
    await expect(page).toHaveURL(new RegExp(`/edit/${SLUG}$`), { timeout: 20_000 })
    const canvas = page.locator('#mtCanvasArea')
    await expect(canvas).toBeVisible({ timeout: 40_000 })
    await expect(page.locator('#dev_pt1')).toHaveCount(1)

    // ── 2. 拖设备：左侧「阀门管件」→ 球阀 ──
    const valveGroup = page.locator('.el-collapse-item', { hasText: '阀门管件' }).first()
    await valveGroup.locator('.el-collapse-item__header').click()
    const valveDrag = valveGroup.locator('div[draggable="true"]:has(img[src*="ah-ball-valve"])')
    await expect(valveDrag).toHaveCount(1)
    await valveDrag.dragTo(canvas, { targetPosition: { x: 980, y: 320 } })
    const newNode = canvas.locator('[id^="ah-ball-valve-"]').first()
    await expect(newNode).toHaveCount(1)
    const newId = await newNode.getAttribute('id')
    if (!newId) throw new Error('新拖入的球阀没有 id')

    // ── 3. 连管线：左侧「系统组件」→ 管线（进 3D）→ 两端拖到设备边中点吸附 ──
    const sysGroup = page.locator('.el-collapse-item', { hasText: '系统组件' }).first()
    await sysGroup.locator('.el-collapse-item__header').click()
    await sysGroup.locator('[data-item-id="sys-line"]').dragTo(canvas, { targetPosition: { x: 900, y: 430 } })
    const lineWrap = canvas.locator('[data-mt-item][id^="sys-line-"]').first()
    await expect(lineWrap).toHaveCount(1)
    const lineId = await lineWrap.getAttribute('id')
    if (!lineId) throw new Error('新拖入的管线没有 id')

    const flowBox = await page.locator('#flow-101').boundingBox()
    const newBox = await newNode.boundingBox()
    if (!flowBox || !newBox) throw new Error('设备不可见')
    // 拖出来的线不会自动选中：按指引在「组件树」里点它（新线排在文档最后）
    const LINE_TITLE = '管线（进 3D）'
    await ensureLineSelected(page, canvas, lineId, LINE_TITLE)
    const center = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
    // 起点 → 模板里那台流量计的右边中点；终点 → 新球阀的左边中点
    await dragEndpointTo(
      page, canvas, lineId, 0,
      { x: flowBox.x + flowBox.width, y: flowBox.y + flowBox.height / 2 },
      center(flowBox),
    )
    await ensureLineSelected(page, canvas, lineId, LINE_TITLE)
    await dragEndpointTo(
      page, canvas, lineId, 1,
      { x: newBox.x, y: newBox.y + newBox.height / 2 },
      center(newBox),
    )

    // ── 4. 绑点位：选中新设备 → 绑定页 → 选点位 → 添加绑定 ──
    await newNode.click()
    await page.waitForTimeout(400)
    await page.locator('#mt-right-aside .el-tabs__item', { hasText: '绑定' }).click()
    const panel = page.locator('.bind-panel')
    await expect(panel).toBeVisible({ timeout: 10_000 })
    // 属性下拉默认就是 3D 运行位（带"仅 3D"说明）——指引：不用手改
    await expect(panel.getByTestId('bp-role-hint')).toContainText('3D 运行位')
    await panel.locator('.bp-node.is-leaf').first().click()
    await panel.getByRole('button', { name: '添加绑定' }).click()
    await expect(page.locator(`#${newId} [data-testid="bind-badge"]`)).toHaveText('点位 1', { timeout: 10_000 })

    // ── 5. 边做边看：切「并排」打开孪生窗格 → 投影报告零缺漏 ──
    await page.getByTestId('edit-mode-both').click()
    await page.getByTestId('tp-tab-report').click()
    await expect(page.getByTestId('tp-report')).toContainText('报告零缺漏', { timeout: 15_000 })
    await expect(page.getByTestId('tp-report')).toContainText('5 台设备')
    await expect(page.getByTestId('tp-report')).toContainText('4 条管线')
    await expect(page.getByTestId('tp-report-badge')).toHaveCount(0)
    await page.getByTestId('tp-tab-preview').click()
    const preview = page.getByTestId('twin-pane-host').getByTestId('twin-view')
    await expect(preview.locator('.twin-title-sub')).toContainText('5 台设备')
    await expect(preview.locator('.twin-title-sub')).toContainText('4 条管线')

    // ── 6. 保存 → 运行页并排 ──
    const putReq = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().includes('/screens/' + SLUG),
      { timeout: 20_000 },
    )
    await page.locator('button .el-icon[title="保存"]').click()
    expect((await putReq).status()).toBe(200)
    await page.waitForTimeout(500)

    // 库里真相：新管线的两端确实锚在这两台设备上
    const api = await simApi(page)
    const got = await api.get('/api/v1/screens/' + SLUG)
    const saved = (await got.json()) as {
      doc: { json: Array<{ id: string; type: string; props?: Record<string, unknown>; binds?: unknown[] }> }
    }
    const line = saved.doc.json.find((it) => it.id === lineId)!
    const anchors = (line.props?.bind_anchors as { val?: unknown })?.val ?? line.props?.bind_anchors
    expect(anchors).toMatchObject({ start: { id: 'flow-101' }, end: { id: newId } })
    expect(saved.doc.json.find((it) => it.id === newId)!.binds).toHaveLength(1)

    await page.goto('/view/' + SLUG + '?mode=both')
    const runTwin = page.getByTestId('twin-view')
    await expect(runTwin).toBeVisible({ timeout: 40_000 })
    await expect(runTwin.locator('.twin-title-sub')).toContainText('5 台设备', { timeout: 20_000 })
    await expect(runTwin.locator('.twin-title-sub')).toContainText('4 条管线')
    await expect(runTwin.locator('[data-testid="twin-plate"]')).toHaveCount(5)
    await runTwin.getByTestId('twin-report').click()
    await expect(runTwin.getByTestId('twin-report-panel')).toContainText('没有未投影的图元')
    // 并排：2D 侧同时在场，且有实时状态（泵的运行位来自仿真数据）
    await expect(page.getByTestId('twin-pane')).toBeVisible()
    await expect(runTwin.locator('.twin-plate-state').filter({ hasText: /运行|停止/ }).first()).toBeVisible({ timeout: 30_000 })
  })
})
