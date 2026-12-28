/**
 * PET 瓶包装线演示画面（packaging-line）的结构与投影契约。
 *
 * 与 solar-pv.test.ts 同一套判据：
 * - 画布/标题/KPI/产线设备在场；
 * - 所有 bind_id 都来自 `packaging_model.*` 因果模型目录；
 * - props 只用图元注册过的键；
 * - 排版不重叠、全部在画布内；
 * - 真 classify 投影：7 台设备（4 电机 + 3 输送机）、没有管线（包装线是输送带）、
 *   零 notes / 零 skipped / 没有 generic 灰盒。
 */
import { describe, expect, it } from 'vitest'
import { projectTwin } from '@iotgit/hmi-core/twin'
import type { IDoneJson } from '@iotgit/hmi-core'
import { buildPackagingScreen, PACKAGING_SIZE } from './packaging'
import { PACKAGING_MODEL_DEVICE } from './vertical-catalog'
import { allSymbols } from '../symbols/registry'
import { classifyTwin } from '../twin/classify'
import { registerDemoTwinModels } from '../twin/custom-models'

registerDemoTwinModels()

const doc = buildPackagingScreen()
const items = doc.json as IDoneJson[]
const byId = new Map(items.map((i) => [i.id, i]))
const tagOf = (i: IDoneJson): string => (i as unknown as { tag?: string }).tag ?? ''
const propsOf = (i: IDoneJson): Record<string, unknown> =>
  ((i as unknown as { props?: Record<string, unknown> }).props ?? {})
const bindsOf = (i: IDoneJson): Array<{ bind_id: string; bind_attr: string }> =>
  ((i as unknown as { binds?: Array<{ bind_id: string; bind_attr: string }> }).binds ?? [])
const symbolOf = (tag: string) => allSymbols().find((s) => s.id === tag)

