import { describe, it, expect, vi } from 'vitest'
import { applyAlarms, prioToColor, type RuntimeSceneManager } from './bindings'

/**
 * 审查 B 类 P1 / P2-1（2026-12-03）：v2 3D 告警胶水单测。
 * 点位求值/落地已全部交给内核 `MtSceneViewer.setObjectField`（内核侧有独立单测），
 * 这里只锁定宿主语义：5 档告警色板与 applyAlarms 开/关高亮。
 */
const docOf = (bindings: Array<{ targetBid: string; devId?: string }>) => ({ bindings })

describe('adapter/bindings（宿主 5 档告警色板）', () => {
  it('色板映射：0 灰 / 1 红 / 2 橙 / 3 黄 / 4 蓝；越界钳制', () => {
    expect([0, 1, 2, 3, 4, 9].map(prioToColor)).toEqual([0x6b8299, 0xff3b4e, 0xff8c2a, 0xffd23f, 0x3d9dff, 0x3d9dff])
    expect(prioToColor(Number.NaN)).toBe(0x6b8299)
  })

  it('applyAlarms：prio>0 开高亮（宿主色）、0 关高亮；未命中的 bind 跳过', () => {
    const enable = vi.fn(() => true)
    const disable = vi.fn(() => true)
    const objA = { name: 'A' }
    const objB = { name: 'B' }
    const sm: RuntimeSceneManager = {
      findObjectByBid: (bid) => (bid === 'a' ? objA : bid === 'b' ? objB : null),
      highlightManager: { enable, disable },
    }
    const doc = docOf([
      { targetBid: 'a', devId: 'd1' },
      { targetBid: 'b', devId: 'd2' },
      { targetBid: 'gone', devId: 'd3' },
    ])
    const n = applyAlarms(sm, doc, new Map([['d1', 2], ['d2', 0], ['d3', 1]]))
    expect(n).toBe(1)
    expect(enable).toHaveBeenCalledWith(objA, { color: 0xff8c2a, intensity: 0.55 })
    expect(disable).toHaveBeenCalledWith(objB)
    expect(enable).toHaveBeenCalledTimes(1)
  })
})
