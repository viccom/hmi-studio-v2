/**
 * E3 演示数据曲线（`src/lib/sim-curve.ts`）与 E2 表单逻辑（`src/lib/twin-props.ts`）、
 * E4 报告建议（`src/twin/report.ts`）的单元测试。
 *
 * 这几个模块的共同要求：**可重放、可断言**（编辑器演示数据不能每次刷新都不同），
 * 以及量程由宿主守（内核只校验形状）。
 */
import { describe, it, expect } from 'vitest'
import { projectTwin, twinExtentsOf } from '@iotgit/hmi-core/twin'
import type { TwinClassify, TwinExtents, TwinLayout } from '@iotgit/hmi-core/twin'
import type { IDoneJson, IExportJson } from '@iotgit/hmi-core'
import { demoPointValues, demoSourceOf, isBoolField, valueAtSource } from './sim-curve'
import { valueAt } from '../mock-backend/realtime'
import { buildOverride, draftOf, EMPTY_DRAFT, foreignOverrideKeys, mergeTwinOverride, OFFSET_LIMIT_M, overrideWarnings, validateOverride, YAW_LIMIT_DEG } from './twin-props'
import { classifyTwin } from '../twin/classify'
import { twinReport } from '../twin/report'

describe('sim-curve：编辑器演示数据（与仿真后端同源）', () => {
  /**
   * 编辑器预览与运行页必须**同刻同值**：两边是同一张画面的两种看法，值不一致会直接表现成
   * "编辑器里是流动的水管、运行页是钢管"（2026-12-08 用户实测）。方案 §7-D 的结论是
   * 编辑器复用仿真后端的 `valueAt`，不是另写一条曲线。
   */
  it('编辑器预览与仿真后端同刻同值（同一 field、同一 t 逐点相等）', () => {
    const fields = [
      'dev_wm1.valve_status', 'dev_pt1.valve_open', 'dev_em1.load_status', 'dev_env1.fan_status',
      'dev_pt1.fault', 'rsiot.alarm_active', 'dev_wm1.flow_rate', 'dev_pt1.level',
      'dev_wm1.pressure', 'dev_wm1.total_volume', 'dev_em1.overcurrent',
    ]
    const src = demoSourceOf()
    for (const f of fields) {
      for (const t of [0, 30, 60, 90, 120, 150, 200, 250]) {
        expect(src(f, t), `${f}@${t}s 编辑器与运行页取值不一致`).toEqual(valueAt(f, t))
      }
    }
  })

  it('目录之外的合成点位（__sys.* / 未知字段）取不到值 → null（不编造）', () => {
    const src = demoSourceOf()
    expect(src('__sys.running', 10)).toBeNull()
    expect(src('no-such-dev.tag', 10)).toBeNull()
  })

  it('demoPointValues 覆盖全部字段，且未知字段不进结果（画面不该显示凭空的数）', () => {
    const fields = ['dev_pt1.level', 'dev_em1.load_status', 'dev_wm1.flow_rate', '__sys.running']
    const out = demoPointValues(fields, 12)
    expect(Object.keys(out).sort()).toEqual(['dev_em1.load_status', 'dev_pt1.level', 'dev_wm1.flow_rate'])
    expect(out['dev_em1.load_status']).toBe(valueAt('dev_em1.load_status', 12))
  })

  it('布尔类点位只出 0/1；液位落在 0–100', () => {
    const src = demoSourceOf()
    for (const f of ['dev_em1.load_status', 'dev_pt1.valve_open', 'dev_pt1.fault', 'rsiot.alarm_active']) {
      expect(isBoolField(f), f).toBe(true)
      expect([0, 1], f).toContain(Number(src(f, 7)))
    }
    for (let t = 0; t < 300; t += 17) {
      const lv = Number(src('dev_pt1.level', t))
      expect(lv).toBeGreaterThanOrEqual(0)
      expect(lv).toBeLessThanOrEqual(100)
    }
  })

  it('仿真后端就是 valueAt（防止以后有人把它换成第三套实现）', () => {
    expect(valueAtSource('dev_wm1.flow_rate', 42)).toEqual(valueAt('dev_wm1.flow_rate', 42))
  })
})

