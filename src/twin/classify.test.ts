// 孪生语义表契约（src/twin/classify.ts）。
//
// 冻结的不变量：
// 1. 全覆盖：SYMBOL_GROUP_DEFS 的每个 tag 都有明确判定（symbol/area/link/skip 之一），
//    未知 tag 判 null 进未投影清单——新增图元忘补孪生语义即红（漏了 = 投影报告里查无此件）。
// 2. 设备组（过程设备/阀门管件/仪表计量）全部落 symbol；BI 与展示类落 skip。
// 3. 角色 bind_attr 与宿主点位约定一致（run→props.animation.val、level→props.h.val、
//    value→props.text.val），fault 不走 bind（运行页 __prio 合成点位 + faultOf）。
// 4. extents 只断符号与相对关系（占地表征合理即可），不锁死具体数值。
import { describe, it, expect, vi, afterEach } from 'vitest'
import type { IDoneJson } from '@iotgit/hmi-core'
import { SYMBOL_GROUP_DEFS } from '../symbols/groups'
import { classifyTwin, createTwinClassify, twinRolesOf } from './classify'
import type { TwinRegisterMeta } from '@iotgit/hmi-core/twin'
import { packSymbols } from '../symbols/pack-symbols'
import { allSymbols } from '../symbols/registry'
import { projectTwin, registerTwinModel, twinRuleOf } from '@iotgit/hmi-core/twin'

/** 造一个最小图元：classify 只读 type/tag/props，其余字段不参与判定。
 *  props 允许两种形状（平面值 / { val } 描述符），故不收在 IDoneJson 的强类型里 */
const item = (over: Partial<Omit<IDoneJson, 'props'>> & { props?: Record<string, unknown> }): IDoneJson =>
  ({ id: 'x1', type: 'svg', props: {}, ...over }) as unknown as IDoneJson

// 场景设备（2026-12-28）：voltrus 垂直场景四件（发电机/卧式罐/电表/皮带输送机）同样是设备图元
// 水厂设备（2026-12-28）：voltrus WTP 三张画面三件（澄清池/重力滤池/罗茨鼓风机）同样是设备图元
const DEVICE_GROUPS = ['过程设备', '阀门管件', '仪表计量', '新能源', '场景设备', '水厂设备']

