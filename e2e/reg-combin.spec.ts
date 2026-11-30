import { test, expect } from '@playwright/test'
import { loginAsAdmin, RSIOT, rsiotLogin, putScreen, sweepV2Screens, blankScreen } from './helpers'

// reg-combin「我的符号」：符号落库 → 编辑器出现「我的符号」组 → 拖入画布展开为 group+children
// 验证 hmi-core 的 reg-combin 拖入展开补丁（commit a832553）
const SLUG = 'e2e-v2-combin'
const SYM_ID = 'e2e-v2-sym-pump'

/** 一个最小组合模板：group + 1 个 svg 子图元（画布内存形态，children 自带 symbol） */
function combinDoc(): Record<string, unknown> {
  const svg = '<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg"><rect width="64" height="64" fill="#409eff"/></svg>'
  return {
    name: 'E2E-V2 组合符号',
    combin_json: {
      id: 'e2e-v2-sym-group',
      title: '组合',
      type: 'group',
      tag: 'group',
      binfo: { left: 0, top: 0, width: 120, height: 120, angle: 0 },
      props: {},
      resize: true, rotate: true, lock: false, active: false, hide: false,
      common_animations: { val: '', delay: '', speed: '', repeat: '' },
      events: [], ports: [], binds: [],
      children: [
        {
          id: 'e2e-v2-sym-child',
          title: '子件',
          type: 'svg',
          tag: 'ah-pump',
          symbol: { symbol_id: 'e2e-v2-sym-child', symbol_str: svg, width: '64', height: '64' },
          binfo: { left: 0, top: 0, width: 64, height: 64, angle: 0 },
          props: {},
          resize: true, rotate: true, lock: false, active: false, hide: false,
          common_animations: { val: '', delay: '', speed: '', repeat: '' },
          events: [], ports: [], binds: [],
        },
      ],
    },
    width: 120,
    height: 120,
  }
}

async function putSymbol(id: string, doc: unknown): Promise<void> {
  const { token } = await rsiotLogin()
  const res = await fetch(`${RSIOT}/api/v1/symbols/${id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(doc),
  })
  if (!res.ok) throw new Error(`putSymbol(${id}): ${res.status}`)
}

async function deleteSymbol(id: string): Promise<void> {
  const { token } = await rsiotLogin()
  await fetch(`${RSIOT}/api/v1/symbols/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  })
}

test.describe('reg-combin（我的符号）拖入展开', () => {
  test.beforeAll(async () => {
    await sweepV2Screens()
    await putScreen(SLUG, blankScreen('E2E-V2 组合验证'))
    await deleteSymbol(SYM_ID)
    await putSymbol(SYM_ID, combinDoc())
  })

  test.afterAll(async () => {
    await deleteSymbol(SYM_ID)
    await sweepV2Screens()
  })

  test('符号出现在「我的符号」组，拖入后展开为 group + children', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${SLUG}`)
    const canvas = page.locator('#mtCanvasArea')
    await expect(canvas).toBeVisible({ timeout: 40_000 })

    // 「我的符号」组出现（refreshMySymbols 异步注册 → 等文本）
    const aside = page.locator('.mt-edit-aside').first()
    await expect(aside).toContainText('我的符号', { timeout: 30_000 })

    // 展开该组并拖入符号
    const group = page.locator('.el-collapse-item', { hasText: '我的符号' }).first()
    await group.locator('.el-collapse-item__header').click()
    const draggable = group.locator('div[draggable="true"]').first()
    await expect(draggable).toHaveCount(1)
    await draggable.dragTo(canvas, { targetPosition: { x: 260, y: 200 } })

    // 展开为 group 项（id = 注册项 id + '-' + 随机后缀）
    const groupNode = canvas.locator('[id^="sym-e2e-v2-sym-pump-"]')
    await expect(groupNode).toHaveCount(1, { timeout: 15_000 })

    // 保存并断言 doc：group + 1 个 child，且 child id 已重编号
    const putReq = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().includes(`/screens/${SLUG}`),
    )
    await page.locator('button .el-icon[title="保存"]').click()
    expect((await putReq).status()).toBe(200)

    const { getScreen } = await import('./helpers')
    const saved = await getScreen(SLUG)
    const json = saved!.doc.json as Array<{ type: string; children?: Array<{ id: string }> }>
    expect(json).toHaveLength(1)
    expect(json[0].type).toBe('group')
    expect(json[0].children?.length).toBe(1)
    // children id 也被重编号（不是模板原 id）
    expect(json[0].children![0].id).not.toBe('e2e-v2-sym-child')
    expect(json[0].children![0].id.startsWith('e2e-v2-sym-child-')).toBe(true)
  })
})
