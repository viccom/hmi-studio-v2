import { test, expect } from '@playwright/test'
import { loginAsAdmin, putScreen, sweepV2Screens, blankScreen } from './helpers'
/**
 * 组内图元的 id 前缀（断言用）。
 *
 * 不能在 e2e 里 import hmi-core 拿分组定义：该库的 ESM 产物内联了 ace（UMD），
 * 在 Node（无 window）里 import 会抛「Cannot read properties of undefined (reading 'ace')」，
 * 直接把 spec 加载打挂。分组内容的权威断言在 vitest 侧（src/symbols/groups.test.ts，
 * jsdom 环境可正常 import）；e2e 这里只断言「面板分组齐备 + 从该组拖出的图元属于该组」。
 */
const IDS_IN_GROUP: Record<string, RegExp> = {
  泵类: /^(hp-pump|hp-centrifugal|hp-diaph)/,
  阀门: /^(hp-valve|pi-valve-)/,
  动力与辅件: /^(hp-motor|hp-misc|hp-webcam|pi-motor|pi-reducer)/,
}

// 批次 F 端到端自测：第三方图元包（hmi-core v0.5.0）
//  1. 左面板出现 10 个语义分组（批次 F5：142 个第三方图元按设备类别分 10 组）
//  2. 拖入 FUXA 图元（hp- 前缀）→ 画布渲染 → 保存 → rs-iot doc 落库保真
//  3. 从阀门组拖入 P&ID 符号（pi- 前缀）→ 渲染
//  4. 主题变量覆盖抽样：--mt-hp-line 覆盖为红 → 描边变色（A3 变量化实证闭环）

/** 左面板分组（精确标题匹配——'阀门' 与 '阀门管件' 前缀相同，模糊匹配会选错组） */
function groupByTitle(page: import('@playwright/test').Page, title: string) {
  const left = page.locator('#mt-edit .mt-edit-aside').first()
  return left.locator('.el-collapse-item').filter({ has: page.locator(`:text-is("${title}")`) })
}

const slug = 'e2e-v2-batch-f'
const recolorSlug = 'e2e-v2-batch-f-recolor'

/** 保存态 svg 图元（形状对齐 iot-screens.ts 的 item()）：props 为平面值 */
function svgItem(tag: string, id: string, props: Record<string, string>, left: number): Record<string, unknown> {
  return {
    id, title: id, type: 'svg', tag,
    binfo: { left, top: 120, width: 160, height: 160, angle: 0 },
    props: { '--mt-hp-line': '#8A939D', '--mt-hp-static': '#5B6570', ...props },
    resize: true, rotate: true, lock: false, active: false, hide: false,
    common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
    events: [], ports: [], binds: [],
  }
}

/** 改色验证画面：默认灰 / 改红 / 改绿 三个图元 */
function recolorDoc(): Record<string, unknown> {
  return {
    name: 'E2E-V2 批次F 改色',
    canvasCfg: {
      width: 800, height: 400, scale: 1, color: '#141414', img: '',
      guide: false, adsorp: false, adsorp_diff: 3,
      transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
    },
    gridCfg: { enabled: false, align: false, size: 10 },
    json: [
      svgItem('hp-motor', 'f-default', {}, 60),
      svgItem('hp-motor', 'f-red', { '--mt-hp-line': '#ff0000', '--mt-hp-static': '#ff0000' }, 300),
      svgItem('pi-valve-ball', 'f-green', { '--mt-hp-line': '#00ff00', '--mt-hp-static': '#00ff00' }, 540),
    ],
    eventList: [], eventFlow: [],
  }
}

/** 读画布上某图元 <img> 的真实像素（data URI 同源，canvas 不被污染） */
async function pixelStats(page: import('@playwright/test').Page, itemId: string) {
  return page.evaluate(async (id) => {
    const img = document.querySelector(`[id="${id}"] img`) as HTMLImageElement | null
    if (!img) return null
    await img.decode()
    const c = document.createElement('canvas'); c.width = 160; c.height = 160
    const x = c.getContext('2d')!; x.drawImage(img, 0, 0, 160, 160)
    const d = x.getImageData(0, 0, 160, 160).data
    const near = (r: number, g: number, b: number, R: number, G: number, B: number) =>
      Math.abs(r - R) < 28 && Math.abs(g - G) < 28 && Math.abs(b - B) < 28
    let grey = 0, red = 0, green = 0
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue
      const r = d[i], g = d[i + 1], b = d[i + 2]
      if (near(r, g, b, 138, 147, 157) || near(r, g, b, 91, 101, 112)) grey++
      else if (near(r, g, b, 255, 0, 0)) red++
      else if (near(r, g, b, 0, 255, 0)) green++
    }
    return { grey, red, green, src: img.src }
  }, itemId)
}