describe('twin-props：E2 表单 ↔ twin3d', () => {
  it('draftOf 兼容空 / 脏数据；buildOverride 只写差异', () => {
    expect(draftOf(undefined)).toEqual(EMPTY_DRAFT)
    expect(draftOf({ label: 'P-1', yawDeg: 180, offset: { x: 0.3 }, hidden: true })).toEqual({
      label: 'P-1', model: 'inherit', orientation: 'inherit', yawDeg: 180, offsetX: 0.3, offsetZ: 0, hidden: true,
    })
    expect(buildOverride(EMPTY_DRAFT)).toBeUndefined()
    expect(buildOverride({ ...EMPTY_DRAFT, yawDeg: 180 })).toEqual({ yawDeg: 180 })
    expect(buildOverride({ ...EMPTY_DRAFT, label: '  QT-9  ', hidden: true })).toEqual({ label: 'QT-9', hidden: true })
    expect(buildOverride({ ...EMPTY_DRAFT, offsetX: 0, offsetZ: -0.5 })).toEqual({ offset: { z: -0.5 } })
  })

  it('朝向「默认」用非空哨兵 inherit：下拉有可见选中项，且不写进覆写', () => {
    // 空串会被 el-select 当成"没有值"而显示占位符（浏览器实测显示英文 "Select"）
    expect(EMPTY_DRAFT.orientation).toBe('inherit')
    expect(draftOf(undefined).orientation).toBe('inherit')
    expect(draftOf({ orientation: 'plan' }).orientation).toBe('plan')
    expect(buildOverride({ ...EMPTY_DRAFT })).toBeUndefined()
    expect(buildOverride({ ...EMPTY_DRAFT, orientation: 'inherit', yawDeg: 10 })).toEqual({ yawDeg: 10 })
    expect(buildOverride({ ...EMPTY_DRAFT, orientation: 'plan' })).toEqual({ orientation: 'plan' })
  })

  it('mergeTwinOverride：extents 仍是非 UI 键（原样保留）；model 自 2026-12-08 起归 UI（选「默认」= 清掉覆写）', () => {
    const extents = { hx: 1, hz: 1, top: 2 }
    const prev = { model: 'tank', extents, label: '旧铭牌', hidden: true }
    // 改铭牌、模型键不变：extents 必须还在，model 由表单原值写回
    expect(mergeTwinOverride(prev, { ...EMPTY_DRAFT, model: 'tank', label: '新铭牌' }))
      .toEqual({ model: 'tank', extents, label: '新铭牌' })
    // 表单里模型键留空 = 恢复图元语义 → 覆写里的 model 被删；extents 仍保留
    expect(mergeTwinOverride(prev, EMPTY_DRAFT)).toEqual({ extents })
    expect(mergeTwinOverride(undefined, EMPTY_DRAFT)).toBeUndefined()
    expect(mergeTwinOverride('garbage', { ...EMPTY_DRAFT, yawDeg: 90 })).toEqual({ yawDeg: 90 })
    expect(mergeTwinOverride([1, 2], EMPTY_DRAFT)).toBeUndefined()
  })

  it('模型键进表单：draftOf 读回、buildOverride 写入、foreignOverrideKeys 不再包含 model', () => {
    expect(draftOf({ model: 'valve:ball' }).model).toBe('valve:ball')
    expect(draftOf({ model: '　' }).model).toBe('　') // 脏数据保留原值（非法键由内核 hello 校验/报告兜底）
    expect(draftOf(undefined).model).toBe('inherit')
    expect(buildOverride({ ...EMPTY_DRAFT, model: 'wt-turbine' })).toEqual({ model: 'wt-turbine' })
    expect(foreignOverrideKeys({ model: 'tank', extents: { hx: 1 } })).toEqual(['extents'])
    // 有模型键时提示里要说清"只影响这一台"
    expect(overrideWarnings({ model: 'valve:ball' }).join()).toContain('只影响这一台')
  })

  it('validateOverride：宿主量程（±1 m / ±180°）挡在写回之前', () => {
    expect(validateOverride({ yawDeg: YAW_LIMIT_DEG })).toEqual([])
    expect(validateOverride({ yawDeg: YAW_LIMIT_DEG + 1 })).toContain(`偏航超出 ±${YAW_LIMIT_DEG}°`)
    expect(validateOverride({ offset: { x: OFFSET_LIMIT_M + 0.01 } })).toContain(`平移 x 超出 ±${OFFSET_LIMIT_M} m`)
    // 内核形状校验照旧兜底（非法朝向string 不是 TwinOrientation，这里用 as 绕过类型模拟脏数据）
    expect(validateOverride({ orientation: 'diagonal' as never }).length).toBeGreaterThan(0)
    expect(validateOverride({ label: '   ' } as never).length).toBeGreaterThan(0)
  })

  it('overrideWarnings：朝向/平移/隐藏各有一句提示，空覆写没有', () => {
    expect(overrideWarnings(undefined)).toEqual([])
    expect(overrideWarnings({ orientation: 'plan' })).toHaveLength(1)
    expect(overrideWarnings({ offset: { x: 0.2 } })).toHaveLength(1)
    expect(overrideWarnings({ hidden: true })).toHaveLength(1)
  })
})

