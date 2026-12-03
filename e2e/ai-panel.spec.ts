import { expect, test, type Page } from '@playwright/test'
import { loginAsAdmin, putScreen, sweepV2Screens, blankScreen } from './helpers'

/**
 * AI 助手面板（v2 版）e2e：全量 mock /api/agent/*（不打真实 reasonix——测试面与 LLM 解耦）。
 *
 * 断言面：入口降级（status 失败按钮隐藏）/ 真实登录后重探测 / 抽屉开合与控件 /
 * 提交注入页面上下文（含编辑器选中图元，hmi-core v0.14.0 新出口）/ 审批往返 body 契约 /
 * 工作区下钻 + 附件 chip。
 *
 * SSE 帧形态 = serve 同款「data: 前缀 JSON、无 event: 头」（store 按 body 内 kind 分发）；
 * 首连放行帧后 close，重连挂起不再给帧（防 turn_started 重复聚合）。
 */

type Frame = Record<string, unknown>

interface AgentMocks {
  /** status 探测返回码（503 = 入口隐藏）；缺省 200。 */
  statusStatus?: number
  /** events 首连发送的帧（submit 后手动放行）。 */
  frames?: Frame[]
}

async function mockAgent(page: Page, opts: AgentMocks = {}): Promise<{
  submitBodies: Array<Record<string, unknown>>
  approveBodies: Array<Record<string, unknown>>
  workspaceCalls: string[]
  release: () => void
}> {
  const submitBodies: Array<Record<string, unknown>> = []
  const approveBodies: Array<Record<string, unknown>> = []
  const workspaceCalls: string[] = []
  let framesRequested = false
  let release: () => void = () => {}
  const gate = new Promise<void>((r) => { release = r })

  await page.route('**/api/agent/status', (route) =>
    route.fulfill({ status: opts.statusStatus ?? 200, body: JSON.stringify({ label: 'mock', running: false, plan: false, autoApproveTools: false, bypass: false, toolApprovalMode: 'ask' }) }))
  await page.route('**/api/agent/sessions', (route) => route.fulfill({ body: '[]' }))
  await page.route('**/api/agent/history', (route) => route.fulfill({ body: '[]' }))
  await page.route('**/api/agent/models', (route) => route.fulfill({
    body: JSON.stringify({ models: [{ ref: 'deepseek/ds-v4', provider: 'deepseek', model: 'ds-v4', active: true }] }),
  }))
  await page.route('**/api/agent/providers', (route) => route.fulfill({
    body: JSON.stringify({ providers: [{ name: 'deepseek', kind: 'openai', base_url: 'https://api.example.com', models: ['ds-v4'], api_key_env: 'K', has_key: true }], default_model: 'deepseek/ds-v4' }),
  }))
  await page.route(/\/api\/agent\/attachments/, (route) =>
    route.fulfill({ body: JSON.stringify({ files: [{ path: '.reasonix/attachments/upload-e2e.txt' }] }) }))
  await page.route(/\/api\/agent\/workspace/, (route) => {
    workspaceCalls.push(route.request().url())
    return route.fulfill({ body: JSON.stringify({ entries: [{ name: 'docs', is_dir: true }, { name: 'reasonix.toml', is_dir: false }] }) })
  })
  await page.route('**/api/agent/submit', async (route) => {
    submitBodies.push(route.request().postDataJSON() as Record<string, unknown>)
    await route.fulfill({ status: 204, body: '' })
  })
  await page.route('**/api/agent/approve', async (route) => {
    approveBodies.push(route.request().postDataJSON() as Record<string, unknown>)
    await route.fulfill({ body: JSON.stringify({ status: 'ok' }) })
  })
  await page.route('**/api/agent/events', async (route) => {
    if (!framesRequested) {
      framesRequested = true
      await gate
      const body = (opts.frames ?? []).map((f) => `data: ${JSON.stringify(f)}\n\n`).join('')
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body })
    } else {
      await new Promise(() => {})
    }
  })
  return { submitBodies, approveBodies, workspaceCalls, release: () => release() }
}

const viewSlug = 'e2e-v2-ai-view'
const editSlug = 'e2e-v2-ai-edit'

/** 带名称/分组的画面（上下文断言用；e2e-v2-* 隔离） */
function namedScreen(slug: string, name: string, group: string): Record<string, unknown> {
  return { ...blankScreen(slug), name, group }
}

