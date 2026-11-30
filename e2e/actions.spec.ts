import { test, expect } from '@playwright/test'
import { loginAsAdmin, putScreen, sweepV2Screens } from './helpers'

// hmi-core B1 动作表端到端（宿主消费侧）：
//   navigate → ViewView.onMtAction → jump（画面跳转）
//   setProps → 内核执行（渲染断言）
//   emit('nav') → ViewView 词表分发 → jump（与 $rsiot.nav 同路）
// 对应 hmi-core v0.3.0（commit 8accaa1 之前的 B1）
const SRC = 'e2e-v2-act-src'
const DST = 'e2e-v2-act-dst'

function canvasCfg(): Record<string, unknown> {
  return {
    width: 800, height: 600, scale: 1, color: '#141414', img: '',
    guide: false, adsorp: false, adsorp_diff: 3,
    transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
  }
}

function textPel(id: string, text: string, events: unknown[] = []): Record<string, unknown> {
  return {
    id, title: '文本', type: 'vue', tag: 'text-vue',
    binfo: { left: 60, top: 60, width: 240, height: 60, angle: 0 },
    props: { text, fill: '#52c41a' },
    resize: true, rotate: true, lock: false, active: false, hide: false,
    common_animations: { val: '', delay: '', speed: '', repeat: '' },
    events, ports: [],
  }
}

test.describe('B1 动作表端到端（宿主消费）', () => {
  test.beforeAll(async () => {
    await sweepV2Screens()
    // 目标画面：跳转终点
    await putScreen(DST, {
      name: 'E2E-V2 动作终点', canvasCfg: canvasCfg(),
      gridCfg: { enabled: false, align: false, size: 10 },
      json: [textPel('dst-pel', '终点画面')],
      eventList: [], eventFlow: [],
    })
    // 1) navigate：源画面 mounted 页级事件 → 动作表跳转
    await putScreen(SRC, {
      name: 'E2E-V2 动作源', canvasCfg: canvasCfg(),
      gridCfg: { enabled: false, align: false, size: 10 },
      json: [textPel('src-pel', '源画面')],
      eventList: [
        {
          id: 'pe-nav', type: 'mounted', action: 'changeAttr',
          change_attr: [], custom_code: '', trigger_rule: {},
          actions: [{ type: 'navigate', target: DST }],
        },
      ],
      eventFlow: [],
    })
    // 2) setProps：内核执行
    await putScreen('e2e-v2-act-setprops', {
      name: 'E2E-V2 setProps', canvasCfg: canvasCfg(),
      gridCfg: { enabled: false, align: false, size: 10 },
      json: [textPel('sp-pel', '初始')],
      eventList: [
        {
          id: 'pe-sp', type: 'mounted', action: 'changeAttr',
          change_attr: [], custom_code: '', trigger_rule: {},
          actions: [{ type: 'setProps', target: 'sp-pel', payload: { key: 'props.text.val', value: '已改' } }],
        },
      ],
      eventFlow: [],
    })
    // 3) emit('nav')：图元 click → 动作表 → 词表分发 → 跳转
    await putScreen('e2e-v2-act-emit', {
      name: 'E2E-V2 emit跳转', canvasCfg: canvasCfg(),
      gridCfg: { enabled: false, align: false, size: 10 },
      json: [
        textPel('em-pel', '点击跳转', [
          {
            id: 'ev-em', type: 'click', action: 'changeAttr',
            change_attr: [], custom_code: '', trigger_rule: {},
            actions: [{ type: 'emit', target: 'nav', payload: { params: DST } }],
          },
        ]),
      ],
      eventList: [], eventFlow: [],
    })
  })

  test.afterAll(async () => {
    await sweepV2Screens()
  })

  test('navigate：加载即 mounted 动作跳转到目标画面', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/view/${SRC}`)
    await page.waitForURL(`**/view/${DST}`, { timeout: 20_000 })
    await expect(page.locator('#dst-pel p.break-words').first()).toBeVisible({ timeout: 40_000 })
  })

  test('setProps：内核执行 mounted 动作改写属性', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/view/e2e-v2-act-setprops')
    const text = page.locator('#sp-pel p.break-words').first()
    await expect(text).toBeVisible({ timeout: 40_000 })
    await expect(text).toHaveText('已改', { timeout: 20_000 })
  })

  test("emit('nav')：点击图元 → 动作表 → 词表分发跳转", async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/view/e2e-v2-act-emit')
    const el = page.locator('#em-pel p.break-words').first()
    await expect(el).toBeVisible({ timeout: 40_000 })
    await el.click()
    await page.waitForURL(`**/view/${DST}`, { timeout: 20_000 })
  })
})