describe('classifyTwin 对图元目录全覆盖', () => {
  it('每个注册 tag 都有明确判定（symbol/area/link/skip 之一；null = 漏配）', () => {
    for (const g of SYMBOL_GROUP_DEFS) {
      for (const tag of g.ids) {
        const cls = classifyTwin(item({ tag }))
        expect(cls, `组「${g.title}」的 ${tag} 没有孪生判定`).not.toBeNull()
        const kind = cls!.symbol ? 'symbol' : cls!.area ? 'area' : cls!.link ? 'link' : cls!.skip ? 'skip' : null
        expect(kind, `${tag} 判定形状非法（四个键都没有）`).not.toBeNull()
      }
    }
  })

  it('设备三组全部落 symbol，且模型键是**真语义**而不是 S5 兜底（generic）', () => {
    // S5 之后"有判定"恒真（未知图元也落兜底灰盒），所以这里必须卡住"没写语义"：
    // 设备图元的覆盖表条目和 twin 节同时丢失时，它会静默退化成 generic——那就是漏配。
    for (const g of SYMBOL_GROUP_DEFS.filter((d) => DEVICE_GROUPS.includes(d.title))) {
      for (const tag of g.ids) {
        const rule = classifyTwin(item({ tag }))!.symbol
        expect(rule, `${tag} 应为 symbol`).toBeDefined()
        expect(rule!.model, `${tag} 缺模型键`).toBeTruthy()
        expect(rule!.model, `${tag} 落了兜底：覆盖表与 twin 节都没命中`).not.toBe('generic')
        expect(typeof rule!.extents, `${tag} extents 必须是函数`).toBe('function')
      }
    }
  })

  it('BI 组与导航/操作组全部 skip（纯展示不投影、不进未投影清单）', () => {
    for (const g of SYMBOL_GROUP_DEFS.filter((d) => !DEVICE_GROUPS.includes(d.title) && d.title !== '工业功能件')) {
      for (const tag of g.ids) {
        expect(classifyTwin(item({ tag })), `${tag} 应 skip`).toEqual({ skip: true })
      }
    }
  })

  it('工业功能件：区域框是 area，区域卡片（L1 KPI 展示件）与其余都是 skip', () => {
    const g = SYMBOL_GROUP_DEFS.find((d) => d.title === '工业功能件')!
    for (const tag of g.ids) {
      const cls = classifyTwin(item({ tag }))!
      if (tag === 'ah-zone-frame') expect(cls.area, `${tag} 应为 area`).toBeDefined()
      else expect(cls, `${tag} 应 skip`).toEqual({ skip: true })
    }
    // 区域卡片明确不是区域（旧行为是 area，2026-12-07 改为 KPI 展示件）
    expect(classifyTwin(item({ tag: 'ah-area-card', props: { title: '水系统' } }))).toEqual({ skip: true })
  })

  it('S5：未知 tag → 兜底灰盒（不再返回 null；报告由 K6 notes 标注）', () => {
    for (const tag of ['ah-no-such-thing', 'some-plugin-widget', 'hp-boiler-shell']) {
      const cls = classifyTwin(item({ tag }))!
      expect(cls, tag).not.toBeNull()
      expect(cls.symbol?.model, tag).toBe('generic')
      expect(typeof cls.symbol?.extents, tag).toBe('function')
    }
  })

  it('S5：没有 tag 的纯媒体（图片/视频）→ skip', () => {
    expect(classifyTwin(item({ tag: '', type: 'img' }))).toEqual({ skip: true })
  })

  it('ah-bi- 前缀整体 skip（含目录之外的新 BI 图元也不会漏成 null）', () => {
    expect(classifyTwin(item({ tag: 'ah-bi-future-chart' }))).toEqual({ skip: true })
  })
})

describe('classifyTwin 连线与区域', () => {
  it('sys-line 形状的假图元 → link flow（只认 type，不看 tag）', () => {
    const line = item({ type: 'sys-line', tag: 'sys-line', props: {} })
    expect(classifyTwin(line)).toEqual({ link: 'flow' })
  })

  it('sys-line + ani_type=electricity → link power（3D 走电缆，不是流体管）', () => {
    expect(classifyTwin(item({ type: 'sys-line', tag: 'sys-line', props: { ani_type: 'electricity' } })))
      .toEqual({ link: 'power' })
    // 描述符形状也认（导入未归一化的文档）
    expect(classifyTwin(item({ type: 'sys-line', tag: 'sys-line', props: { ani_type: { val: 'electricity' } } })))
      .toEqual({ link: 'power' })
    // 其它介质仍是流体管
    expect(classifyTwin(item({ type: 'sys-line', tag: 'sys-line', props: { ani_type: 'flow' } })))
      .toEqual({ link: 'flow' })
  })

  it('区域框 title：平面值与 { val } 描述符两种 props 形状都取到', () => {
    expect(classifyTwin(item({ tag: 'ah-zone-frame', props: { title: '取水泵房' } })))
      .toEqual({ area: { title: '取水泵房' } })
    expect(classifyTwin(item({ tag: 'ah-zone-frame', props: { title: { val: '预处理区' } } })))
      .toEqual({ area: { title: '预处理区' } })
  })

  it('区域框没写 title 时回退占位名而不是空串', () => {
    const cls = classifyTwin(item({ tag: 'ah-zone-frame' }))!
    expect(cls.area!.title.trim()).not.toBe('')
  })
})

