import { test, expect, request } from '@playwright/test'
import { loginSim, simApi, sweepSimScreens, V2_SIM_PREFIX } from './helpers'

/**
 * 阶段 2 的"所见即所得"回归（方案 E2 / E3 / E4）。
 *
 * 数据流是内核 K1 的三件套：`onDocChange`（去抖后推文档）→ 宿主投影 → MtTwinViewer；
 * 写回走 `getItem` / `patchItem` + `commitHistory`（`twin3d` 落在编辑器文档里，不是宿主旁路表）。
 * K7 保证连续推文档不重建 WebGL 场景、相机不跳。
 */

const SLUG = V2_SIM_PREFIX + 'editor-twin'

function templateDoc(): Record<string, unknown> {
  const devices = [
    {
      id: 'dev_pt1', title: 'dev_pt1', type: 'svg', tag: 'ah-tank',
      binfo: { angle: 0, left: 150, top: 300, width: 120, height: 120 },
      common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
      events: [], ports: [], resize: true, rotate: true, lock: false, active: false, hide: false,
      props: { h: 0 },
      binds: [{ id: 'b1', pel_id: 'dev_pt1', bind_id: 'dev_pt1.level', bind_name: 'level', bind_attr: 'props.h.val', bind_mapping: [], triggers: [] }],
    },
    {
      id: 'dev_em1', title: 'dev_em1', type: 'svg', tag: 'ah-pump',
      binfo: { angle: 0, left: 380, top: 300, width: 120, height: 120 },
      common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
      events: [], ports: [], resize: true, rotate: true, lock: false, active: false, hide: false,
      props: { animation: false, fill: '#8c8c8c' },
      binds: [{ id: 'b2', pel_id: 'dev_em1', bind_id: 'dev_em1.load_status', bind_name: 'load_status', bind_attr: 'props.animation.val', bind_mapping: [], triggers: [] }],
    },
  ]
  const line = {
    id: 'ln-1', title: 'ln-1', type: 'sys-line', tag: 'sys-line',
    binfo: { angle: 0, left: 270, top: 360, width: 0, height: 0 },
    common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
    events: [], ports: [], resize: false, rotate: false, lock: false, active: false, hide: false,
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
    json: [...devices, line], eventList: [], eventFlow: [],
  }
}

async function seed(page: import('@playwright/test').Page): Promise<void> {
  const api = await simApi(page)
  const res = await api.put('/api/v1/screens/' + SLUG, templateDoc())
  expect(res.status()).toBe(200)
}

test.describe('编辑器孪生窗格（E2/E3/E4）', () => {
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

  test('打开 3D 预览：投影可见、拖动图元后仍存活（不重建/不白屏）', async ({ page }) => {
    await loginSim(page)
    await seed(page)
    await page.goto('/edit/' + SLUG)
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })

    await page.getByTestId('twin-pane-btn').click()
    const pane = page.getByTestId('twin-pane-host')
    await expect(pane).toBeVisible()
    const view = pane.getByTestId('twin-view')
    await expect(view).toBeVisible({ timeout: 40_000 })
    await expect(view.locator('.twin-title-sub')).toContainText('2 台设备')
    await expect(view.locator('.twin-title-sub')).toContainText('1 条管线')
    // 演示数据默认开：铭牌出现状态词（运行/停止）
    await expect(view.locator('.twin-plate-state').first()).toContainText(/运行|停止|离线/, { timeout: 30_000 })

    // 拖动设备 → 去抖后预览更新；场景实例不重建（相机/canvas 不重置）→ 以 canvas 仍存在且标题计数不变为准
    const box = await page.locator('#dev_em1').boundingBox()
    if (!box) throw new Error('dev_em1 不可见')
    await page.mouse.move(box.x + 60, box.y + 60)
    await page.mouse.down()
    await page.mouse.move(box.x + 140, box.y + 60, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(1200)
    await expect(view).toBeVisible()
    await expect(view.locator('canvas')).toHaveCount(1)
  })

  test('3D 属性：改铭牌 → 保存 → 文档里 twin3d 持久（刷新后仍在）', async ({ page }) => {
    await loginSim(page)
    await seed(page)
    await page.goto('/edit/' + SLUG)
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    // 先选图元再开窗格：窗格占右侧 400px，开后再点画布右侧的图元会被窗格盖住
    await page.locator('#dev_em1').click()
    await page.waitForTimeout(400)
    await page.getByTestId('twin-pane-btn').click()
    await page.getByTestId('tp-tab-props').click()
    const input = page.getByTestId('tp-label')
    await expect(input).toBeVisible()
    await input.fill('P-901 测试泵')
    await input.press('Enter')
    await page.waitForTimeout(600)

    const putReq = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().includes('/screens/' + SLUG),
      { timeout: 20_000 },
    )
    await page.locator('button .el-icon[title="保存"]').click()
    expect((await putReq).status()).toBe(200)
    await page.waitForTimeout(500)

    const api = await simApi(page)
    const got = await api.get('/api/v1/screens/' + SLUG)
    const doc = (await got.json()) as { doc: { json: Array<{ id: string; twin3d?: { label?: string } }> } }
    expect(doc.doc.json.find((it) => it.id === 'dev_em1')!.twin3d).toEqual({ label: 'P-901 测试泵' })

    // 刷新 → 3D 属性页回填
    await page.reload()
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    // 先选图元再开窗格：窗格占右侧 400px，开后再点画布右侧的图元会被窗格盖住
    await page.locator('#dev_em1').click()
    await page.waitForTimeout(400)
    await page.getByTestId('twin-pane-btn').click()
    await page.getByTestId('tp-tab-props').click()
    await expect(page.getByTestId('tp-label')).toHaveValue('P-901 测试泵')
  })

  test('投影报告：零缺漏；清空 3D 覆写后 twin3d 键被删掉', async ({ page }) => {
    await loginSim(page)
    await seed(page)
    await page.goto('/edit/' + SLUG)
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    await page.getByTestId('twin-pane-btn').click()
    await page.getByTestId('tp-tab-report').click()
    await expect(page.getByTestId('tp-report')).toContainText('报告零缺漏')
    await expect(page.getByTestId('tp-report')).toContainText('2 台设备')
    await expect(page.getByTestId('tp-report-badge')).toHaveCount(0)

    // 加一个铭牌覆写 → 清空 → 文档里不该再有 twin3d
    await page.getByTestId('tp-tab-preview').click() // 回到预览，把窗格让开画布先选图元
    await page.locator('#dev_em1').click({ force: true })
    await page.waitForTimeout(400)
    await page.getByTestId('tp-tab-props').click()
    const input = page.getByTestId('tp-label')
    await input.fill('临时铭牌')
    await input.press('Enter')
    await page.waitForTimeout(500)
    await page.getByTestId('tp-reset').click()
    await page.waitForTimeout(600)
    const putReq = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().includes('/screens/' + SLUG),
      { timeout: 20_000 },
    )
    await page.locator('button .el-icon[title="保存"]').click()
    expect((await putReq).status()).toBe(200)
    const api = await simApi(page)
    const got = await api.get('/api/v1/screens/' + SLUG)
    const doc = (await got.json()) as { doc: { json: Array<{ id: string }> } }
    expect('twin3d' in doc.doc.json.find((it) => it.id === 'dev_em1')!).toBe(false)
  })
})