test.describe('批次 F 图元包（左面板 + 渲染 + 落库 + 可改色）', () => {
  test.beforeAll(async () => {
    await sweepV2Screens()
    await putScreen(slug, blankScreen('E2E-V2 批次F'))
    await putScreen(recolorSlug, recolorDoc())
  })

  test.afterAll(async () => {
    await sweepV2Screens()
  })

  test('左面板出现语义分组（泵类 / 阀门 等；批次 F5 起不再平铺成两组）', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    await expect(page.locator('#mtCanvasArea')).toBeVisible({ timeout: 40_000 })
    const aside = page.locator('.mt-edit-aside').first()
    // 142 个第三方图元按设备语义分 10 组（两个来源的同类设备合并到同一组）
    for (const g of ['泵类', '压缩机与风机', '阀门', '换热器', '储罐与塔器',
      '分离与干燥', '搅拌与输送', '管件与管线', '仪表与变送器', '动力与辅件']) {
      await expect(aside, `左面板缺语义分组「${g}」`).toContainText(g, { timeout: 30_000 })
    }
    // 旧的平铺组不再存在
    await expect(aside).not.toContainText('工艺设备(扩容)')
    await expect(aside).not.toContainText('P&ID 仪表')
  })

  test('泵类组展开含多个图元，拖入离心泵渲染并落库', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    const canvas = page.locator('#mtCanvasArea')
    await expect(canvas).toBeVisible({ timeout: 40_000 })

    // 展开「泵类」组，拖入离心泵（索引按分组定义算）
    const group = groupByTitle(page, '泵类')
    await group.locator('.el-collapse-item__header').click()
    const draggable = group.locator('div[draggable="true"]').first()
    await expect(draggable).toHaveCount(1)
    await draggable.dragTo(canvas, { targetPosition: { x: 200, y: 150 } })

    // 泵类组的图元落画布（id 前缀受组约束）
    const node = canvas.locator('[id^="hp-"]').first()
    await expect(node).toHaveCount(1, { timeout: 15_000 })
    const nodeId = await node.getAttribute('id')
    expect(nodeId!, `拖入的图元应属于泵类组`).toMatch(IDS_IN_GROUP['泵类'])

    // 保存 → doc 落库（symbol_str 随文档保存 = 渲染不依赖左面板注册）
    const putReq = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().includes(`/screens/${slug}`),
    )
    await page.locator('button .el-icon[title="保存"]').click()
    expect((await putReq).status()).toBe(200)

    // 刷新 → 图元仍在（落库保真）
    await page.reload()
    await expect(canvas).toBeVisible({ timeout: 40_000 })
    // 重载后必须仍是真图元（<img 渲染），不得被降级成「插件缺席」占位——
    // 占位图元保留原 id，只数 id 是假阳性（2026-11-30 实测踩到）
    await expect(canvas.locator(`[id="${nodeId}"] img`)).toHaveCount(1, { timeout: 15_000 })
    await expect(page.getByText('插件缺席')).toHaveCount(0)
  })

  test('阀门组：拖入球阀（pi-valve-ball）渲染', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    const canvas = page.locator('#mtCanvasArea')
    await expect(canvas).toBeVisible({ timeout: 40_000 })

    const group = groupByTitle(page, '阀门')
    await group.locator('.el-collapse-item__header').click()
    // 左面板项 title 在 el-tooltip（DOM 无文本）→ 按分组定义里的索引拖入，断言 pi- 前缀落画布
    const draggable = group.locator('div[draggable="true"]').last() // 组内最后一个 = P&ID 符号
    await expect(draggable).toHaveCount(1)
    await draggable.scrollIntoViewIfNeeded()
    await draggable.dragTo(canvas, { targetPosition: { x: 380, y: 160 } })
    // 阀门组的图元落画布（组内既有 hp-valve* 也有 pi-valve-*，按前缀断言）
    const landed = canvas.locator('[id^="hp-valve"], [id^="pi-valve-"]').first()
    await expect(landed).toHaveCount(1, { timeout: 15_000 })
    expect(await landed.getAttribute('id'), '拖入的图元应属于阀门组').toMatch(IDS_IN_GROUP['阀门'])
  })

  test('可改色：拖入后属性面板提供「线色 / 填充色」', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/edit/${slug}`)
    const canvas = page.locator('#mtCanvasArea')
    await expect(canvas).toBeVisible({ timeout: 40_000 })
    const group = groupByTitle(page, '动力与辅件')
    await group.locator('.el-collapse-item__header').click()
    const draggable = group.locator('div[draggable="true"]').first()
    await draggable.scrollIntoViewIfNeeded()
    await draggable.dragTo(canvas, { targetPosition: { x: 220, y: 360 } })
    await expect(canvas.locator('[id^="hp-"]').last()).toHaveCount(1, { timeout: 15_000 })
    expect(await canvas.locator('[id^="hp-"]').last().getAttribute('id'), '拖入的图元应属于动力与辅件组').toMatch(IDS_IN_GROUP['动力与辅件'])
    // 拖入后图元处于选中态 → 右面板显示属性表单
    const right = page.locator('#mt-right-aside')
    await expect(right).toContainText('线色', { timeout: 15_000 })
    await expect(right).toContainText('填充色')
  })

  test('可改色（真实渲染）：改 prop → 画布 <img> 像素真的变色', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto(`/view/${recolorSlug}`)
    await expect(page.locator('#f-red img')).toBeVisible({ timeout: 40_000 })

    const def = (await pixelStats(page, 'f-default'))!
    const red = (await pixelStats(page, 'f-red'))!
    const green = (await pixelStats(page, 'f-green'))!
    // 结构：覆盖值写进了 <img> 实际加载的 data URI（<use style>）
    expect(decodeURIComponent(red.src)).toContain('--mt-hp-line:#ff0000')
    expect(decodeURIComponent(def.src)).toContain('--mt-hp-line:#8A939D')
    // 像素：默认只有灰；改红的只有红；改绿的只有绿
    expect(def.grey).toBeGreaterThan(0); expect(def.red).toBe(0); expect(def.green).toBe(0)
    expect(red.red).toBeGreaterThan(0); expect(red.grey).toBe(0)
    expect(green.green).toBeGreaterThan(0); expect(green.grey).toBe(0); expect(green.red).toBe(0)
  })
})