describe('classifyTwin 设备规则（角色与点位约定）', () => {
  it('泵：run 绑 props.animation.val、binding state（switch 语义，阈值走内核缺省）', () => {
    const rule = classifyTwin(item({ tag: 'ah-pump' }))!.symbol!
    expect(rule.roles?.run).toBe('props.animation.val')
    expect(rule.binding).toBe('state')
    expect(rule.model).toBe('pump')
  })

  it('罐：binding level、levelRange [0,100]、level 绑 props.h.val', () => {
    const rule = classifyTwin(item({ tag: 'ah-tank' }))!.symbol!
    expect(rule.binding).toBe('level')
    expect(rule.levelRange).toEqual([0, 100])
    expect(rule.roles?.level).toBe('props.h.val')
  })

  it('流量计：binding state + run 角色（有流即运行，带动管线流动）', () => {
    const rule = classifyTwin(item({ tag: 'ah-flow-meter' }))!.symbol!
    expect(rule.binding).toBe('state')
    expect(rule.roles?.run).toBeTruthy()
    expect(rule.orientation).toBe('inline')
  })

  it('仪表：value 绑 props.text.val（值牌路径约定）', () => {
    for (const tag of ['ah-gauge-pressure', 'ah-thermometer', 'ah-water-meter', 'ah-gas-meter', 'ah-power-gauge']) {
      const rule = classifyTwin(item({ tag }))!.symbol!
      expect(rule.binding, tag).toBe('value')
      expect(rule.roles?.value, tag).toBe('props.text.val')
    }
  })

  it('全表没有任何 fault 角色（告警走 __prio 合成点位 + faultOf，不进 bind）', () => {
    for (const g of SYMBOL_GROUP_DEFS) {
      for (const tag of g.ids) {
        expect(classifyTwin(item({ tag }))!.symbol?.roles?.fault, `${tag} 不该有 fault 角色`).toBeUndefined()
      }
    }
  })
})

describe('classifyTwin 占地公式（extents：只断符号与相对关系）', () => {
  it('罐 extents(4,1,8)：top>0、hx>0，且拱顶加高使 top 大于盒高', () => {
    const e = classifyTwin(item({ tag: 'ah-tank' }))!.symbol!.extents(4, 1, 8)
    expect(e.top).toBeGreaterThan(0)
    expect(e.hx).toBeGreaterThan(0)
    expect(e.hz).toBeGreaterThan(0)
    expect(e.top).toBeGreaterThan(8)
  })

  it('立视设备：hx 随宽度单调、top 跟随 2D 高', () => {
    const ext = classifyTwin(item({ tag: 'ah-pump' }))!.symbol!.extents
    expect(ext(4, 2, 2).hx).toBeGreaterThan(ext(2, 2, 2).hx)
    expect(ext(2, 2, 4).top).toBeGreaterThan(ext(2, 2, 1).top)
  })

  it('inline 管件：顶高是固定管高、不随盒子膨胀；立式设备的顶高随 h 增长', () => {
    const fit = classifyTwin(item({ tag: 'ah-gate-valve' }))!.symbol!.extents
    expect(fit(2, 1, 1).top).toBeCloseTo(fit(4, 2, 8).top, 6)
    const tank = classifyTwin(item({ tag: 'ah-tank' }))!.symbol!.extents
    expect(tank(2, 2, 6).top).toBeGreaterThan(tank(2, 2, 2).top)
  })

  // R49 回归（2026-12-07 实测：3D 管线离阀体近 1 m 空隙）：
  // 占地半长必须与模型管段半长同源——阀门模型 s=min(w,d)*0.85、管段 ±s/2，
  // 所以占地的 hx 必须 ≈ min(w,d)*0.42，而不是 2D 盒子的宽/2。
  it('inline 管件占地与模型管段同宽：hx≈短边*0.42（不再是盒子宽/2）', () => {
    for (const tag of ['ah-gate-valve', 'ah-butterfly-valve', 'ah-flow-meter']) {
      const ext = classifyTwin(item({ tag }))!.symbol!.extents
      // 取 2D 盒子 3.2m 宽 / 1.6m 深（inline 朝向时 d = w*0.5 由投影给出，这里两参同传）
      const e = ext(3.2, 1.6, 2.0)
      expect(e.hx, tag).toBeCloseTo(Math.min(3.2, 1.6) * 0.42, 5)
      expect(e.hx, `${tag} 不能按盒子宽/2 取占地`).toBeLessThan(3.2 / 2)
      expect(e.top, tag).toBeCloseTo(1.35, 5)
    }
  })

  it('任何规则对退化盒子（0 尺寸）也给出正的占地', () => {
    for (const g of SYMBOL_GROUP_DEFS.filter((d) => DEVICE_GROUPS.includes(d.title))) {
      for (const tag of g.ids) {
        const e = classifyTwin(item({ tag }))!.symbol!.extents(0, 0, 0)
        expect(e.hx, tag).toBeGreaterThan(0)
        expect(e.hz, tag).toBeGreaterThan(0)
        expect(e.top, tag).toBeGreaterThan(0)
      }
    }
  })
})

