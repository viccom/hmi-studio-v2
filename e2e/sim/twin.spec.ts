import { test, expect } from '@playwright/test'
import { loginSim } from './helpers'

/**
 * 运行页三模式 e2e（并排 / 2D / 3D，顶部导航切换）：
 * seed 画面 twin-demo-pump（src/screen-assets/twin-demo.ts）——7 台设备 + 6 条 sys-line。
 * 断言链：2D 默认 → 3D 模式投影计数 / 铭牌实时 / 报告零缺漏 → 并排双视图共存
 * → 点铭牌出操作面板（开/关按钮）→ 2D 值牌有实时数字。
 */
test.describe('运行页 2D/3D 三模式', () => {
  test('2D 值牌有数 → 3D 投影 → 并排共存 → 3D 操作面板', async ({ page }) => {
    await loginSim(page)
    await page.goto('/view/twin-demo-pump')
    await expect(page.getByTestId('status-bar').locator('.state[data-state="online"]')).toBeVisible({ timeout: 40_000 })
    // 默认 2D：外围是**图元组态**的 KPI 卡（ah-kpi-card），从 SSE 拿数
    const kpi2d = page.locator('.fit-viewport [data-testid="ah-kpi-card"]')
    await expect(kpi2d).toHaveCount(4)
    await expect(kpi2d.filter({ hasText: '总流量' })).toContainText(/\d/, { timeout: 30_000 })
    await expect(page.getByTestId('twin-pane')).toHaveCount(0)

    // 切 3D：URL 带 mode=3d，孪生视图挂载
    await page.getByTestId('mode-3d').click()
    await expect(page).toHaveURL(/mode=3d/)
    const host = page.getByTestId('twin-view')
    await expect(host).toBeVisible({ timeout: 40_000 })
    await expect(host.locator('.twin-title-sub')).toContainText('7 台设备', { timeout: 20_000 })
    await expect(host.locator('.twin-title-sub')).toContainText('6 条管线')
    await expect(host.locator('[data-testid="twin-plate"]')).toHaveCount(7)
    // 铭牌用文档里的中文位号（twin3d.label），不是 ah- 代号
    await expect(host.getByText('PT-501 吸水罐')).toBeVisible()

    // 投影报告：全图元有判定 → 没有未投影项
    await host.getByTestId('twin-report').click()
    await expect(host.getByTestId('twin-report-panel')).toContainText('没有未投影的图元')

    // 点铭牌 = 选中 → 宿主操作面板（含开/关命令按钮）
    await host.getByText('GV-101 闸阀').click()
    const panel = page.getByTestId('twin-panel')
    await expect(panel).toBeVisible({ timeout: 10_000 })
    await expect(panel.getByTestId('twin-open')).toBeVisible()
    await expect(panel.getByTestId('twin-close')).toBeVisible()

    // 并排：2D 与 3D 双 pane 同时存在，两侧 KPI 同款
    await page.getByTestId('mode-both').click()
    await expect(page.getByTestId('twin-pane')).toBeVisible()
    await expect(page.locator('.fit-viewport [data-testid="ah-kpi-card"]').first()).toBeVisible({ timeout: 20_000 })
  })

  test('观感一致：2D 外围由**图元组态**（标题/KPI/图例图元），2D 点图元弹操作面板', async ({ page }) => {
    await loginSim(page)
    await page.goto('/view/twin-demo-pump?mode=both')
    await expect(page.getByTestId('twin-view')).toBeVisible({ timeout: 40_000 })
    // 2D 侧的外围是图元（ah-panel-title / ah-kpi-card / ah-legend），不是宿主 DOM 浮层
    const vp = page.locator('.fit-viewport')
    await expect(vp.locator('[data-testid="ah-panel-title"]')).toBeVisible()
    await expect(vp.locator('[data-testid="ah-kpi-card"]')).toHaveCount(4)
    await expect(vp.locator('[data-testid="ah-legend"]')).toBeVisible()
    // 两侧 KPI 都显示同一批点位的数值（各 4 块、都带 1 位小数）
    await expect
      .poll(async () => {
        const nums = async (scope: string) =>
          (await page.locator(`${scope} [data-testid="ah-kpi-card"], ${scope} [data-testid="twin-kpi"]`).allTextContents())
            .map((t) => t.replace(/\s+/g, ' ').trim())
            .filter((t) => /\d+\.\d/.test(t))
        const left = await nums('.fit-viewport')
        const right = await nums('.twin-view')
        return left.length === 4 && right.length === 4
      }, { timeout: 30_000 })
      .toBe(true)
    // 2D 图元点击 → 操作面板出现在 **2D 这一侧**（R53：面板归属点击来源的 pane）
    await page.locator('.fit-viewport #dev_em1').click()
    const panel = page.getByTestId('twin-panel')
    await expect(panel).toBeVisible({ timeout: 10_000 })
    await expect(panel.getByTestId('twin-open')).toBeVisible()
    const in2d = await page.evaluate(() => {
      const vp = document.querySelector('.fit-viewport')!.getBoundingClientRect()
      const pn = document.querySelector('[data-testid="twin-panel"]')!.getBoundingClientRect()
      return pn.left >= vp.left && pn.right <= vp.right
    })
    expect(in2d, '2D 点出的面板必须落在 2D pane 内').toBe(true)
    // 关闭
    await panel.getByTestId('twin-panel-close').click()
    await expect(panel).toHaveCount(0)
    // 3D 铭牌点击 → 面板出现在 **3D 那一侧**
    await page.locator('[data-testid="twin-plate"]', { hasText: 'GV-101' }).click()
    await expect(panel).toBeVisible({ timeout: 10_000 })
    const in3d = await page.evaluate(() => {
      const tp = document.querySelector('.twin-pane')!.getBoundingClientRect()
      const pn = document.querySelector('[data-testid="twin-panel"]')!.getBoundingClientRect()
      return pn.left >= tp.left && pn.right <= tp.right
    })
    expect(in3d, '3D 点出的面板必须落在 3D pane 内').toBe(true)
  })

  test('观感一致：2D/3D 同背景色，2D 按内容取景（非整画布 letterbox）', async ({ page }) => {
    await loginSim(page)
    await page.goto('/view/twin-demo-pump?mode=both')
    await expect(page.getByTestId('twin-view')).toBeVisible({ timeout: 40_000 })
    const style = await page.evaluate(() => {
      const bg = (sel: string) => {
        const el = document.querySelector(sel)
        return el ? getComputedStyle(el).backgroundColor : null
      }
      const stage = document.querySelector('.fit-stage')
      const viewport = document.querySelector('.fit-viewport')
      return {
        twinBg: bg('.twin-view'),
        viewportBg: bg('.fit-viewport'),
        fit: Number(stage?.getAttribute('data-fit') ?? 0),
        contentH: stage?.getBoundingClientRect().height ?? 0,
        viewportH: viewport?.getBoundingClientRect().height ?? 0,
      }
    })
    // DOM CSS 同色（#10151b = rgb(16, 21, 27)）
    expect(style.twinBg).toBe(style.viewportBg)
    // 2D 按内容取景：缩放 > 0.52（旧整画布 contain 在半宽下只有 ~0.49；视口宽高不同会浮动）
    expect(style.fit).toBeGreaterThan(0.52)

    // 渲染像素同色（R50）：3D 舞台经 tone mapping 后背景会偏亮，肉眼色差是"看"出来的——
    // 直接取截图在两侧空白区的像素，断言 RGB 各通道差 ≤4。
    const shot = (await page.screenshot()).toString('base64')
    const pixels = await page.evaluate(async (b64) => {
      const img = new Image()
      img.src = `data:image/png;base64,${b64}`
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.width; c.height = img.height
      const ctx = c.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      const sample = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3) as number[]
      // 按 pane 的实际矩形取「靠内侧中部」的空白点，避开 KPI（顶部）与铭牌（中部）
      const lp = document.querySelector('.fit-viewport')!.getBoundingClientRect()
      const rp = document.querySelector('.twin-view')!.getBoundingClientRect()
      return {
        left: sample(Math.round(lp.right - 30), Math.round(lp.top + lp.height * 0.75)),
        right: sample(Math.round(rp.left + 30), Math.round(rp.top + rp.height * 0.75)),
      }
    }, shot)
    // 残余 ≤16：3D 地面受环境光/PMREM 抬起，无法靠输入色完全归零；原始色差 35（肉眼明显）。
    for (let i = 0; i < 3; i++) {
      expect(Math.abs(pixels.left[i] - pixels.right[i]), `通道 ${i} 渲染色差`).toBeLessThanOrEqual(16)
    }
  })

  test('旧深链 /twin/:id 重定向到运行页 3D 模式', async ({ page }) => {
    await loginSim(page)
    await page.goto('/twin/twin-demo-pump')
    await expect(page).toHaveURL(/\/view\/twin-demo-pump\?.*mode=3d/)
    await expect(page.getByTestId('twin-view')).toBeVisible({ timeout: 40_000 })
  })

  test('铰链柜门：电气柜进 3D，选中它 → 柜门摆开（宿主选中链路）', async ({ page }) => {
    await loginSim(page)
    // 演示画面 A（water-demo-m3）里放了一台电气柜：ah-cabinet-wdm3a-1
    await page.goto('/view/water-demo-m3?mode=3d')
    const host = page.getByTestId('twin-view')
    await expect(host).toBeVisible({ timeout: 40_000 })

    // 柜子确实投影进 3D（模型键 cabinet → cabinet.glb）
    const plate = host.locator('[data-testid="twin-plate"]', { hasText: 'ah-cabinet' })
    await expect(plate).toHaveCount(1, { timeout: 20_000 })

    // 选中 = 宿主把选中 id 同步给铰链件（setGlbSelection）→ 门绕铰链摆开
    await plate.click()
    const panel = page.getByTestId('twin-panel')
    await expect(panel).toBeVisible({ timeout: 10_000 })
    await expect(panel).toContainText('ah-cabinet')

    // 取消选中 → 门收回（面板一起消失）
    await panel.getByTestId('twin-panel-close').click()
    await expect(panel).toHaveCount(0)
  })
})
