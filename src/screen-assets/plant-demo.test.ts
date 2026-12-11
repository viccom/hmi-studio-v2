/**
 * 水箱工艺演示画面（plant-demo）的组态结构契约。
 *
 * 这张画面的全部内容必须是**注册图元实例 + binds**（页面代码零硬编 DOM/SVG），
 * 所以本测试锁三件事：
 * 1. 文档形状（name/group/画布尺寸/图元数量）；
 * 2. 绑定面：plant.level / plant.flow / plant.pump_run / plant.setpoint 四个点位都在，
 *    且 bind_attr 恒为 `props.<name>.val`、bind_id 恒为 `<devid>.<tag>`；
 * 3. 可写交互：按钮实例的 props.devid === 'plant'、props.tag 是白名单里的可写位。
 *
 * 另附两条导入契约（Jr 导入：平面 props 键必须是注册表键，多键即抛错）与排版判据，
 * 与 solar-pv / demo-screen 的同类测试同款。
 */
import { describe, expect, it } from 'vitest'
import type { IDoneJson } from '@iotgit/hmi-core'
import { buildPlantDemoScreen } from './plant-demo'
import { collectBinds } from '../lib/binds'
import { allSymbols } from '../symbols/registry'

const doc = buildPlantDemoScreen()
const items = doc.json as IDoneJson[]
const byId = new Map(items.map((i) => [i.id, i]))

/** 平面 props（保存态是裸值，不是 {val} 描述符） */
const propsOf = (i: IDoneJson): Record<string, unknown> =>
  ((i as unknown as { props?: Record<string, unknown> }).props ?? {})
const tagOf = (i: IDoneJson): string => (i as unknown as { tag?: string }).tag ?? ''
const bindsOf = (i: IDoneJson): Array<{ bind_id: string; bind_attr: string }> =>
  ((i as unknown as { binds?: Array<{ bind_id: string; bind_attr: string }> }).binds ?? [])

/** 仿真设备 plant 的四个点位（契约钉死的字段名） */
const PLANT_FIELDS = ['plant.level', 'plant.flow', 'plant.pump_run', 'plant.setpoint']
/** 可写位白名单（realtime.ts 的 WRITABLE，全字段名 <devid>.<tag>） */
const WRITABLE = new Set(['plant.pump_run', 'plant.setpoint'])