// ── S2 / S3（2026-12-07）：语义跟图元走 + 行业包全覆盖 ──
describe('S2：设备图元自带的 twin 节（makeRegistryClassify 查表）', () => {
  const DEVICE_TAGS = [
    'ah-pump', 'ah-fan', 'ah-agitator', 'ah-motor', 'ah-tank', 'ah-level-gauge',
    'ah-gate-valve', 'ah-butterfly-valve', 'ah-check-valve', 'ah-ball-valve', 'ah-safety-valve',
    'ah-solenoid-valve', 'ah-flow-meter',
    'ah-gauge-pressure', 'ah-thermometer', 'ah-water-meter', 'ah-gas-meter', 'ah-power-gauge', 'ah-wind-turbine', 'ah-bracket',
    'ah-cabinet',
  ]

  it('21 个设备图元都声明了 twin 节（新增图元忘了写 = 这条红）', () => {
    for (const tag of DEVICE_TAGS) {
      const s = allSymbols().find((x) => x.id === tag)
      expect(s, tag).toBeTruthy()
      expect(s!.twin, `${tag} 缺 twin 节`).toBeTruthy()
    }
  })

  it('新图元只写 twin 节就能投影（不改 classify 文件）：注入合成索引验证注册表通路', () => {
    const synthetic: Record<string, { twin?: TwinRegisterMeta }> = {
      'my-new-pump': {
        twin: { model: 'pump', orientation: 'elevation', binding: 'state', roles: { run: 'props.animation.val' }, threshold: 0.5, extentsPreset: 'box' },
      },
    }
    const classify2 = createTwinClassify((tag) => synthetic[tag])
    const cls = classify2(item({ tag: 'my-new-pump' }))!
    expect(cls.symbol!.model).toBe('pump')
    expect(cls.symbol!.binding).toBe('state')
    expect(cls.symbol!.roles!.run).toBe('props.animation.val')
    // 同一份索引里没有的 tag 仍走 S5 兜底（新图元忘了写 twin 节也不会消失）
    expect(classify2(item({ tag: 'my-other-thing' }))!.symbol!.model).toBe('generic')
  })

  it('覆盖表里的条目与图元自带的 twin 节语义一致（防两处漂移）', () => {
    for (const tag of ['ah-gate-valve', 'ah-flow-meter', 'ah-tank', 'ah-gauge-pressure']) {
      const s = allSymbols().find((x) => x.id === tag)!
      const cls = classifyTwin(item({ tag }))!
      expect(cls.symbol!.model, tag).toBe(s.twin!.model ?? tag)
      expect(cls.symbol!.orientation ?? 'elevation', tag).toBe(s.twin!.orientation ?? 'elevation')
      expect(cls.symbol!.binding ?? 'none', tag).toBe(s.twin!.binding ?? 'none')
    }
  })

  it('角色路径从语义表反查（E1 的数据源，S2 后覆盖表 ∪ twin 节）', () => {
    expect(twinRolesOf('ah-gate-valve').map((r) => [r.role, r.path])).toEqual([['run', 'props.animation.val']])
    expect(twinRolesOf('ah-tank').map((r) => [r.role, r.path])).toEqual([['level', 'props.h.val']])
    expect(twinRolesOf('ah-gauge-pressure').map((r) => [r.role, r.path])).toEqual([['value', 'props.text.val']])
    expect(twinRolesOf('ah-pump')[0]).toMatchObject({ role: 'run', title: '3D 运行位' })
    expect(twinRolesOf('text-vue')).toEqual([])
    expect(twinRolesOf(undefined)).toEqual([])
  })
})

