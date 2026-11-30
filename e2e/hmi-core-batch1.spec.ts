import { test, expect } from '@playwright/test'
import { loginAsAdmin, putScreen, getScreen, sweepV2Screens } from './helpers'

// hmi-core 批次 1 新能力的端到端闭环（消费者侧验证）：
//   A3 bind_mapping 白名单式值域映射
//   A1 页级事件（setItemAttrByID / mounted）
// 对应 hmi-core commit be26004 / v0.2.0
const slugMap = 'e2e-v2-bind-mapping'
const slugPage = 'e2e-v2-page-event'
const BIND = 'rsiot.cpu_percent'

function canvas(): Record<string, unknown> {
  return {
    width: 800, height: 600, scale: 1, color: '#141414', img: '',
    guide: false, adsorp: false, adsorp_diff: 3,
    transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
  }
}

function gridCfg(): Record<string, unknown> {
  return { enabled: false, align: false, size: 10 }
}

/** 一个 text-vue 图元 + 绑定（bind_attr=props.text.val，触发器改 fill） */
function textPel(id: string, mapping: unknown[], triggerValue: number): Record<string, unknown> {
  return {
    id, title: '值', type: 'vue', tag: 'text-vue',
    binfo: { left: 100, top: 100, width: 220, height: 60, angle: 0 },
    props: { text: '--', fill: '#52c41a' },
    resize: true, rotate: true, lock: false, active: false, hide: false,
    common_animations: { val: '', delay: '', speed: '', repeat: '' },
    events: [], ports: [],
    binds: [
      {
        id: `${id}-bind`, pel_id: id, bind_id: BIND, bind_name: 'CPU',
        bind_attr: 'props.text.val', bind_mapping: mapping,
        triggers: [
          {
            id: `${id}-tg`,
            rule: { operator: '>', value: triggerValue },
            action: 'changeAttr',
            change_attr: [
              { id: `${id}-ca`, target_id: id, target_attr: 'props.fill.val', target_value: '#f5222d' },
            ],
            custom_code: '',
          },
        ],
      },
    ],
  }
}

/**
 * A3：映射表把 0 → '正常'；不在白名单的值 → 整条绑定跳过（属性不变）。
 * 触发器阈值 80：映射后的 '正常' 不 > 80，故不触发变色。
 */
function mappingDoc(): Record<string, unknown> {
  return {
    name: 'E2E-V2 值映射',
    canvasCfg: canvas(), gridCfg: gridCfg(),
    json: [textPel('e2e-v2-map', [
      { id: 'm1', source: { type: 'input', val: 0 }, target: '正常' },
    ], 80)],
    eventList: [], eventFlow: [],
  }
}

/**
 * A1：页级 mounted 事件把 p1 的 fill 改成红色；
 * 页级 setItemAttrByID 事件（触发规则 = p1 的 text 等于 'X'）把 p2 的 fill 改成红色。
 */
function pageEventDoc(): Record<string, unknown> {
  const p1 = {
    id: 'e2e-v2-p1', title: '源', type: 'vue', tag: 'text-vue',
    binfo: { left: 60, top: 60, width: 200, height: 50, angle: 0 },
    props: { text: '--', fill: '#52c41a' },
    resize: true, rotate: true, lock: false, active: false, hide: false,
    common_animations: { val: '', delay: '', speed: '', repeat: '' },
    events: [], ports: [],
  }
  const p2 = {
    id: 'e2e-v2-p2', title: '目标', type: 'vue', tag: 'text-vue',
    binfo: { left: 60, top: 200, width: 200, height: 50, angle: 0 },
    props: { text: '目标', fill: '#52c41a' },
    resize: true, rotate: true, lock: false, active: false, hide: false,
    common_animations: { val: '', delay: '', speed: '', repeat: '' },
    events: [], ports: [],
  }
  return {
    name: 'E2E-V2 页级事件',
    canvasCfg: canvas(), gridCfg: gridCfg(),
    json: [p1, p2],
    eventList: [
      {
        id: 'pe-mounted', type: 'mounted', action: 'changeAttr',
        change_attr: [{ id: 'ca-m', target_id: 'e2e-v2-p1', target_attr: 'props.fill.val', target_value: '#f5222d' }],
        custom_code: '', trigger_rule: {},
      },
      {
        id: 'pe-attr', type: 'setItemAttrByID', action: 'changeAttr',
        change_attr: [{ id: 'ca-a', target_id: 'e2e-v2-p2', target_attr: 'props.fill.val', target_value: '#722ed1' }],
        custom_code: '',
        trigger_rule: { trigger_id: 'e2e-v2-p1', trigger_attr: 'props.text.val', operator: '=', value: 'X' },
      },
    ],
    eventFlow: [],
  }
}

