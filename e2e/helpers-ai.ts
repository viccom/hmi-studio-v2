import type { Page } from '@playwright/test'

/** AI 面板 e2e 共用：全量 mock /api/agent/*（不打真实 reasonix）。 */

type Frame = Record<string, unknown>

interface AgentMocks {
  /** status 探测返回码（503 = 入口隐藏）；缺省 200。 */
  statusStatus?: number
  /** events 首连发送的帧（submit 后手动放行）。 */
  frames?: Frame[]
}

export async function mockAgent(page: Page, opts: AgentMocks = {}): Promise<{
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

export const drawerOf = (page: Page) => page.locator('.el-drawer.agent-drawer')
export const entryOf = (page: Page) => page.getByRole('button', { name: '打开 AI 助手' })
