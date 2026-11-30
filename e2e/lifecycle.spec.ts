import { test, expect } from '@playwright/test'
import { loginAsAdmin, putScreen, sweepV2Screens, V2_PREFIX } from './helpers'

/**
 * hmi-core v0.7.0 生命周期修复的宿主侧回归（审查 H3 / H4 / M1）。
 *
 * 这三条的共同特征：内核单测全绿、真实应用里是坏的——所以必须在真实浏览器 + 真实后端跑。
 *   H3 定时器跨画面存活：画面 A 带 timer(navigate→B)，切到 B 后 A 的定时器仍在跑，把操作员拽走
 *   H4 缩略图执行画面脚本：列表页每张卡片挂一个 MtPreview，画面里的 JS/全局句柄都跑了
 *   M1 粘贴引用悬空：粘贴出的图元绑定/事件仍指向原图元（本文件只覆盖 H3/H4，M1 有内核单测）
 */

function canvasCfg(): Record<string, unknown> {
  return {
    width: 800, height: 600, scale: 1, color: '#141414', img: '',
    guide: false, adsorp: false, adsorp_diff: 3,
    transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
  }
}

function textPel(id: string, text: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id, title: '文本', type: 'vue', tag: 'text-vue',
    binfo: { left: 60, top: 60, width: 240, height: 60, angle: 0 },
    props: { text, fill: '#52c41a' },
    resize: true, rotate: true, lock: false, active: false, hide: false,
    common_animations: { val: '', delay: '', speed: '', repeat: '' },
    events: [], ports: [], ...extra,
  }
}

const TIMER_A = `${V2_PREFIX}life-a`
const TIMER_B = `${V2_PREFIX}life-b`
const THUMB = `${V2_PREFIX}life-thumb`

test.describe('H3 定时器不跨画面存活', () => {
  test.beforeAll(async () => {
    await sweepV2Screens()
    await putScreen(TIMER_B, {
      name: 'E2E-V2 定时器终点', canvasCfg: canvasCfg(),
      gridCfg: { enabled: false, align: false, size: 10 },
      json: [textPel('b-pel', 'B 画面')], eventList: [], eventFlow: [],
    })
    // 画面 A：挂载后 300ms 起，每 400ms 发一次 navigate→B；另一个 timer 每 100ms 累加计数器
    await putScreen(TIMER_A, {
      name: 'E2E-V2 定时器源', canvasCfg: canvasCfg(),
      gridCfg: { enabled: false, align: false, size: 10 },
      json: [textPel('a-pel', 'A 画面')],
      eventList: [{
        id: 'ev-timer',
        type: 'mounted',
        action: 'customCode',
        custom_code: '',
        trigger_rule: {},
        change_attr: [],
        actions: [
          { type: 'timer', target: 'nav', payload: { interval: 400, delay: 300, actions: [{ type: 'navigate', target: TIMER_B }] } },
          { type: 'timer', target: 'tick', payload: { interval: 100, actions: [{ type: 'js', payload: { code: 'window.__lifeTicks = (window.__lifeTicks||0)+1' } }] } },
        ],
      }],
      eventFlow: [],
    })
  })

  test.afterAll(async () => {
    await sweepV2Screens()
  })

  test('切到 B 后：A 的 navigate 定时器不再把页面拽回、A 的 js 定时器不再执行', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/view/${TIMER_A}`)
    // 等 A 的定时器把页面带到 B（证明定时器确实在工作）
    await page.waitForURL(new RegExp(`/view/${TIMER_B}`), { timeout: 10_000 })
    await page.waitForTimeout(300)
    const ticksAtB = await page.evaluate(() => (window as unknown as { __lifeTicks?: number }).__lifeTicks ?? 0)
    const urlAtB = page.url()

    // 观察 2.5s：既不能被拽走，计数器也不能再涨
    await page.waitForTimeout(2500)
    expect(page.url()).toBe(urlAtB)
    const ticksLater = await page.evaluate(() => (window as unknown as { __lifeTicks?: number }).__lifeTicks ?? 0)
    expect(ticksLater).toBe(ticksAtB)
  })
})

test.describe('H4 列表页缩略图只渲染、不执行', () => {
  test.beforeAll(async () => {
    await sweepV2Screens()
    // 画面里挂载即执行 JS（缩略图模式下必须不执行）并注册全局句柄
    await putScreen(THUMB, {
      name: 'E2E-V2 缩略图探针', canvasCfg: canvasCfg(),
      gridCfg: { enabled: false, align: false, size: 10 },
      json: [textPel('t-pel', '缩略图画面')],
      eventList: [{
        id: 'ev-mounted',
        type: 'mounted',
        action: 'customCode',
        custom_code: 'window.__thumbRan = (window.__thumbRan||0)+1',
        trigger_rule: {},
        change_attr: [],
      }],
      eventFlow: [],
    })
  })

  test.afterAll(async () => {
    await sweepV2Screens()
  })

  test('列表页渲染缩略图后：画面脚本未执行、未注册全局句柄', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/')
    // 卡片墙先出现（按 slug 找到探针卡；缩略图是进视口才懒挂载）
    const card = page.locator('.card-slug', { hasText: THUMB })
    await card.waitFor({ timeout: 20_000 })
    await card.scrollIntoViewIfNeeded()
    // 懒挂载 + 渲染完成
    await page.waitForSelector('[data-testid="card-thumb"]', { timeout: 20_000 })
    await page.waitForTimeout(1500)

    const state = await page.evaluate(() => ({
      ran: (window as unknown as { __thumbRan?: number }).__thumbRan ?? 0,
      setAttr: typeof (window as unknown as { $setItemAttrByID?: unknown }).$setItemAttrByID,
      runActions: typeof (window as unknown as { $mtRunActions?: unknown }).$mtRunActions,
    }))
    expect(state.ran).toBe(0)                 // 画面脚本没跑
    expect(state.setAttr).toBe('undefined')   // 全局句柄没注册
    expect(state.runActions).toBe('undefined')
  })
})
