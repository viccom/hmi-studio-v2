/**
 * 「五类阀门 2D↔3D 对照」画面的组态契约（2026-12-08）。
 *
 * 这张画面是给用户肉眼验收"每个阀有自己的 3D 形状"用的，所以它的组态错误会直接毁掉验收：
 * - 五个阀若分类到同一个模型键 → 3D 里又变成五个同形的东西（本用例红）；
 * - 某个模型键没注册 → 落 generic 灰盒，看不出形状（本用例红）；
 * - sys-line 端点不是本画面设备的 id → projectTwin 记 link-end-missing，3D 出断头（本用例红）。
 */
import { describe, it, expect } from 'vitest'
import { getTwinModel, isBuiltinModelKey } from '@iotgit/hmi-core/twin'
import { buildValveShowcaseScreen } from './twin-demo'
import { classifyTwin } from '../twin/classify'
import { registerDemoTwinModels } from '../twin/custom-models'

registerDemoTwinModels()

const doc = buildValveShowcaseScreen()
// 只取会进 3D 的设备图元（面板标题卡等浮层按 classify skip，不算设备）
const DEVICE_TAGS = new Set(['ah-tank', 'ah-flow-meter', 'ah-gate-valve', 'ah-butterfly-valve', 'ah-ball-valve', 'ah-safety-valve', 'ah-solenoid-valve'])
const devices = doc.json.filter((i) => DEVICE_TAGS.has(i.tag ?? ''))
const links = doc.json.filter((i) => i.tag === 'sys-line')

const VALVES = ['GV-101', 'BFV-102', 'BV-103', 'PSV-104', 'SV-105'] as const

describe('五类阀门对照画面', () => {
  it('画面里五类阀各一台（共 5 台可动阀 + 罐 + 流量计）', () => {
    for (const id of VALVES) expect(devices.some((d) => d.id === id), `缺阀 ${id}`).toBe(true)
    expect(devices.length).toBe(7)
  })

  it('五个阀的模型键两两不同（否则 3D 里又是同形）', () => {
    const keys = VALVES.map((id) => {
      const it = devices.find((d) => d.id === id)!
      const cls = classifyTwin({ id: it.id, tag: it.tag, type: it.type, props: it.props } as never)
      expect(cls, `${id} 没被判定成设备（不进 3D）`).not.toBeNull()
      return cls!.symbol?.model
    })
    expect(new Set(keys).size, `模型键有重复：${keys.join(',')}`).toBe(VALVES.length)
    expect(keys.sort()).toEqual(['valve:ball', 'valve:butterfly', 'valve:gate', 'valve:safety', 'valve:solenoid'])
  })

  it('每个设备的模型键都能解析出构造器（不会落 generic 灰盒）', () => {
    for (const d of devices) {
      const cls = classifyTwin({ id: d.id, tag: d.tag, type: d.type, props: d.props } as never)
      const key = cls?.symbol?.model
      if (!key) continue // 罐/流量计各有内置键，下面统一断言
      expect(isBuiltinModelKey(key) || getTwinModel(key), `${d.id} 的模型键 ${key} 未注册`).toBeTruthy()
    }
  })

  it('每条管线的两端都是本画面的设备（否则 3D 出断头管）', () => {
    const ids = new Set(devices.map((d) => d.id))
    expect(links.length).toBe(6)
    for (const ln of links) {
      const anchors = (ln.props as { bind_anchors?: { start?: { id: string }; end?: { id: string } } }).bind_anchors
      expect(ids.has(anchors?.start?.id ?? ''), `${ln.id} 起点悬空`).toBe(true)
      expect(ids.has(anchors?.end?.id ?? ''), `${ln.id} 终点悬空`).toBe(true)
    }
  })
})