describe('packaging-line 画面：组态结构', () => {
  it('画布 1920×1080，标题与 4 张 KPI 在场', () => {
    expect(PACKAGING_SIZE).toEqual({ width: 1920, height: 1080 })
    expect(doc.canvasCfg?.width).toBe(1920)
    expect(doc.canvasCfg?.height).toBe(1080)
    expect(items.filter((i) => tagOf(i) === 'ah-kpi-card')).toHaveLength(4)
    expect(byId.get('pk-title')).toBeTruthy()
  })

  it('4 台电机 + 3 条输送机，运行位绑包装线因果模型', () => {
    const motors = ['m1', 'm2', 'm3', 'm4']
    for (const id of motors) {
      expect(byId.get(id), `缺电机 ${id}`).toBeTruthy()
      expect(tagOf(byId.get(id)!)).toBe('ah-motor')
      const binds = bindsOf(byId.get(id)!)
      expect(binds.some((b) => b.bind_attr === 'props.animation.val' && b.bind_id === `packaging_model.${id}_run`)).toBe(true)
    }
    const conveyors = ['cv1', 'cv2', 'cv3']
    for (const id of conveyors) {
      expect(byId.get(id), `缺输送机 ${id}`).toBeTruthy()
      expect(tagOf(byId.get(id)!)).toBe('ah-conveyor')
      expect(bindsOf(byId.get(id)!).some((b) => b.bind_attr === 'props.animation.val')).toBe(true)
    }
  })

  it('点位全部真实存在，且只绑 packaging_model.*', () => {
    const known = new Set(PACKAGING_MODEL_DEVICE.tags.map((t) => `${PACKAGING_MODEL_DEVICE.devid}.${t.tag}`))
    for (const i of items) {
      for (const b of bindsOf(i)) {
        expect(known.has(b.bind_id), `${i.id} 绑了不存在的点位 ${b.bind_id}`).toBe(true)
        expect(b.bind_id.startsWith('packaging_model.'), `${i.id} 仍绑旧点位 ${b.bind_id}`).toBe(true)
        expect(b.bind_attr.endsWith('.val'), `${i.id} 的 ${b.bind_attr} 不以 .val 结尾`).toBe(true)
      }
    }
  })

  it('props 只用图元注册过的键（导入契约）', () => {
    for (const i of items) {
      const sym = symbolOf(tagOf(i))
      if (!sym) continue
      const allowed = new Set(Object.keys(sym.props))
      for (const k of Object.keys(propsOf(i))) {
        expect(allowed.has(k), `${i.id}（${tagOf(i)}）用了未注册的 props 键 ${k}`).toBe(true)
      }
    }
  })

  it('1080P 可读性：正文文字 ≥12px，标题 30px', () => {
    const text = items.filter((i) => tagOf(i) === 'text-vue')
    const tooSmall = text
      .map((i) => ({ id: i.id, size: Number(propsOf(i).fontSize) }))
      .filter((t) => !Number.isFinite(t.size) || t.size < 12)
    expect(tooSmall).toEqual([])
    expect(Number(propsOf(byId.get('pk-title')!).fontSize)).toBeGreaterThanOrEqual(30)
  })

  it('全部图元在画布内，且非区域框图元两两不重叠', () => {
    for (const i of items) {
      const b = i.binfo
      expect(b.left, `${i.id} 越界`).toBeGreaterThanOrEqual(0)
      expect(b.top, `${i.id} 越界`).toBeGreaterThanOrEqual(0)
      expect(b.left + b.width, `${i.id} 越界`).toBeLessThanOrEqual(1920)
      expect(b.top + b.height, `${i.id} 越界`).toBeLessThanOrEqual(1080)
    }
    const solid = items.filter((i) => tagOf(i) !== 'ah-zone-frame' && i.type !== 'sys-line')
    const hits: string[] = []
    for (let a = 0; a < solid.length; a++) {
      for (let b = a + 1; b < solid.length; b++) {
        const x = solid[a]!.binfo
        const y = solid[b]!.binfo
        if (x.left < y.left + y.width && y.left < x.left + x.width && x.top < y.top + y.height && y.top < x.top + x.height) {
          hits.push(`${solid[a]!.id} × ${solid[b]!.id}`)
        }
      }
    }
    expect(hits).toEqual([])
  })
})

describe('packaging-line 画面：孪生投影（纯 2D → 3D）', () => {
  const layout = projectTwin(doc, { classify: classifyTwin })

  it('投影出 11 台设备（4 电机 + 3 输送机 + 4 块 OEE 表），没有管线', () => {
    expect(layout.items).toHaveLength(11)
    expect(layout.links).toHaveLength(0)
    expect(layout.items.map((i) => i.id).sort()).toEqual(['cv1', 'cv2', 'cv3', 'm1', 'm2', 'm3', 'm4', 'pk-oee-m1', 'pk-oee-m2', 'pk-oee-m3', 'pk-oee-m4'])
  })

  it('没有未投影项、没有 fallback / model-missing（3D 质量角标应为 0）', () => {
    expect(layout.skipped).toEqual([])
    expect(layout.notes).toEqual([])
  })

  it('模型键是电机/输送机，不是 generic', () => {
    const models = [...new Set(layout.items.map((i) => i.model))].sort()
    expect(models).toContain('motor')
    expect(models).toContain('conveyor')
    expect(models).not.toContain('generic')
  })

  it('每台设备的运行位字段指向包装线模型', () => {
    for (const id of ['m1', 'm2', 'm3', 'm4']) {
      const it = layout.items.find((i) => i.id === id)
      expect(it, `投影里缺 ${id}`).toBeTruthy()
      expect(it!.fields.run).toBe(`packaging_model.${id}_run`)
    }
    expect(layout.items.find((i) => i.id === 'cv1')!.fields.run).toBe('packaging_model.m2_run')
    expect(layout.items.find((i) => i.id === 'cv2')!.fields.run).toBe('packaging_model.m3_run')
    expect(layout.items.find((i) => i.id === 'cv3')!.fields.run).toBe('packaging_model.g120_run')
  })
})