describe('S3：行业包 142 个图元全部有判定（30 个 pi-* 有语义，112 个 hp-* 靠 S5 兜底）', () => {
  const pack = packSymbols()
  it('没有一个行业包图元落在 null', () => {
    const missing: string[] = []
    for (const s of pack) {
      if (classifyTwin(item({ tag: s.id })) == null) missing.push(s.id)
    }
    expect(missing).toEqual([])
  })

  it('pi-*：24 个是设备语义、6 个是明确的展示件（4 位号气泡 + 2 条 2D 线型）', () => {
    const pi = pack.filter((s) => s.id.startsWith('pi-'))
    expect(pi.length).toBe(30)
    const symbols = pi.filter((s) => classifyTwin(item({ tag: s.id }))!.symbol)
    const skips = pi.filter((s) => classifyTwin(item({ tag: s.id }))!.skip)
    expect(symbols.length).toBe(24)
    expect(skips.map((s) => s.id).sort()).toEqual(['pi-line-electric', 'pi-line-process', 'pi-tag-ft', 'pi-tag-lt', 'pi-tag-pt', 'pi-tag-tt'])
    // 代表性模型键：泵 → pump、闸阀 → valve:gate、就地仪表 → instrument
    const model = (id: string) => classifyTwin(item({ tag: id }))!.symbol!.model
    expect(model('pi-pump-centrifugal')).toBe('pump')
    expect(model('pi-valve-gate')).toBe('valve:gate')
    expect(model('pi-instrument-field')).toBe('instrument')
  })

  it('hp-*：112 个全部落 S5 兜底灰盒（有判定、可投影、报告标注）', () => {
    const hp = pack.filter((s) => s.id.startsWith('hp-'))
    expect(hp.length).toBe(112)
    for (const s of hp) {
      const cls = classifyTwin(item({ tag: s.id }))!
      expect(cls.symbol?.model, s.id).toBe('generic')
    }
  })
})

// ── K5：装包即带 3D（注册项自带 twin 节，宿主零配置）──
describe('K5：第三方图元包只写 twin 节就能进 3D', () => {
  it('注册进左面板的插件图元（不在 allSymbols 里）被 classify 查表命中', async () => {
    const { leftAsideStore } = await import('@iotgit/hmi-core')
    leftAsideStore.registerConfig('@k5-e2e-pack', [{
      id: 'pack-compressor', title: '螺杆压缩机', type: 'svg', thumbnail: '', props: {},
      twin: { model: 'compressor', orientation: 'elevation', binding: 'state', roles: { run: 'props.animation.val' }, extentsPreset: 'box' },
    } as never])
    const cls = classifyTwin(item({ tag: 'pack-compressor' }))!
    expect(cls.symbol!.model).toBe('compressor')
    expect(cls.symbol!.roles!.run).toBe('props.animation.val')
    // 宿主的语义表没有这条（改动前它会是兜底灰盒）
    expect(cls.symbol!.model).not.toBe('generic')
    leftAsideStore.config.delete('@k5-e2e-pack')
  })
})