/** 单个文本图元（选中上下文断言用） */
function oneItemScreen(slug: string): Record<string, unknown> {
  const doc = namedScreen(slug, 'E2E-V2 AI 选中测试', 'E2E')
  return {
    ...doc,
    json: [{
      id: 'ai-sel-1', title: 'AI 选中测试', type: 'vue', tag: 'text-vue',
      binfo: { left: 80, top: 80, width: 180, height: 48, angle: 0 },
      props: {
        text: { title: '文本', type: 'string', val: 'AI 选中测试' },
        fill: { title: '颜色', type: 'color', val: '#8A939D' },
      },
      resize: true, rotate: true, lock: false, active: false, hide: false,
      common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
      events: [], ports: [],
    }],
  }
}

const drawerOf = (page: Page) => page.locator('.el-drawer.agent-drawer')
const entryOf = (page: Page) => page.getByRole('button', { name: '打开 AI 助手' })

test.describe('AI 助手面板（mock /api/agent/*）', () => {
  test.beforeAll(async () => {
    await sweepV2Screens()
    await putScreen(viewSlug, namedScreen(viewSlug, 'E2E-V2 AI 运行页', 'E2E 上下文'))
    await putScreen(editSlug, oneItemScreen(editSlug))
  })
  test.afterAll(async () => {
    await sweepV2Screens()
  })

  test('status 探测失败（503）→ 入口按钮不出现（appliance 档降级）', async ({ page }) => {
    await mockAgent(page, { statusStatus: 503 })
    await loginAsAdmin(page)
    await page.goto('/')
    await expect(page.locator('#mt-edit, .screen-list, main').first()).toBeVisible({ timeout: 40_000 })
    await expect(entryOf(page)).toHaveCount(0)
  })

  test('真实登录路径：/login 登录成功 → 入口经路由重探测出现（H1 回归）', async ({ page }) => {
    await mockAgent(page)
    await page.goto('/login') // 未登录：onMounted 无 token 短路
    await page.getByPlaceholder('用户名').fill('admin')
    await page.getByPlaceholder('密码').fill('admin')
    await page.getByPlaceholder('密码').press('Enter')
    await expect(page).toHaveURL(/\/$|\/\?/)
    await expect(entryOf(page)).toBeVisible({ timeout: 5_000 })
  })

  test('入口开合：点击 → 抽屉就绪 + 控件工具栏 + ⚙（providers 可用）', async ({ page }) => {
    await mockAgent(page)
    await loginAsAdmin(page)
    await page.goto('/')
    const entry = entryOf(page)
    await expect(entry).toBeVisible()
    await entry.click()
    const drawer = drawerOf(page)
    await expect(drawer).toBeVisible()
    await expect(drawer.getByText('就绪')).toBeVisible()
    await expect(drawer.getByRole('button', { name: 'LLM 供应商管理' })).toBeVisible()
    await expect(drawer.getByRole('button', { name: '发送' })).toBeVisible()
    // 关闭 → 抽屉消失 → 入口回归
    await drawer.getByRole('button', { name: '关闭' }).click()
    await expect(drawer).toHaveCount(0)
    await expect(entryOf(page)).toBeVisible()
  })

  test('运行页：提交注入页面上下文（模式/画面/名称/分组/版本/路径）+ SSE 帧渲染消息与工具卡', async ({ page }) => {
    const mocks = await mockAgent(page, {
      frames: [
        { kind: 'turn_started' },
        { kind: 'text', text: '已读取画面并生成绑定建议。' },
        { kind: 'tool_dispatch', tool: { id: 'c1', name: 'hmi_get_screen', args: `{"id":"${viewSlug}"}` } },
        { kind: 'tool_result', tool: { id: 'c1', name: 'hmi_get_screen', output: '{"version":3}', durationMs: 21 } },
        { kind: 'turn_done' },
      ],
    })
    await loginAsAdmin(page)
    await page.goto(`/view/${viewSlug}`)
    await entryOf(page).click()
    const drawer = drawerOf(page)
    await drawer.getByRole('textbox').fill('给这个画面加运行状态色绑定')
    await drawer.getByRole('button', { name: '发送' }).click()

    await expect.poll(() => mocks.submitBodies.length).toBe(1)
    const input = (mocks.submitBodies[0] as { input: string }).input
    expect(input).toContain('给这个画面加运行状态色绑定')
    expect(input).toContain('[页面上下文]')
    expect(input).toContain('模式: view')
    expect(input).toContain(`画面: ${viewSlug}`)
    expect(input).toContain('画面名称: E2E-V2 AI 运行页')
    expect(input).toContain('分组: E2E 上下文')
    expect(input).toMatch(/版本: \d+/)
    expect(input).toContain(`页面路径: /view/${viewSlug}`)

    await expect(drawer.getByText('给这个画面加运行状态色绑定').first()).toBeVisible()
    mocks.release()
    await expect(drawer.getByText('已读取画面并生成绑定建议。')).toBeVisible()
    const toolCard = drawer.getByRole('button', { name: /hmi_get_screen/ })
    await expect(toolCard).toBeVisible()
    await expect(toolCard.getByText('完成')).toBeVisible()
  })

  test('编辑页：选中图元进入上下文（hmi-core v0.14.0 onSelectionChange）', async ({ page }) => {
    const mocks = await mockAgent(page)
    await loginAsAdmin(page)
    await page.goto(`/edit/${editSlug}`)
    const canvas = page.locator('#mtCanvasArea')
    await expect(canvas).toBeVisible({ timeout: 40_000 })
    // 选中图元 → EditView 经 onSelectionChange 写入 agent 上下文
    await canvas.locator('[id="ai-sel-1"]').click()
    await expect(page.locator('#mt-right-aside')).toContainText('边界')  // 属性面板出现 = 选中生效

    await entryOf(page).click()
    const drawer = drawerOf(page)
    await drawer.getByRole('textbox').fill('这个图元怎么改颜色')
    await drawer.getByRole('button', { name: '发送' }).click()

    await expect.poll(() => mocks.submitBodies.length).toBe(1)
    const input = (mocks.submitBodies[0] as { input: string }).input
    expect(input).toContain('模式: edit')
    expect(input).toContain(`画面: ${editSlug}`)
    expect(input).toContain('选中图元: ai-sel-1')
  })

  test('approval_request → 审批弹窗 → 批准 POST body {id, allow}', async ({ page }) => {
    const mocks = await mockAgent(page, {
      frames: [
        { kind: 'turn_started' },
        { kind: 'approval_request', approval: { id: 'a1', tool: 'hmi_put_screen', subject: editSlug, reason: '修改画面内容' } },
      ],
    })
    await loginAsAdmin(page)
    await page.goto('/')
    await entryOf(page).click()
    const drawer = drawerOf(page)
    await drawer.getByRole('textbox').fill('改画面')
    await drawer.getByRole('button', { name: '发送' }).click()
    mocks.release()

    const modal = page.getByRole('dialog', { name: '权限请求' })
    await expect(modal).toBeVisible()
    await expect(modal.getByText('hmi_put_screen')).toBeVisible()
    await modal.getByRole('button', { name: '批准' }).click()
    await expect.poll(() => mocks.approveBodies.length).toBe(1)
    expect(mocks.approveBodies[0]).toEqual({ id: 'a1', allow: true })
    await expect(modal).toHaveCount(0)
  })

  test('附件 chip + 工作区选择器（el-dialog）：下钻 path=docs → 选文件插入 @ 引用', async ({ page }) => {
    const mocks = await mockAgent(page)
    await loginAsAdmin(page)
    await page.goto('/')
    await entryOf(page).click()
    const drawer = drawerOf(page)

    // 附件：上传 → chip 出现 → 移除后无文字则发送禁用
    await drawer.locator('input[type=file]').setInputFiles({
      name: 'e2e-note.txt', mimeType: 'text/plain', buffer: Buffer.from('hello'),
    })
    await expect(drawer.locator('.attach-chip')).toHaveCount(1)
    await drawer.getByRole('button', { name: '移除附件' }).click()
    await expect(drawer.locator('.attach-chip')).toHaveCount(0)
    await expect(drawer.getByRole('button', { name: '发送' })).toBeDisabled()

    // 工作区：列目录 → 下钻 docs → 返回根 → 选文件插入 @ 引用
    await drawer.getByTitle('引用文件或文件夹：从当前工作区选择上下文').click()
    const picker = page.getByRole('dialog', { name: '引用文件或文件夹' })
    await expect(picker).toBeVisible()
    await expect(picker.getByRole('button', { name: /reasonix\.toml/ })).toBeVisible()
    expect(mocks.workspaceCalls.some((u) => u.includes('path='))).toBe(true)
    await picker.getByRole('button', { name: /docs/ }).click()
    await expect.poll(() => mocks.workspaceCalls.some((u) => u.includes('path=docs'))).toBe(true)
    await picker.getByRole('button', { name: '工作区' }).click()
    await picker.getByRole('button', { name: /reasonix\.toml/ }).click()
    await expect(picker).toHaveCount(0)
    await expect(drawer.locator('textarea')).toHaveValue(/@reasonix\.toml/)
  })
})
