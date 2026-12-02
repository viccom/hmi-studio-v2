import { describe, it, expect, vi } from 'vitest'
import type { SceneDoc } from '@iotgit/hmi-core/3d'
import { applyAlarms, applyPointToBindings, prioToColor, type RuntimeSceneManager } from './bindings'

/**
 * 审查 B 类 P1（2026-12-03）：v2 3D 绑定/告警胶水单测。
 * 重点覆盖：
 *   1) label 绑定带对象形 `config.position`（现有 rs-iot 场景 10/10 条全是它）——
 *      切到内核求值后，v0.11.0 红（内核丢掉对象形位置、标签漂到对象原点），v0.11.1 绿。
 *   2) 多次点位更新：首次 createLabel，后续同一 id 走 updateLabel。
 *   3) 宿主 5 档告警色板（0 灰 / 1 红 / 2 橙 / 3 黄 / 4 蓝）不被内核 3 色默认替换。
 */
const docOf = (bindings: SceneDoc['bindings']): SceneDoc => ({
  $schema: 'agent-hmi.scene3d/1',
  meta: { name: 's', group: '', unit_m: 1, home: { pos: [0, 0, 0], target: [0, 0, 0] } },
  nodes: [],
  links: [],
  objects: [],
  bindings,
  events: [],
})

describe('adapter/bindings（复用内核求值+落地；保留宿主 5 档告警色板）', () => {
  it('label 绑定对象形 position 落到配置处，而不是对象原点；二次更新走 updateLabel', () => {
    const createLabel = vi.fn(() => 'lbl_l1')
    const updateLabel = vi.fn()
    const sm: RuntimeSceneManager = {
      findObjectByBid: (bid) => (bid === 'b1' ? { position: { x: 0, y: 0, z: 0 } } : null),
      labelManager: { createLabel, updateLabel },
    }
    const doc = docOf([
      {
        id: 'l1',
        targetBid: 'b1',
        field: 'dev_em1.active_power',
        devId: 'dev_em1',
        kind: 'label',
        config: { unit: ' kW', precision: 1, position: { x: 4.5, y: 2.2, z: -1 } },
      },
    ])

    expect(applyPointToBindings(sm, doc, 'dev_em1.active_power', 12.34)).toBe(1)
    expect(createLabel).toHaveBeenCalledTimes(1)
    expect(createLabel).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'lbl_l1', position: { x: 4.5, y: 2.2, z: -1 }, content: '12.3 kW' }),
    )
    expect(updateLabel).not.toHaveBeenCalled()

    expect(applyPointToBindings(sm, doc, 'dev_em1.active_power', 15.67)).toBe(1)
    expect(createLabel).toHaveBeenCalledTimes(1)
    expect(updateLabel).toHaveBeenCalledWith('lbl_l1', { content: '15.7 kW' })
  })

  it('告警 5 档色板（0 灰 / 1 红 / 2 橙 / 3 黄 / 4 蓝）+ applyAlarms 开/关高亮', () => {
    expect([0, 1, 2, 3, 4, 9].map(prioToColor)).toEqual([0x6b8299, 0xff3b4e, 0xff8c2a, 0xffd23f, 0x3d9dff, 0x3d9dff])
    const enable = vi.fn(() => true)
    const disable = vi.fn(() => true)
    const objA = { name: 'A' }
    const objB = { name: 'B' }
    const sm: RuntimeSceneManager = {
      findObjectByBid: (bid) => (bid === 'a' ? objA : bid === 'b' ? objB : null),
      highlightManager: { enable, disable },
    }
    const doc = docOf([
      { id: '1', targetBid: 'a', field: 'd1.v', devId: 'd1', kind: 'color', config: {} },
      { id: '2', targetBid: 'b', field: 'd2.v', devId: 'd2', kind: 'color', config: {} },
    ])
    const n = applyAlarms(sm, doc, new Map([['d1', 2], ['d2', 0]]))
    expect(n).toBe(1)
    expect(enable).toHaveBeenCalledWith(objA, { color: 0xff8c2a, intensity: 0.55 })
    expect(disable).toHaveBeenCalledWith(objB)
  })
})