// ── S2 的注册期校验（方案 §3.1 S2 ③）：非法 twin 节不能静默 ──
describe('非法的 twin 节：告警一次并当作没有（落 S5 兜底，而不是拿坏规则投影）', () => {
  it('roles 路径不合法的图元 → 兜底 + console.warn 恰好一次 + 角色路径为空', async () => {
    const { leftAsideStore } = await import('@iotgit/hmi-core')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    leftAsideStore.registerConfig('@bad-twin-pack', [{
      id: 'bad-twin', title: '坏语义图元', type: 'svg', thumbnail: '', props: {},
      twin: { model: 'pump', roles: { run: 'not-a-props-path' } },
    } as never])
    try {
      const cls = classifyTwin(item({ tag: 'bad-twin' }))!
      expect(cls.symbol!.model).toBe('generic')
      classifyTwin(item({ tag: 'bad-twin' }))
      classifyTwin(item({ tag: 'bad-twin' }))
      const calls = warn.mock.calls.filter((c) => String(c[0]).includes('bad-twin'))
      expect(calls.length, '同一个图元只告警一次').toBe(1)
      expect(String(calls[0]![0])).toContain('twin')
      expect(twinRolesOf('bad-twin')).toEqual([])
    } finally {
      warn.mockRestore()
      leftAsideStore.config.delete('@bad-twin-pack')
    }
  })
})

// ── 阶段 4 验收全链路（K5 + K4）：一个"插件包"既带 twin 节、又注册了自己的模型 ──
describe('装包即带 3D：注册项 twin 节 + registerTwinModel 全链路', () => {
  const PACK_GROUP = '@k5-chain-pack'

  afterEach(async () => {
    const { leftAsideStore } = await import('@iotgit/hmi-core')
    leftAsideStore.config.delete(PACK_GROUP)
    registerTwinModel('pack-compressor', null)
  })

  /** 插件包的一个图元条目：语义自带，宿主语义表里没有它 */
  function packItem(): never {
    return {
      id: 'pack-compressor-1', title: '螺杆压缩机', type: 'svg', thumbnail: '', props: {},
      twin: {
        model: 'pack-compressor',
        orientation: 'elevation',
        binding: 'state',
        roles: { run: 'props.animation.val' },
        extentsPreset: 'box',
      },
    } as never
  }

  function docOf(): never {
    return {
      canvasCfg: { width: 800, height: 600, scale: 1 },
      gridCfg: {},
      json: [{
        id: 'c1', tag: 'pack-compressor-1', type: 'svg',
        binfo: { left: 100, top: 100, width: 80, height: 80, angle: 0 },
        props: {},
        binds: [{ bind_id: 'dev_em1.load_status', bind_attr: 'props.animation.val' }],
      }],
    } as never
  }

  it('包内注册模型 → 投影出设备、modelSource=registry、报告零提示，且运行位按包的自述语义取到', async () => {
    const { leftAsideStore } = await import('@iotgit/hmi-core')
    leftAsideStore.registerConfig(PACK_GROUP, [packItem()])
    // 包在 import 时自己注册形状；这里用一个只满足签名的替身（投影阶段不会调用它，只读"有没有"）
    registerTwinModel('pack-compressor', (() => ({ group: null, spinners: [], lamps: [], liquids: [] })) as never)

    const layout = projectTwin(docOf(), { classify: classifyTwin })
    expect(layout.items).toHaveLength(1)
    expect(layout.items[0]).toMatchObject({ id: 'c1', model: 'pack-compressor', modelSource: 'registry' })
    expect(layout.items[0]!.fields.run, '角色路径来自包自述的 twin 节').toBe('dev_em1.load_status')
    expect(layout.notes).toEqual([]) // 既不是兜底、也不是模型键未注册
    expect(layout.skipped).toEqual([])
  })

  it('包忘了注册模型键 → 仍是设备，但报告标注"模型键没有注册"（K6 可观测）', async () => {
    const { leftAsideStore } = await import('@iotgit/hmi-core')
    leftAsideStore.registerConfig(PACK_GROUP, [packItem()])
    // 不 registerTwinModel：模拟"图元与模型版本漂移"

    const layout = projectTwin(docOf(), { classify: classifyTwin })
    expect(layout.items).toHaveLength(1)
    expect(layout.items[0]).toMatchObject({ model: 'pack-compressor', modelSource: 'generic' })
    expect(layout.notes).toEqual([{ id: 'c1', code: 'model-missing', detail: 'pack-compressor' }])
  })
})
