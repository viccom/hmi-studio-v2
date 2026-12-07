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