describe('plant-demo 画面：文档形状', () => {
  it('画布 1280×800，组名与图元数量符合构图预期', () => {
    expect(doc.name).toBe('水箱工艺演示（plant 因果模型）')
    expect(doc.group).toBe('仿真演示')
    expect(doc.canvasCfg?.width).toBe(1280)
    expect(doc.canvasCfg?.height).toBe(800)
    expect(items.length).toBeGreaterThan(10)
    expect(doc.eventList).toEqual([])
    expect(doc.eventFlow).toEqual([])
  })

  it('id 全局唯一（E2E 锚点：运行页 DOM id = 图元 id）', () => {
    const ids = items.map((i) => i.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('全部图元在画布内', () => {
    for (const i of items) {
      const b = i.binfo
      expect(b.left, `${i.id} 越界`).toBeGreaterThanOrEqual(0)
      expect(b.top, `${i.id} 越界`).toBeGreaterThanOrEqual(0)
      expect(b.left + b.width, `${i.id} 越界`).toBeLessThanOrEqual(1280)
      expect(b.top + b.height, `${i.id} 越界`).toBeLessThanOrEqual(800)
    }
  })

  it('排版不重叠：任意两个图元的框不相交', () => {
    const hits: string[] = []
    for (let a = 0; a < items.length; a++) {
      for (let b = a + 1; b < items.length; b++) {
        const x = items[a]!.binfo
        const y = items[b]!.binfo
        const overlap = x.left < y.left + y.width && y.left < x.left + x.width &&
          x.top < y.top + y.height && y.top < x.top + x.height
        if (overlap) hits.push(`${items[a]!.id} × ${items[b]!.id}`)
      }
    }
    expect(hits).toEqual([])
  })
})

describe('plant-demo 画面：绑定面（四个 plant 点位）', () => {
  it('collectBinds 收集到的订阅面正是 plant 的四个点位', () => {
    const { fields, devs } = collectBinds({ json: doc.json })
    expect(fields).toEqual([...PLANT_FIELDS].sort())
    expect(devs).toEqual(['plant'])
  })

  it('四个点位每个都出现在某个图元实例的 binds 里', () => {
    const seen = new Set(items.flatMap((i) => bindsOf(i).map((b) => b.bind_id)))
    for (const f of PLANT_FIELDS) expect(seen, `没有图元绑 ${f}`).toContain(f)
  })

  it('bind_attr 恒为 props.<name>.val，bind_id 恒为 <devid>.<tag>', () => {
    for (const i of items) {
      for (const b of bindsOf(i)) {
        expect(b.bind_attr, `${i.id} 的 bind_attr 不以 .val 结尾`).toMatch(/^props\.[a-zA-Z_]+\.val$/)
        expect(b.bind_id, `${i.id} 的 bind_id 不是 <devid>.<tag>`).toMatch(/^[a-z0-9_]+\.[a-z0-9_]+$/)
      }
    }
  })

  it('液位绑 props.h.val（罐 + 液位计），数值块绑 props.value.val，徽标绑 props.state.val', () => {
    expect(bindsOf(byId.get('pd-tank')!)).toEqual([
      expect.objectContaining({ bind_id: 'plant.level', bind_attr: 'props.h.val' }),
    ])
    expect(bindsOf(byId.get('pd-gauge')!)).toEqual([
      expect.objectContaining({ bind_id: 'plant.level', bind_attr: 'props.h.val' }),
    ])
    expect(bindsOf(byId.get('pd-vb-level')!)).toEqual([
      expect.objectContaining({ bind_id: 'plant.level', bind_attr: 'props.value.val' }),
    ])
    expect(bindsOf(byId.get('pd-vb-flow')!)).toEqual([
      expect.objectContaining({ bind_id: 'plant.flow', bind_attr: 'props.value.val' }),
    ])
    expect(bindsOf(byId.get('pd-vb-sp')!)).toEqual([
      expect.objectContaining({ bind_id: 'plant.setpoint', bind_attr: 'props.value.val' }),
    ])
    expect(bindsOf(byId.get('pd-badge')!)).toEqual([
      expect.objectContaining({ bind_id: 'plant.pump_run', bind_attr: 'props.state.val' }),
    ])
  })

  it('泵的运行位两档由 trig 写 true/false（CSS 只认 animation="true"）', () => {
    const pump = byId.get('pd-pump')!
    const anim = (pump as unknown as { binds: Array<{ bind_attr: string; triggers: Array<{ rule: { operator: string; value: unknown }; change_attr: Array<{ target_attr: string; target_value: unknown }> }> }> }).binds
      .find((b) => b.bind_attr === 'props.animation.val')
    expect(anim, '泵缺 props.animation.val 绑定').toBeTruthy()
    expect(anim!.triggers).toHaveLength(2)
    const written = anim!.triggers.flatMap((t) => t.change_attr.map((c) => c.target_value))
    expect(written).toEqual([true, false])
    for (const t of anim!.triggers) {
      expect(t.change_attr[0]!.target_attr).toBe('props.animation.val')
    }
  })
})

describe('plant-demo 画面：可写交互（按钮实例）', () => {
  const buttons = items.filter((i) => tagOf(i) === 'ah-push-button')

  it('至少两个 ah-push-button，且都指向 plant 的可写位', () => {
    expect(buttons.length).toBeGreaterThanOrEqual(2)
    for (const b of buttons) {
      const p = propsOf(b)
      expect(p.devid, `${b.id} 的 devid 不是 plant`).toBe('plant')
      expect(String(p.tag), `${b.id} 的 tag 不可写`).toBeTruthy()
      expect(WRITABLE.has(`plant.${String(p.tag)}`), `${b.id} 的 tag ${String(p.tag)} 不在可写白名单`).toBe(true)
      expect(typeof p.value).toBe('number')
    }
  })

  it('启泵写 pump_run=1、停泵写 pump_run=0、还有一个写 setpoint', () => {
    const byTag = new Map(buttons.map((b) => {
      const p = propsOf(b)
      return [`${String(p.tag)}=${String(p.value)}`, b] as const
    }))
    expect(byTag.has('pump_run=1'), '缺启泵按钮（plant.pump_run=1）').toBe(true)
    expect(byTag.has('pump_run=0'), '缺停泵按钮（plant.pump_run=0）').toBe(true)
    expect([...byTag.keys()].some((k) => k.startsWith('setpoint=')), '缺写 plant.setpoint 的控件').toBe(true)
  })

  it('按钮带注册项自带的 click 事件模板（$rsiot.send(devid, tag, value)）', () => {
    for (const b of buttons) {
      const events = (b as unknown as { events?: Array<{ type: string; custom_code: string }> }).events ?? []
      const click = events.find((e) => e.type === 'click')
      expect(click, `${b.id} 缺 click 事件`).toBeTruthy()
      expect(click!.custom_code).toContain('$rsiot.send')
      expect(click!.custom_code).toContain('props.devid.val')
      expect(click!.custom_code).toContain('props.tag.val')
      expect(click!.custom_code).toContain('props.value.val')
    }
  })
})

describe('plant-demo 画面：导入契约（Jr：平面 props 键 ⊆ 注册表键）', () => {
  it('所有图元的 props 键都在注册表里（多键导入即抛 undefined.val）', () => {
    for (const i of items) {
      const tag = tagOf(i)
      const sym = allSymbols().find((s) => s.id === tag)
      if (!sym) continue // text-vue 是内核系统件，不在本仓注册表
      const allowed = new Set(Object.keys(sym.props))
      for (const k of Object.keys(propsOf(i))) {
        expect(allowed.has(k), `${i.id}（${tag}）用了未注册的 props 键 ${k}`).toBe(true)
      }
    }
  })

  it('用到的图元 key 全部已注册（ah-tank / ah-level-gauge / ah-pump / ah-value-block / ah-status-badge / ah-panel-title / ah-pipe / ah-push-button）', () => {
    const used = new Set(items.map(tagOf))
    for (const key of [
      'ah-tank', 'ah-level-gauge', 'ah-pump', 'ah-value-block', 'ah-status-badge',
      'ah-panel-title', 'ah-pipe', 'ah-push-button',
    ]) {
      expect(used, `画面没用 ${key}`).toContain(key)
      expect(allSymbols().some((s) => s.id === key), `${key} 未注册`).toBe(true)
    }
  })
})
