/**
 * 孪生模板画面（T1）的结构与投影契约。
 *
 * 模板是"零代码出 3D"的起点：组态人员从它开始加设备、连管线。所以它自己必须**已经合规**——
 * 4 设备 / 3 管线 / 1 区域、端点全部锚到设备、投影报告零缺漏、角色字段预绑仿真点位。
 * 这张画面将来会被改（改布局、加设备），这些断言就是"别改坏起点"的护栏。
 */
import { describe, it, expect } from 'vitest'
import { projectTwin } from '@iotgit/hmi-core/twin'
import { buildTwinTemplateScreen } from './twin-demo'
import { classifyTwin } from '../twin/classify'

const doc = buildTwinTemplateScreen()
const json = doc.json ?? []
const lines = json.filter((it) => it.type === 'sys-line')
const devices = json.filter((it) => it.tag === 'ah-tank' || it.tag === 'ah-pump' || it.tag === 'ah-gate-valve' || it.tag === 'ah-flow-meter')
const zones = json.filter((it) => it.tag === 'ah-zone-frame')

describe('buildTwinTemplateScreen（T1）', () => {
  it('4 设备 / 3 管线 / 1 区域（与方案 §4 阶段 1 的模板约定一致）', () => {
    expect(devices.map((d) => d.id).sort()).toEqual(['dev_em1', 'dev_pt1', 'flow-101', 'gate-101'])
    expect(lines).toHaveLength(3)
    expect(zones).toHaveLength(1)
  })

  it('每条管线两端都锚到本画面的设备（锚点 id 必须能解析，否则 3D 里是断头线）', () => {
    const ids = new Set(devices.map((d) => d.id))
    for (const ln of lines) {
      const anchors = (ln.props as { bind_anchors?: { start?: { id?: string }; end?: { id?: string } } }).bind_anchors
      expect(anchors?.start?.id && ids.has(anchors.start.id), `${ln.id} 起点锚点无效`).toBeTruthy()
      expect(anchors?.end?.id && ids.has(anchors.end.id), `${ln.id} 终点锚点无效`).toBeTruthy()
    }
  })

  it('投影：4 台设备 / 3 条管线 / 1 个平台 / 零未投影，角色字段已绑仿真点位', () => {
    const layout = projectTwin(doc, { classify: classifyTwin })
    expect(layout.items).toHaveLength(4)
    expect(layout.links).toHaveLength(3)
    expect(layout.areas).toHaveLength(1)
    expect(layout.skipped).toEqual([])
    const fields = Object.fromEntries(layout.items.map((it) => [it.id, (it.fields ?? {}) as Record<string, unknown>]))
    expect(fields.dev_pt1.level).toBe('dev_pt1.level')
    expect(fields.dev_em1.run).toBe('dev_em1.load_status')
    expect(fields['gate-101'].run).toBe('dev_pt1.valve_open')
    expect(fields['flow-101'].run).toBe('dev_wm1.flow_rate')
  })

  it('模型键都是内核内置键（模板不要求宿主自带模型）', () => {
    const layout = projectTwin(doc, { classify: classifyTwin })
    const models = layout.items.map((it) => it.model).sort()
    expect(models).toEqual(['flow-meter', 'pump', 'tank', 'valve:gate'])
  })
})
