import { expect, test } from '@playwright/test'
import { loginAsAdmin } from './helpers'

/**
 * 回归（2026-12-03 用户报告）：v2 **对象形态**（`objects`）运行页画布溢出。
 *
 * 根因：vendor `LabelManager` 给宿主容器写内联 `position: relative`，顶掉了运行页
 * `.run3d-canvas { position:absolute; inset:0 }` → 容器跟着 WebGL 画布长到 ~1200px，
 * 而 stage 只有 820px：场景被裁切、比例错，页面还能滚动。v1（nodes/links）走另一条渲染
 * 路径，所以只有对象场景坏。
 *
 * 修法：与 v1 同构——宿主容器留在流内（position:relative + 100%×100%），高度由 flex 决定。
 * 本用例锁契约：画布高度 = stage 高度，且页面不超出视口（容 20px 的全局 body 边距）。
 *
 * 用真实长期资产 `iot-plant-3d`（**只读 GET**，符合数据隔离约定）。
 */

const SCENE = 'iot-plant-3d'

test.describe('3D 运行页布局契约（对象形态）', () => {
  test('画布与 stage 同高、页面不溢出（vendor 内联 position 不得破坏布局）', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/view3d/${SCENE}`)
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 60_000 })
    // 等引擎装配 + ResizeObserver 稳定
    await page.waitForTimeout(2500)

    const m = await page.evaluate(() => {
      const st = document.querySelector('.run3d-stage') as HTMLElement | null
      const host = document.querySelector('.run3d-canvas') as HTMLElement | null
      const c = document.querySelector('canvas') as HTMLCanvasElement | null
      const r = (el: HTMLElement | null) => (el ? Math.round(el.getBoundingClientRect().height) : -1)
      return {
        stage: r(st), host: r(host), canvas: r(c),
        scrollH: document.documentElement.scrollHeight,
        innerH: window.innerHeight,
        hostInlinePos: host?.getAttribute('style') ?? '',
      }
    })

    expect(m.stage, 'stage 高度应为视口减头部/底栏').toBeGreaterThan(200)
    expect(m.canvas, '画布必须等于 stage 高度（修复前 ~1200 而 stage 820）').toBeGreaterThanOrEqual(m.stage - 2)
    expect(m.canvas).toBeLessThanOrEqual(m.stage + 2)
    expect(m.host, '引擎容器与布局盒子同高').toBeGreaterThanOrEqual(m.stage - 2)
    expect(m.host).toBeLessThanOrEqual(m.stage + 2)
    expect(m.scrollH, '页面不得因画布溢出而可滚动（容 20px 全局 body 边距）').toBeLessThanOrEqual(m.innerH + 20)
    // 根因固化：vendor 会写内联 position，所以引擎容器不能兼任布局盒子
    expect(m.hostInlinePos).toContain('position')
  })
})
