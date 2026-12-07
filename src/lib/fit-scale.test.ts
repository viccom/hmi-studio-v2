import { describe, expect, it } from 'vitest'
import { computeFitScale, contentBoxOf, computeContentFit } from './fit-scale'

// W10 自适应缩放：contain 数学——视口/设计分辨率取 min 比，画布完整可见（大屏 letterbox 居中）。
describe('computeFitScale', () => {
  it('视口宽高比更宽 → 受高约束', () => {
    // 1280x768 视口 vs 800x600 设计：min(1.6, 1.28) = 1.28
    expect(computeFitScale(800, 600, 1280, 768)).toBeCloseTo(1.28)
  })

  it('视口宽高比更窄 → 受宽约束', () => {
    // 640x480 视口 vs 800x600 设计：min(0.8, 0.8) = 0.8
    expect(computeFitScale(800, 600, 640, 480)).toBeCloseTo(0.8)
    // 500x768：min(0.625, 1.28) = 0.625
    expect(computeFitScale(800, 600, 500, 768)).toBeCloseTo(0.625)
  })

  it('视口大于设计 → 允许放大（大屏 4K 铺满）', () => {
    // 3840x2160 vs 1920x1080 → 2
    expect(computeFitScale(1920, 1080, 3840, 2160)).toBeCloseTo(2)
  })

  it('任意输入含 0/负数 → 回落 1（不缩放，防御 ResizeObserver 瞬时 0 尺寸）', () => {
    expect(computeFitScale(0, 600, 1280, 768)).toBe(1)
    expect(computeFitScale(800, 600, 0, 768)).toBe(1)
    expect(computeFitScale(800, -1, 1280, 768)).toBe(1)
  })
})

// R50 观感一致：2D 按内容包围盒取景（去并排模式的上下大片空白）
describe('contentBoxOf（内容包围盒）', () => {
  const item = (id: string, left: number, top: number, width: number, height: number, hide = false) =>
    ({ id, hide, binfo: { left, top, width, height } })

  it('取所有可见图元并集，忽略 hide 的图元', () => {
    const box = contentBoxOf({
      canvasCfg: { width: 1280, height: 800 },
      json: [item('a', 300, 200, 100, 50), item('b', 700, 400, 80, 60), item('hidden', 10, 10, 20, 20, true)],
    })
    expect(box).toEqual({ x: 300, y: 200, w: 480, h: 260 })
  })

  it('空画面回退整张画布', () => {
    expect(contentBoxOf({ canvasCfg: { width: 800, height: 600 }, json: [] })).toEqual({ x: 0, y: 0, w: 800, h: 600 })
  })

  it('递归 group 子图元（相对坐标也纳入并集）', () => {
    const box = contentBoxOf({
      canvasCfg: { width: 800, height: 600 },
      json: [{ id: 'g', hide: false, binfo: { left: 10, top: 10, width: 100, height: 100 }, children: [item('c', 50, 50, 20, 20)] }],
    })
    expect(box.x).toBeLessThanOrEqual(10)
    expect(box.w).toBeGreaterThanOrEqual(100)
  })
})

describe('computeContentFit（按内容填满视口并居中）', () => {
  it('缩放明显大于整画布 contain，内容中心落在视口中心', () => {
    const box = { x: 300, y: 200, w: 480, h: 260 }
    const fit = computeContentFit(box, 630, 700)
    expect(fit.scale).toBeGreaterThan(computeFitScale(1280, 800, 630, 700))
    expect((box.x + box.w / 2) * fit.scale + fit.tx).toBeCloseTo(315)
    expect((box.y + box.h / 2) * fit.scale + fit.ty).toBeCloseTo(350)
  })

  it('非法尺寸回退 1/0 平移', () => {
    expect(computeContentFit({ x: 0, y: 0, w: 0, h: 0 }, 630, 700)).toEqual({ scale: 1, tx: 0, ty: 0 })
  })
})

// 运行页 2D 适配：MtPreview 会给画布施加 `transform: scale(canvasCfg.scale)`（`mt-preview/index.vue`
// 的 .canvasArea），所以渲染坐标 = binfo × canvasScale。宿主适配若按 binfo 原值取景，画布缩放 ≠ 1 时
// 会再乘一次、把内容推出视口（2026-12-08 用户实测：canvasCfg.scale=1.8 的运行页 2D 全空）。
describe('contentBoxOf 必须按渲染坐标（binfo × canvasCfg.scale）取景', () => {
  const item = (id: string, left: number, top: number, width: number, height: number) =>
    ({ id, hide: false, binfo: { left, top, width, height } })

  it('canvasCfg.scale=1.8 → 包围盒按 1.8 倍放大（与画布实际渲染一致）', () => {
    const box = contentBoxOf({
      canvasCfg: { width: 800, height: 600, scale: 1.8 },
      json: [item('a', 270, 260, 50, 50), item('b', 430, 260, 50, 50)],
    })
    expect(box.x).toBeCloseTo(270 * 1.8)
    expect(box.y).toBeCloseTo(260 * 1.8)
    expect(box.w).toBeCloseTo((430 + 50 - 270) * 1.8)
    expect(box.h).toBeCloseTo(50 * 1.8)
  })

  it('缺省 / 非法 scale 按 1 处理（旧文档行为不变）', () => {
    const json = [item('a', 100, 100, 50, 50)]
    expect(contentBoxOf({ canvasCfg: { width: 800, height: 600 }, json })).toEqual({ x: 100, y: 100, w: 50, h: 50 })
    expect(contentBoxOf({ canvasCfg: { width: 800, height: 600, scale: 0 }, json })).toEqual({ x: 100, y: 100, w: 50, h: 50 })
    expect(contentBoxOf({ canvasCfg: { width: 800, height: 600, scale: -2 }, json })).toEqual({ x: 100, y: 100, w: 50, h: 50 })
  })

  it('空画面回退整张画布时同样按 scale 放大', () => {
    expect(contentBoxOf({ canvasCfg: { width: 800, height: 600, scale: 1.8 }, json: [] }))
      .toEqual({ x: 0, y: 0, w: 800 * 1.8, h: 600 * 1.8 })
  })

  it('按 1.8 倍包围盒适配 → 内容落在视口内且居中（不是推出视口）', () => {
    const box = contentBoxOf({
      canvasCfg: { width: 800, height: 600, scale: 1.8 },
      json: [item('a', 270, 260, 50, 50), item('b', 430, 260, 50, 50)],
    })
    const vw = 1000
    const vh = 1067
    const { scale, tx, ty } = computeContentFit(box, vw, vh)
    // 渲染后的内容范围 = (box × scale) + translate，必须整体落在视口里
    const left = box.x * scale + tx
    const top = box.y * scale + ty
    const right = (box.x + box.w) * scale + tx
    const bottom = (box.y + box.h) * scale + ty
    expect(left).toBeGreaterThanOrEqual(0)
    expect(top).toBeGreaterThanOrEqual(0)
    expect(right).toBeLessThanOrEqual(vw)
    expect(bottom).toBeLessThanOrEqual(vh)
    // 居中
    expect((left + right) / 2).toBeCloseTo(vw / 2, 0)
    expect((top + bottom) / 2).toBeCloseTo(vh / 2, 0)
  })
})