/** mock SSE：points 的 key 必须是完整 bind_id */
async function mockSse(page: import('@playwright/test').Page, value: number) {
  await page.route('**/api/v1/rtdatas/subscribe**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: `event: snapshot\ndata: ${JSON.stringify({
        dev: 'rsiot',
        points: { [BIND]: [1792980000, '2026-11-30 10:00:00', String(value)] },
      })}\n\n`,
    }),
  )
}

/** 取图元内部 p.break-words 的 style color（text-vue 的文本节点） */
async function fillOf(page: import('@playwright/test').Page, id: string): Promise<string> {
  const el = page.locator(`#${id} p.break-words`).first()
  return (await el.getAttribute('style')) ?? ''
}

test.describe('hmi-core 批次 1：值映射 + 页级事件（e2e）', () => {
  test.beforeAll(async () => {
    await sweepV2Screens()
    await putScreen(slugMap, mappingDoc())
    await putScreen(slugPage, pageEventDoc())
  })

  test.afterAll(async () => {
    await sweepV2Screens()
  })

  test('A3 映射命中：值被替换为 target 并渲染', async ({ page }) => {
    await mockSse(page, 0)
    await loginAsAdmin(page)
    await page.goto(`/view/${slugMap}`)
    const text = page.locator('#e2e-v2-map p.break-words').first()
    await expect(text).toBeVisible({ timeout: 40_000 })
    await expect(text).toHaveText('正常', { timeout: 20_000 })
  })

  test('A3 映射未命中：整条绑定被跳过（属性保持原值，不写入）', async ({ page }) => {
    await mockSse(page, 42)
    await loginAsAdmin(page)
    await page.goto(`/view/${slugMap}`)
    const text = page.locator('#e2e-v2-map p.break-words').first()
    await expect(text).toBeVisible({ timeout: 40_000 })
    // 42 不在白名单 {0→正常} → 绑定跳过 → text 保持 '--'
    await expect(text).toHaveText('--', { timeout: 20_000 })
  })

  test('A1 mounted 页级事件：预览加载后目标属性被改写', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/view/${slugPage}`)
    await expect(page.locator('#e2e-v2-p1 p.break-words').first()).toBeVisible({ timeout: 40_000 })
    // mounted 事件把 p1 的 fill 改成 #f5222d（红）
    await expect
      .poll(async () => (await fillOf(page, 'e2e-v2-p1')).replace(/\s/g, ''), { timeout: 20_000 })
      .toContain('color:rgb(245,34,45)')
  })

  test('A1 setItemAttrByID 页级事件：门控满足时改写目标属性', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/view/${slugPage}`)
    await expect(page.locator('#e2e-v2-p1 p.break-words').first()).toBeVisible({ timeout: 40_000 })
    // 在页面上下文里调用 preview 的 setItemAttrByID：p1.text 置为 'X' → 触发页级事件 → p2.fill 变紫
    await page.evaluate(() => {
      const w = window as unknown as Record<string, (id: string, key: string, val: unknown) => void>
      w.$setItemAttrByID('e2e-v2-p1', 'props.text.val', 'X')
    })
    await expect
      .poll(async () => (await fillOf(page, 'e2e-v2-p2')).replace(/\s/g, ''), { timeout: 20_000 })
      .toContain('color:rgb(114,46,209)')
  })

  test('A1 门控不满足时不改写（p1.text != X）', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/view/${slugPage}`)
    await expect(page.locator('#e2e-v2-p1 p.break-words').first()).toBeVisible({ timeout: 40_000 })
    await page.evaluate(() => {
      const w = window as unknown as Record<string, (id: string, key: string, val: unknown) => void>
      w.$setItemAttrByID('e2e-v2-p1', 'props.text.val', 'NOT_X')
    })
    await page.waitForTimeout(800)
    const style = (await fillOf(page, 'e2e-v2-p2')).replace(/\s/g, '')
    expect(style).not.toContain('color:rgb(114,46,209)')
  })

  test('doc 落库：eventList 两条事件与 bind_mapping 结构完整', async () => {
    const savedMap = await getScreen(slugMap)
    const mapJson = savedMap!.doc.json as Array<{ binds: Array<{ bind_mapping: unknown[] }> }>
    expect(mapJson[0].binds[0].bind_mapping).toHaveLength(1)

    const savedPage = await getScreen(slugPage)
    const ev = savedPage!.doc.eventList as Array<{ type: string; action: string }>
    expect(ev).toHaveLength(2)
    expect(ev.map((e) => e.type).sort()).toEqual(['mounted', 'setItemAttrByID'])
  })
})