test.describe('投影报告能指出问题（E4）', () => {
  const SLUG2 = V2_SIM_PREFIX + 'editor-report'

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

  test('未接设备的管线 + 未知图元 → 角标计数与两条建议', async ({ page }) => {
    await loginSim(page)
    const api = await simApi(page)
    const doc = templateDoc()
    const json = doc.json as Array<Record<string, unknown>>
    // 一条端点没吸附的连线 + 一个没有孪生语义的图元
    json.push({
      id: 'ln-unbound', title: 'ln-unbound', type: 'sys-line', tag: 'sys-line',
      binfo: { angle: 0, left: 500, top: 500, width: 0, height: 0 },
      common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
      events: [], ports: [], resize: false, rotate: false, lock: false, active: false, hide: false,
      props: {
        stroke: '#8A939D', 'stroke-width': 2, 'marker-start': false, 'marker-end': true,
        point_position: [{ x: 0, y: 0 }, { x: 60, y: 0 }],
        bind_anchors: { start: null, end: null },
        ani_type: 'none', ani_color: '#0a7ae2', ani_dur: 3, ani_play: true, ani_reverse: false,
      },
    })
    json.push({
      id: 'mystery', title: 'mystery', type: 'vue', tag: 'third-party-widget',
      binfo: { angle: 0, left: 40, top: 40, width: 80, height: 40 },
      common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
      events: [], ports: [], resize: true, rotate: true, lock: false, active: false, hide: false,
      props: { text: '?' }, binds: [],
    })
    expect((await api.put('/api/v1/screens/' + SLUG2, doc)).status()).toBe(200)

    await page.goto('/edit/' + SLUG2)
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    await page.getByTestId('twin-pane-btn').click()
    await page.getByTestId('tp-tab-report').click()
    const rep = page.getByTestId('tp-report')
    await expect(page.getByTestId('tp-report-badge')).toHaveText('2')
    await expect(rep).toContainText('端点小圆点')
    await expect(rep).toContainText('没有孪生语义')
  })
})

// ── 阶段 3：结构覆盖（S3 行业包 / S5 兜底 / K4 注册表 / E6 运行页质量角标）──
test.describe('阶段 3：行业包语义与兜底（S3/S5/K4/E6）', () => {
  const SLUG3 = V2_SIM_PREFIX + 'stage3'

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

  test('行业包：pi-* 有专属语义、hp-* 落兜底灰盒；运行页质量角标显示 1', async ({ page }) => {
    await loginSim(page)
    const api = await simApi(page)
    const custom = (id: string, tag: string, left: number): Record<string, unknown> => ({
      id, title: id, type: 'svg', tag,
      binfo: { angle: 0, left, top: 240, width: 90, height: 90 },
      common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
      events: [], ports: [], resize: true, rotate: true, lock: false, active: false, hide: false,
      props: {}, binds: [],
    })
    const doc = templateDoc()
    const json = doc.json as Array<Record<string, unknown>>
    json.length = 0 // 只要这两台：一个行业包泵（S3 语义）一个 FUXA 图元（S5 兜底）
    json.push(custom('pi-pump', 'pi-pump-centrifugal', 120))
    // K4：pi-compressor 的模型键由宿主 registerTwinModel 提供（不是兜底）
    json.push(custom('pi-compressor', 'pi-compressor', 320))
    json.push(custom('hp-thing', 'hp-boiler-shell', 520))
    expect((await api.put('/api/v1/screens/' + SLUG3, doc)).status()).toBe(200)

    await page.goto('/view/' + SLUG3 + '?mode=3d')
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
