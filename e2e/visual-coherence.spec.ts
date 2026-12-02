import { expect, test } from '@playwright/test'
import { loginAsAdmin } from './helpers'

/**
 * 里程碑 C：2D/3D 视觉一致性采样断言（6 页面 × 2 主题）。
 *
 * 可测验收（方案 §0.3）：
 *  - chrome 底色来自 --hmi-*（v2 注入控制台色板）：dark 下编辑器 chrome = #0e1a2b（--el-bg-color）
 *  - 度量：3D 编辑壳与 2D 同（左 200/右 260）；运行页底部状态栏 32
 *  - 3D 视口背景由 --hmi-workspace-bg 派生（scene.background 读 CSS 变量）
 * 截图基线：docs/plans/assets/baseline-a6-*.png（A6 存档）。
 */

type Theme = 'dark' | 'light'

async function setTheme(page: import('@playwright/test').Page, theme: Theme): Promise<void> {
  await page.goto('/')
  await page.evaluate((t) => localStorage.setItem('webhmi_theme', t), theme)
}

/** 采样元素计算样式的背景色（rgb 串） */
async function bgOf(page: import('@playwright/test').Page, selector: string): Promise<string> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel)
    return el ? getComputedStyle(el).backgroundColor : 'MISSING'
  }, selector)
}

/** 像素级：rgb(14,26,43) = #0e1a2b（v2 控制台色板的 --el-bg-color dark 值） */
const DARK_BG = 'rgb(14, 26, 43)'

test.describe.configure({ mode: 'serial' })

test.describe('视觉一致性（2D/3D × 双主题）', () => {
  test('V1 深色：2D 编辑器 chrome（顶栏/左栏/右栏）= 控制台色板', async ({ page }) => {
    await loginAsAdmin(page)
    await setTheme(page, 'dark')
    await page.goto('/edit/water-demo-m3')
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 20000 })
    await page.waitForTimeout(1500)
    for (const sel of ['#mt-edit .el-header', '#mt-edit .el-aside.mt-edit-aside']) {
      const bg = await bgOf(page, sel)
      expect(bg, `${sel} 深色底`).toBe(DARK_BG)
    }
  })

  test('V2 深色：3D 编辑器壳层与 2D 同色（单一 --hmi-* 源）', async ({ page }) => {
    await loginAsAdmin(page)
    await setTheme(page, 'dark')
    await page.goto('/edit3d/iot-plant-3d')
    await expect(page.locator('.mt-scene-editor')).toBeVisible({ timeout: 20000 })
    await page.waitForTimeout(2500)
    const editorBg = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.mt-scene-editor')!).backgroundColor,
    )
    expect(editorBg).toBe(DARK_BG)
    // 壳层左右栏无独立底色（透明，由根元素透出 chrome 色）——不可能出现旧硬编码 #141414
    const leftBg = await bgOf(page, '.mt-scene-left')
    expect(['rgba(0, 0, 0, 0)', DARK_BG]).toContain(leftBg)
  })

  test('V3 度量：2D 编辑器 左200/右260；3D 编辑器同值', async ({ page }) => {
    await loginAsAdmin(page)
    await setTheme(page, 'dark')
    await page.goto('/edit/water-demo-m3')
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 20000 })
    const w2d = await page.evaluate(() => {
      const asides = [...document.querySelectorAll('#mt-edit .el-aside.mt-edit-aside')]
      return asides.map((a) => a.getBoundingClientRect().width)
    })
    expect(w2d.length).toBe(2)
    for (const w of w2d) expect([200, 201, 260, 261]).toContain(w)

    await page.goto('/edit3d/iot-plant-3d')
    await expect(page.locator('.mt-scene-editor')).toBeVisible({ timeout: 20000 })
    const w3d = await page.evaluate(() => {
      const l = document.querySelector('.mt-scene-left')
      const r = document.querySelector('.mt-scene-right')
      return [l, r].map((el) => (el ? el.getBoundingClientRect().width : -1))
    })
    expect(w3d[0]).toBeGreaterThanOrEqual(200)
    expect(w3d[0]).toBeLessThanOrEqual(201)
    expect(w3d[1]).toBeGreaterThanOrEqual(260)
    expect(w3d[1]).toBeLessThanOrEqual(261)
  })

  test('V4 度量：编辑器 header 45（2D/3D 同值）；3D 底栏 40', async ({ page }) => {
    await loginAsAdmin(page)
    await setTheme(page, 'dark')
    await page.goto('/edit/water-demo-m3')
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 20000 })
    const h2d = await page.evaluate(() => {
      const h = document.querySelector('#mt-edit .el-header')
      return h ? h.getBoundingClientRect().height : -1
    })
    expect(h2d).toBe(45)
    await page.goto('/edit3d/iot-plant-3d')
    await expect(page.locator('.mt-scene-editor')).toBeVisible({ timeout: 20000 })
    const f3d = await page.evaluate(() => {
      const f = document.querySelector('.mt-scene-footer')
      return f ? f.getBoundingClientRect().height : -1
    })
    expect(f3d).toBeGreaterThanOrEqual(39)
    expect(f3d).toBeLessThanOrEqual(41)
    // 3D 顶栏由宿主 EditHost 提供（45px）——与 2D el-header 同度量
    const h3d = await page.evaluate(() => {
      const h = document.querySelector('.edit3d-hostbar')
      return h ? h.getBoundingClientRect().height : -1
    })
    expect(h3d).toBeGreaterThanOrEqual(45)
    expect(h3d).toBeLessThanOrEqual(46)
  })

  test('V5 主题切换：3D 视口背景随 html.dark 变化（PATCH-07 setViewportTheme）', async ({ page }) => {
    await loginAsAdmin(page)
    await setTheme(page, 'dark')
    await page.goto('/view3d/iot-plant-3d')
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 20000 })
    await page.waitForTimeout(3000)
    // 切浅色（宿主主题链 html.dark 移除 → 观察器触发 setViewportTheme）
    await page.evaluate(() => {
      localStorage.setItem('webhmi_theme', 'light')
      document.documentElement.classList.remove('dark')
    })
    await page.waitForTimeout(1500)
    // 视口背景应不再是深色（--hmi-workspace-bg 浅色值）
    const isDarkBg = await page.evaluate(() => {
      const sm = (window as unknown as { __run3d?: { sm?: { scene?: { background?: { getHexString?(): string } } } } }).__run3d
      const bg = sm?.sm?.scene?.background
      const hex = bg && typeof bg === 'object' && 'getHexString' in (bg as object) ? (bg as { getHexString(): string }).getHexString() : ''
      return hex.toLowerCase() === '0e1a2b' || hex === '0e1a2b'
    })
    expect(isDarkBg, '切浅色后视口背景不应保持深色 #0e1a2b').toBe(false)
  })

  test('V6 浅色：2D/3D chrome 同为浅色（无深色残留）', async ({ page }) => {
    await loginAsAdmin(page)
    await setTheme(page, 'light')
    await page.goto('/edit/water-demo-m3')
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 20000 })
    const bg2d = await bgOf(page, '#mt-edit .el-header')
    expect(['rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)']).toContain(bg2d)
    await page.goto('/edit3d/iot-plant-3d')
    await expect(page.locator('.mt-scene-editor')).toBeVisible({ timeout: 20000 })
    const bg3d = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.mt-scene-editor')!).backgroundColor,
    )
    expect(bg3d).not.toBe(DARK_BG)
    expect(['rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)']).toContain(bg3d)
  })
})