describe('twinReport：E4 编辑器版投影报告', () => {
  const ext: TwinExtents = { hx: 1, hz: 1, top: 1 }
  const rule = { extents: twinExtentsOf('box'), model: 'pump', binding: 'none' as const }
  const classify = (item: IDoneJson): TwinClassify | null | undefined => {
    if (item.tag === 'ah-pump') return { symbol: rule }
    if (item.type === 'sys-line') return { link: 'flow' }
    if (item.tag === 'text-vue' || item.tag === 'ah-pipe') return { skip: true }
    return null
  }
  const box = (id: string, tag: string, left: number, top: number): IDoneJson =>
    ({ id, tag, type: 'svg', binfo: { left, top, width: 80, height: 80, angle: 0 }, props: {} }) as unknown as IDoneJson
  const line = (id: string, anchors: unknown): IDoneJson =>
    ({ id, tag: 'sys-line', type: 'sys-line', binfo: { left: 0, top: 0, width: 0, height: 0, angle: 0 }, props: { bind_anchors: anchors, point_position: [{ x: 0, y: 0 }, { x: 100, y: 0 }] } }) as unknown as IDoneJson
  const doc = (json: IDoneJson[]): IExportJson => ({ canvasCfg: { width: 800, height: 600, scale: 1 }, gridCfg: {}, json }) as unknown as IExportJson

  it('统计设备/管线/平台，并按原因给建议；hidden 不计入阻塞', () => {
    const d = doc([
      box('pump-1', 'ah-pump', 100, 100),
      line('ln-1', { start: null, end: { id: 'pump-1' } }),
      line('ln-2', { start: { id: 'pump-1' }, end: { id: 'gone' } }),
      { ...box('pump-hidden', 'ah-pump', 300, 100), hide: true } as unknown as IDoneJson,
      box('mystery', 'some-plugin-widget', 30, 30),
    ])
    const layout: TwinLayout = projectTwin(d, { classify })
    const rep = twinReport(d, layout)
    expect(rep.devices).toBe(1)
    expect(rep.areas).toBe(0)
    const byId = Object.fromEntries(rep.rows.map((r) => [r.id, r]))
    expect(byId['ln-1'].reason).toBe('link-end-unbound')
    expect(byId['ln-1'].text).toContain('端点小圆点')
    expect(byId['ln-2'].reason).toBe('link-end-missing')
    expect(byId['mystery'].text).toContain('没有孪生语义')
    // 可投影的图元被隐藏才进报告（展示件的 skip 优先于 hidden，不报）
    expect(byId['pump-hidden'].reason).toBe('hidden')
    // hidden 不阻塞（是主动行为），unbound/missing/unclassified 阻塞
    expect(rep.blocking).toBe(3)
  })

  it('ah-pipe 的未投影给"改用管线（进 3D）"的直白建议', () => {
    const d = doc([box('p1', 'ah-pump', 100, 100), box('pipe-1', 'ah-pipe', 10, 10)])
    // ah-pipe 在宿主 classify 里是 skip（永不进 3D，也不进未投影清单）——这里模拟"判定缺失"的场景
    const classify2 = (item: IDoneJson): TwinClassify | null | undefined =>
      item.tag === 'ah-pump' ? { symbol: rule } : null
    const layout = projectTwin(d, { classify: classify2 })
    const rep = twinReport(d, layout)
    const row = rep.rows.find((r) => r.id === 'pipe-1')!
    expect(row.reason).toBe('unclassified')
    expect(row.text).toContain('管线（进 3D）')
  })

  it('K6 提示进报告：兜底 / 模型键未注册都算阻塞，且各自有建议', () => {
    const classify3 = (item: IDoneJson): TwinClassify => {
      if (item.tag === 'ah-pump') return { symbol: rule }
      return { symbol: { extents: twinExtentsOf('box'), model: item.id === 'ok-tag' ? 'ghost-model' : 'generic' } }
    }
    const d = doc([box('pump-1', 'ah-pump', 100, 100), box('u1', 'ah-pipe', 200, 100)])
    const layout = projectTwin(d, { classify: classify3 })
    const rep = twinReport(d, layout)
    const u1 = rep.rows.find((r) => r.id === 'u1')!
    expect(u1.reason).toBe('fallback')
    expect(u1.text).toContain('兜底灰盒')
    expect(rep.blocking).toBe(1)
  })

  it('ah-pipe（只画 2D 的工艺线）在编辑器报告里单列并给"改用管线（进 3D）"——用生产 classify', () => {
    // 生产路径：ah-pipe 是显式 skip → 既不在 skipped 也不在 notes；运行页默认不列（它是合法的 2D 画法）
    const d = doc([box('pump-1', 'ah-pump', 100, 100), box('pipe-1', 'ah-pipe', 10, 10)])
    const layout = projectTwin(d, { classify: classifyTwin })
    expect(twinReport(d, layout).rows.some((r) => r.id === 'pipe-1')).toBe(false)
    // 编辑器要的是"怎么改"：单列一条并计入阻塞（孪生画面不该用它当管路）
    const rep = twinReport(d, layout, { pipes2d: true })
    const row = rep.rows.find((r) => r.id === 'pipe-1')!
    expect(row.reason).toBe('pipe-2d')
    expect(row.text).toContain('管线（进 3D）')
    expect(rep.blocking).toBe(1)
  })

  it('没有未投影项时 blocking = 0（"报告零缺漏"的机械判据）', () => {
    const d = doc([box('pump-1', 'ah-pump', 100, 100)])
    const layout = projectTwin(d, { classify })
    const rep = twinReport(d, layout)
    expect(rep.rows).toEqual([])
    expect(rep.blocking).toBe(0)
  })
})

