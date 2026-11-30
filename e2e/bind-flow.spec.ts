import { test, expect } from '@playwright/test'
import { loginAsAdmin, putScreen, getScreen, sweepV2Screens } from './helpers'

// 绑定 + 阈值变色闭环（运行页实时数据驱动）
// 用 page.route mock SSE，避免依赖真实点位时序；doc 真实落 rs-iot。
const slug = 'e2e-v2-bind-flow'
const BIND = 'rsiot.cpu_percent'

/** 带绑定 + trigger 的文本图元 doc（props 为保存态平面值） */
function bindDoc(): Record<string, unknown> {
  return {
    name: 'E2E-V2 绑定验证',
    canvasCfg: {
      width: 800, height: 600, scale: 1, color: '#141414', img: '',
      guide: false, adsorp: false, adsorp_diff: 3,
      transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
    },
    gridCfg: { enabled: false, align: false, size: 10 },
    json: [
      {
        id: 'e2e-v2-text', title: '值', type: 'vue', tag: 'text-vue',
        binfo: { left: 100, top: 100, width: 200, height: 60, angle: 0 },
        props: { text: '--', fill: '#52c41a' },
        resize: true, rotate: true, lock: false, active: false, hide: false,
        common_animations: { val: '', delay: '', speed: '', repeat: '' },
        events: [], ports: [],
        binds: [
          {
            id: 'e2e-v2-bind', pel_id: 'e2e-v2-text', bind_id: BIND, bind_name: 'CPU',
            bind_attr: 'props.text.val', bind_mapping: [],
            triggers: [
              {
                id: 'e2e-v2-tg',
                rule: { operator: '>', value: 80 },
                action: 'changeAttr',
                change_attr: [
                  { id: 'e2e-v2-ca', target_id: 'e2e-v2-text', target_attr: 'props.fill.val', target_value: '#f5222d' },
                ],
                custom_code: '',
              },
            ],
          },
        ],
      },
    ],
    eventList: [],
    eventFlow: [],
  }
}

/** mock SSE 订阅流：points 的 key 必须是**完整 bind_id**（<dev>.<tag>），
 *  因为 ViewView 用 p.field 直调 setDevicePointByID；value 为 JSON 字符串的 cell 三元组。 */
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

test.describe('绑定 + 阈值变色（运行页）', () => {
  test.beforeAll(async () => {
    await sweepV2Screens()
    await putScreen(slug, bindDoc())
  })

  test.afterAll(async () => {
    await sweepV2Screens()
  })

  test('doc 落库：binds + trigger 三元组正确', async () => {
    const saved = await getScreen(slug)
    const json = saved!.doc.json as Array<{ binds: Array<any> }>
    expect(json).toHaveLength(1)
    const binds = json[0].binds
    expect(binds).toHaveLength(1)
    expect(binds[0].bind_id).toBe(BIND)
    expect(binds[0].bind_attr).toBe('props.text.val')
    expect(binds[0].triggers[0].rule).toEqual({ operator: '>', value: 80 })
    expect(binds[0].triggers[0].action).toBe('changeAttr')
    expect(binds[0].triggers[0].change_attr[0].target_attr).toBe('props.fill.val')
  })

  test('SSE 驱动：值低于阈值 → 直写 bind_attr，不触发变色', async ({ page }) => {
    await mockSse(page, 20)
    await loginAsAdmin(page)
    await page.goto(`/view/${slug}`)
    const pel = page.locator('#e2e-v2-text')
    await expect(pel).toBeVisible({ timeout: 40_000 })
    // 连续量直通：文本变 20
    await expect(pel).toContainText('20', { timeout: 30_000 })
  })

  test('SSE 驱动：值超阈值 → trigger 命中变红', async ({ page }) => {
    await mockSse(page, 95)
    await loginAsAdmin(page)
    await page.goto(`/view/${slug}`)
    const pel = page.locator('#e2e-v2-text')
    await expect(pel).toBeVisible({ timeout: 40_000 })
    await expect(pel).toContainText('95', { timeout: 30_000 })
    // text-vue 把 props.fill 渲染为内层 <p> 的内联 color；断言该元素而非外层容器
    const inner = pel.locator('p.break-words')
    await expect(inner).toHaveAttribute('style', /color:\s*rgb\(245,\s*34,\s*45\)/, { timeout: 15_000 })
  })
})
