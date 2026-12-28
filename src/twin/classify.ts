/**
 * 孪生语义表（宿主侧的行业语义注入点，@iotgit/hmi-core 0.16 `./twin` 契约）。
 *
 * 内核 `projectTwin` 不含任何具体图元知识：每张 2D 画面落到地面，靠的就是这里
 * `classifyTwin(item)` 对每个图元给出 symbol / area / link / skip 判定。
 *
 * **S2（2026-12-07）：语义跟图元走。** 设备图元在自己的定义里声明 `twin` 节（模型键 / 朝向 /
 * 角色 / 占地预设），本文件用内核 `makeRegistryClassify` 建立"tag → 注册项"索引查表——
 * 新增一个设备图元只要写 `twin` 节就能投影，不必回来改这张表。
 * 判定顺序即语义：`OVERRIDES`（宿主覆盖，最强）→ 图元注册项的 `twin` 节 → 兜底 `restClassify`。
 *
 * 覆盖表里只留**预设表达不了**的形状（内核注册元数据只有 box/vessel/fitting/full 四个预设）：
 *  - 立视机器（泵/风机/搅拌/电机）的 0 尺寸盒子兜底下限；
 *  - 罐/液位计的 0 尺寸兜底；
 *  - 仪表站杆（0.3 m 底座 + 1.25 m 站杆 + 表头）。
 *
 * S3：行业包 30 个 `pi-*` 的语义也在覆盖表（不往 `packs/industry` 塞 `twin` 节——内核保持零行业词）。
 * S5：**兜底判定**——未判定的图元不再返回 `null`（3D 里凭空消失），而是给一条 `model: 'generic'`
 * 的兜底规则（最差也是"标着 ID 的灰盒子 + 报告提示（内核 K6 的 notes）"）。展示件仍显式 skip。
 *
 * 宿主点位约定（孪生画面制作规则，roleFields 按 bind_attr 在 item.binds 里查点位）：
 *  - run   绑 `props.animation.val`（泵/风机/搅拌本来就是 switch 属性，2D 叶轮随之转动；
 *    电机/阀类没有该属性——SVG 图元忽略未知 props，绑上只喂 3D，不影响 2D 渲染）；
 *  - level 绑 `props.h.val`（罐/液位计现成属性，0–100%）；
 *  - value 绑 `props.text.val`（值牌路径，统一约定；仪表盘面 2D 读数走各自的
 *    props.value/flow/total，与本角色互不干扰）；
 *  - fault 不走 bind：由运行页把 `<devid>.__prio` 合成点位交给 `faultOf` 判定。
 *
 * 孪生画面约定：设备图元的 `id` = devid（如 `dev_em1`），faultOf 靠 `${item.id}.__prio` 查告警。
 *
 * extents 入参 w/d/h 是**已乘过 scale（米）的盒子尺寸**（inline 的 d 由投影取宽的一半）；
 * 覆盖表里的公式是本仓自写的占地表征，不搬内核验证工程的具体数值。
 */
import type { IDoneJson } from '@iotgit/hmi-core'
import { makeRegistryClassify, twinExtentsOf, twinRuleOf, validateTwinRegisterMeta } from '@iotgit/hmi-core/twin'
import type { TwinClassify, TwinExtents, TwinRegisterMeta, TwinSymbolRule } from '@iotgit/hmi-core/twin'
import { leftAsideStore } from '@iotgit/hmi-core'
import { allSymbols } from '../symbols/registry'
import type { HmiSymbol } from '../symbols/types'

/** 三类角色的宿主约定 bind_attr（见文件头） */
const RUN = 'props.animation.val'
const LEVEL = 'props.h.val'
const VALUE = 'props.text.val'

/**
 * 占地公式**直接复用内核预设**（`TwinExtentsPreset`）——预设公式与 `src/twin/models.ts`
 * 的模型本体同源：fitting 的短边 0.42 恰好是阀门管段半长（models.ts 里 s=short*0.85，
 * 管段 -s/2..s/2），管线端点才能贴住阀体法兰。
 *
 * 教训（2026-12-07 实测）：早前自写公式按「盒子宽/2」给 inline 管件占地，闸阀得到 1.6 m
 * 半长、模型管段只有 0.68 m → 3D 里管线端点离设备近 1 m 空隙，全屏像断开的。
 * 预设表达不了的两类（仪器站杆、立视机器）保留本地公式，并注明与模型的对应关系。
 */
const BOX = twinExtentsOf('box')
const VESSEL = twinExtentsOf('vessel')
const FITTING = twinExtentsOf('fitting')

/** 立视机器：内核 box 预设（hx=w/2、hz=d/2、top=h）；下限只为退化盒子（0 尺寸）兜底 */
function elevation(w: number, d: number, h: number): TwinExtents {
  const ext = BOX(w, d, h)
  return { hx: Math.max(0.2, ext.hx), hz: Math.max(0.4, ext.hz), top: Math.max(0.6, ext.top) }
}

/** 立式容器（罐）：内核 vessel 预设（短边 0.46 半径 + 拱顶），与 tank 模型 r=short*0.46 一致；
 *  0 尺寸盒子按 0.2 m 兜底（模型也建不出实体，占地下限只为投影不退化） */
const vessel = (w: number, d: number, h: number): TwinExtents => {
  const ext = VESSEL(w, d, h)
  return { hx: Math.max(0.2, ext.hx), hz: Math.max(0.2, ext.hz), top: Math.max(0.6, ext.top) }
}

/** 在线管件（阀/流量计）：内核 fitting 预设（短边 0.42 半长、跨 0.15、管高 1.35 m）——
 *  与阀门模型 s=short*0.85 的管段半长逐位吻合，管线端点贴法兰 */
const fitting = (w: number, d: number): TwinExtents => {
  const ext = FITTING(w, d, 0)
  return { hx: Math.max(0.2, ext.hx), hz: Math.max(0.15, ext.hz), top: ext.top }
}

/** 立柱仪表：模型是 0.3 m 底座 + 1.25 m 站杆 + 表头（models.ts instrument），
 *  占地按站杆底座给，顶高含表头（1.25 + 0.12 + 半径） */
function standInstrument(_w: number): TwinExtents {
  return { hx: 0.3, hz: 0.3, top: 1.6 }
}

/**
 * 覆盖层（优先于图元自带的 `twin` 节）：预设表达不了的 11 个宿主图元。
 * threshold 缺省 0.5、levelRange 缺省 [0,100] 是内核 projectTwin 的兜底，这里对用到对应角色的
 * 条目显式写出，让表本身可读、可审计。
 */
const AH_OVERRIDES: Record<string, TwinSymbolRule> = {
  // 立视机器：预设表达不了 0 尺寸兜底
  'ah-pump': { model: 'pump', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  'ah-fan': { model: 'fan', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  'ah-agitator': { model: 'agitator', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  // 电机 2D 是 common_animations 整件旋转、没有 animation 开关属性——run 位仍按约定绑（见文件头）
  'ah-motor': { model: 'motor', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  // 风力发电机（2026-12-08，img2threejs 产物）：塔筒+三叶轮的高瘦机，elevation 占地（同泵/风机家族）
  'ah-wind-turbine': { model: 'wt-turbine', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  // Sculta 支架（B2 桥）：GLB 由 glb-models.ts 注册，模型键指向文件资产（键名 forma-bracket 为历史名）
  'ah-bracket': { model: 'forma-bracket', binding: 'none', extents: elevation },
  // 电气柜（2026-12-14）：Sculta 产的 GLB，柜门是**铰链件**（选中即绕铰链摆开）
  'ah-cabinet': { model: 'cabinet', binding: 'none', extents: elevation },
  // 立式容器：0 尺寸兜底
  'ah-tank': { model: 'tank', binding: 'level', roles: { level: LEVEL }, levelRange: [0, 100], extents: vessel },
  // 液位计：细罐当仪表读，模型键按"仪表=instrument"归类，液位角色照常
  'ah-level-gauge': { model: 'instrument', binding: 'level', roles: { level: LEVEL }, levelRange: [0, 100], extents: vessel },
  // 在线管件（阀/流量计）：预设本身不兜 0 尺寸；这里每类只比预设多一层下限（形状与预设逐位相同）
  'ah-gate-valve': { model: 'valve:gate', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: fitting },
  // 五类阀各有专属 3D 形状（2026-12-08）：2D 符号的辨识特征不同，3D 必须跟着不同——
  // 此前蝶阀/球阀/安全阀/电磁阀全挤在 valve:control 上，四者 3D 完全同形。
  'ah-butterfly-valve': { model: 'valve:butterfly', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: fitting },
  'ah-check-valve': { model: 'valve:check', orientation: 'inline', extents: fitting },
  'ah-ball-valve': { model: 'valve:ball', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: fitting },
  'ah-safety-valve': { model: 'valve:safety', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: fitting },
  'ah-solenoid-valve': { model: 'valve:solenoid', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: fitting },
  'ah-flow-meter': { model: 'flow-meter', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: fitting },
  // 仪表计量：站杆形状，预设表达不了（读数走 value 角色；盘面 2D 仍由各自 value/flow/total 属性驱动）
  'ah-gauge-pressure': { model: 'instrument', binding: 'value', roles: { value: VALUE }, extents: (w) => standInstrument(w) },
  'ah-thermometer': { model: 'instrument', binding: 'value', roles: { value: VALUE }, extents: (w) => standInstrument(w) },
  'ah-water-meter': { model: 'instrument', binding: 'value', roles: { value: VALUE }, extents: (w) => standInstrument(w) },
  'ah-gas-meter': { model: 'instrument', binding: 'value', roles: { value: VALUE }, extents: (w) => standInstrument(w) },
  'ah-power-gauge': { model: 'instrument', binding: 'value', roles: { value: VALUE }, extents: (w) => standInstrument(w) },
  // 新能源（2026-12-09，光伏电站示例）：六件全是立视机器，0 尺寸兜底同 elevation。
  // 电池主点位是 SOC（level）、同时也绑运行位——roles 两个都给，binding 只决定"主值"。
  'ah-solar-array': { model: 'pv-array', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  'ah-inverter': { model: 'pv-inverter', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  'ah-transformer': { model: 'pv-transformer', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  'ah-breaker': { model: 'pv-breaker', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  'ah-busbar': { model: 'pv-busbar', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  'ah-battery': {
    model: 'pv-battery', binding: 'level', roles: { level: LEVEL, run: RUN }, levelRange: [0, 100], extents: elevation,
  },
  // 场景设备（2026-12-28，voltrus 垂直场景四件）：预设不兜 0 尺寸（box/vessel 在 0 盒子给 0 占地），
  // 同新能源六件只在这里补下限；语义与图元自带的 twin 节逐字段一致（roles/binding/threshold 照抄）。
  'ah-generator': { model: 'genset', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  'ah-tank-horizontal': { model: 'tank-horizontal', binding: 'level', roles: { level: LEVEL }, levelRange: [0, 100], extents: vessel },
  'ah-power-meter': { model: 'power-meter', binding: 'none', extents: elevation },
  'ah-conveyor': { model: 'conveyor', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  // 水厂设备（2026-12-28，voltrus WTP 三张画面）：预设不兜 0 尺寸；语义与图元自带的 twin 节逐字段一致。
  // 澄清池 / 鼓风机是立视机器（elevation）；重力滤池是立式敞口池（vessel），水头损失走 value 角色
  // （0–3 m 的观测量，不是液位百分比——3D 模型用 live.value/3 自归一画损失条）。
  'ah-clarifier': { model: 'clarifier', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  'ah-gravity-filter': { model: 'gravity-filter', binding: 'value', roles: { value: VALUE }, extents: vessel },
  'ah-air-blower': { model: 'air-blower', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
}

/**
 * S3：行业包 30 个 `pi-*` 的孪生语义（112 个 `hp-*` 靠 S5 兜底）。
 *
 * 只写注册元数据（`TwinRegisterMeta`，可序列化），由内核 `twinRuleOf` 展开成规则——
 * 这份表本身就能在未来迁到图元包（K5）而不用改形状。仪表站杆预设表达不了，单列覆盖。
 */
const PI_META: Record<string, TwinRegisterMeta> = {
  // —— 旋转机械 ——
  'pi-pump-centrifugal': { model: 'pump', orientation: 'elevation', binding: 'state', roles: { run: RUN }, threshold: 0.5, extentsPreset: 'box' },
  'pi-pump-metering': { model: 'pump', orientation: 'elevation', binding: 'state', roles: { run: RUN }, threshold: 0.5, extentsPreset: 'box' },
  // 模型键 `compressor` 由宿主经 K4 `registerTwinModel` 注册（src/twin/custom-models.ts）——形状不必进内核
  'pi-compressor': { model: 'compressor', orientation: 'elevation', binding: 'state', roles: { run: RUN }, threshold: 0.5, extentsPreset: 'box' },
  'pi-fan': { model: 'fan', orientation: 'elevation', binding: 'state', roles: { run: RUN }, threshold: 0.5, extentsPreset: 'box' },
  'pi-motor': { model: 'motor', orientation: 'elevation', binding: 'state', roles: { run: RUN }, threshold: 0.5, extentsPreset: 'box' },
  'pi-reducer': { model: 'motor', orientation: 'elevation', binding: 'state', roles: { run: RUN }, threshold: 0.5, extentsPreset: 'box' },
  // —— 容器 ——
  'pi-tank-vertical': { model: 'tank', orientation: 'elevation', binding: 'level', roles: { level: LEVEL }, levelRange: [0, 100], extentsPreset: 'vessel' },
  'pi-tank-horizontal': { model: 'tank', orientation: 'elevation', binding: 'level', roles: { level: LEVEL }, levelRange: [0, 100], extentsPreset: 'vessel' },
  'pi-tank-open': { model: 'tank', orientation: 'elevation', binding: 'level', roles: { level: LEVEL }, levelRange: [0, 100], extentsPreset: 'vessel' },
  'pi-column': { model: 'tank', orientation: 'elevation', binding: 'level', roles: { level: LEVEL }, levelRange: [0, 100], extentsPreset: 'vessel' },
  'pi-filter': { model: 'tank', orientation: 'elevation', binding: 'level', roles: { level: LEVEL }, levelRange: [0, 100], extentsPreset: 'vessel' },
  'pi-heat-exchanger': { model: 'tank', orientation: 'elevation', extentsPreset: 'box' },
  'pi-heat-exchanger-plate': { model: 'tank', orientation: 'elevation', extentsPreset: 'box' },
  // 阀门（inline 骑管；跑位只喂 3D 状态灯）——
  // 2026-12-08：球阀/蝶阀/安全阀改用与宿主同名图元相同的专属键。原来它们和截止阀/调节阀一起挤在
  // `valve:control`（圆顶执行器）上，同一个物理物件在行业包与宿主图元上会长成两个样。
  'pi-valve-gate': { model: 'valve:gate', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extentsPreset: 'fitting' },
  'pi-valve-globe': { model: 'valve:control', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extentsPreset: 'fitting' },
  'pi-valve-ball': { model: 'valve:ball', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extentsPreset: 'fitting' },
  'pi-valve-butterfly': { model: 'valve:butterfly', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extentsPreset: 'fitting' },
  'pi-valve-check': { model: 'valve:check', orientation: 'inline', extentsPreset: 'fitting' },
  'pi-valve-control': { model: 'valve:control', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extentsPreset: 'fitting' },
  'pi-valve-relief': { model: 'valve:safety', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extentsPreset: 'fitting' },
  'pi-valve-three-way': { model: 'valve:control', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extentsPreset: 'fitting' },
  // —— 管件与就地仪表 ——
  'pi-strainer-y': { model: 'valve:check', orientation: 'inline', extentsPreset: 'fitting' },
  'pi-flange': { model: 'valve:check', orientation: 'inline', extentsPreset: 'fitting' },
  'pi-instrument-field': { model: 'instrument', orientation: 'elevation', binding: 'value', roles: { value: VALUE }, extentsPreset: 'box' },
}

/** 覆盖层 = 宿主 11 条 + 行业包 24 条图元语义（pi-instrument-field 用站杆公式） */
const OVERRIDES: Record<string, TwinSymbolRule> = { ...AH_OVERRIDES }
for (const [tag, meta] of Object.entries(PI_META)) OVERRIDES[tag] = twinRuleOf(tag, meta)
// 行业包就地仪表：与 ah-* 仪表同款站杆（预设表达不了）
OVERRIDES['pi-instrument-field'] = { model: 'instrument', binding: 'value', roles: { value: VALUE }, extents: (w) => standInstrument(w) }

/** 明知只在 2D 的展示 / 操作件：skip = 不投影也不进未投影清单 */
const DISPLAY_ONLY = new Set([
  // 内置与导航
  'text-vue', 'sys-button-vue', 'ah-nav-button', 'ah-dev-selector',
  // 电气与操作
  'ah-digital-display', 'ah-meter-panel', 'ah-dis-switch', 'ah-push-button', 'ah-selector-switch', 'ah-stack-light',
  // 趋势与 BI 族
  'ah-trend-chart', 'ah-hist-trend',
  // 工业功能件（区域卡片 = L1 KPI 展示件，不是区域；区域圈地走 ah-zone-frame）
  'ah-value-block', 'ah-sparkline', 'ah-status-badge', 'ah-alarm-badge', 'ah-quality-badge', 'ah-pipe',
  'ah-area-card', 'ah-dev-faceplate',
  // 面板浮层类（标题 / KPI 读数 / 图例）：纯 2D 展示件，3D 不需要
  'ah-panel-title', 'ah-kpi-card', 'ah-legend',
  // 行业包（S3）：4 个位号气泡 + 2 条 2D 线型（svg 型、没有锚点语义，永不进 3D）
  'pi-tag-ft', 'pi-tag-lt', 'pi-tag-pt', 'pi-tag-tt',
  'pi-line-process', 'pi-line-electric',
])

/** 只圈地的区域框：投影成 3D 地面平台，标题取 props.title（平面值 / { val } 描述符都兼容） */
const AREA_TAG = 'ah-zone-frame'

/** 存图 props 容忍两种形状：保存态平面值 / 仍是 { val } 描述符（同内核 project.ts 的 prop()） */
function flatProp(props: unknown, key: string): unknown {
  const v = (props as Record<string, unknown> | undefined | null)?.[key]
  return v && typeof v === 'object' && 'val' in v ? (v as { val: unknown }).val : v
}

/**
 * S5 兜底规则：有 tag 但没有任何判定的图元不再"凭空消失"——按通用盒子投影，
 * 报告里由内核 K6 的 notes 标成 `fallback`。extents 必填，用 box 预设并给退化盒子兜底。
 */
const FALLBACK: TwinSymbolRule = {
  model: 'generic',
  binding: 'none',
  extents: (w, d, h) => {
    const ext = BOX(w, d, h)
    return { hx: Math.max(0.2, ext.hx), hz: Math.max(0.2, ext.hz), top: Math.max(0.6, ext.top) }
  },
}

/** 宿主自有图元的 tag → 定义索引（S2：图元定义自带 `twin` 节）。面板里没有时才用（单测环境不注册面板） */
let symbolIndex: Map<string, HmiSymbol> | null = null

/** 已告警过的坏 twin 节（按图元 id）：同一个图元只说一次，免得每投影一次刷一屏 */
const warnedTwin = new Set<string>()

/**
 * 读注册项上的 `twin` 节并**校验**（方案 S2 ③：内核对非法的 twin 节是"静默当作没有"，
 * 宿主要自己拦下、不能让插件 / 图元作者无从得知）。
 * 返回一个剔除了坏 `twin` 的浅拷贝——判定于是落到兜底灰盒（报告里有 fallback 提示），而不是拿坏规则去投影。
 */
function withCheckedTwin(entry: HmiSymbol): HmiSymbol {
  const meta: unknown = entry.twin
  if (meta === undefined) return entry
  const problems = validateTwinRegisterMeta(meta)
  if (problems.length === 0) return entry
  if (!warnedTwin.has(entry.id)) {
    warnedTwin.add(entry.id)
    console.warn(`[twin] 图元「${entry.id}」的 twin 节不合法，已按"没有孪生语义"处理（3D 落兜底灰盒）：${problems.join('；')}`)
  }
  return { ...entry, twin: undefined }
}

/**
 * 按 tag 找注册项：**先查左面板注册表**（K5：插件包 / 行业包 / 宿主图元都在这里——装包即带 3D 靠的就是它），
 * 再退回宿主自有图元表。
 *
 * 这里不做缓存：面板注册表没有变更信号，按"条目总数"判失效会漏掉同数替换（插件热更改了 twin 节但条目数不变）；
 * 而每次判定本来就要遍历一遍注册表，直接扫反而更简单、也不会读到陈旧条目。
 * 多组同 id 时后注册的组优先（与 `registerConfig` 的 Map 覆盖语义一致）。
 */
function lookupSymbol(tag: string): HmiSymbol | undefined {
  let hit: HmiSymbol | undefined
  for (const items of leftAsideStore.config.values()) {
    const found = items.find((it) => it.id === tag)
    if (found) hit = found as HmiSymbol
  }
  if (!hit) {
    if (!symbolIndex) symbolIndex = new Map(allSymbols().map((s) => [s.id, s]))
    hit = symbolIndex.get(tag)
  }
  return hit ? withCheckedTwin(hit) : undefined
}

/** 兜底判定：连线 / 区域 / 展示件 / 纯媒体 / 其余 → S5 灰盒 */
function restClassify(item: IDoneJson): TwinClassify | null | undefined {
  // 连线只认 type：内核对 sys-line 有专门链路（挂接边中点折线）。
  // 介质由 2D 的 ani_type 决定：electricity = 电力线（3D 走电缆，升空到 CABLE_Y 再落地），
  // 其余（flow/none/未写）= 流体管（3D 沿管高铺）。
  if (item.type === 'sys-line') {
    return { link: flatProp(item.props, 'ani_type') === 'electricity' ? 'power' : 'flow' }
  }
  const tag = item.tag ?? ''
  if (tag === AREA_TAG) return { area: { title: String(flatProp(item.props, 'title') ?? '区域') } }
  if (!tag) return { skip: true } // 纯媒体（图片/视频）：没有图元语义可投影
  if (tag.startsWith('ah-bi-') || DISPLAY_ONLY.has(tag)) return { skip: true }
  return { symbol: FALLBACK }
}

/**
 * 造一个 classify（S2）：`lookup` 把 tag 映射到注册项。宿主用 `allSymbols()` 索引；
 * 用例/插件可注入自己的索引（证明"只写 twin 节、不改本文件也能投影"）。
 */
export function createTwinClassify(lookup: (tag: string) => { twin?: TwinRegisterMeta } | undefined) {
  return makeRegistryClassify({ lookup, overrides: OVERRIDES, classify: restClassify })
}

const baseClassify = createTwinClassify(lookupSymbol)

/**
 * 一个图元的孪生判定。
 * 判定顺序（内核 makeRegistryClassify）：覆盖表 → 图元自带 `twin` 节 → restClassify（含 S5 兜底）。
 * S5 起返回值不再可能是 `null`：未知图元也会以灰盒投影并在报告里被标注。
 */
export function classifyTwin(item: IDoneJson): TwinClassify | null | undefined {
  return baseClassify(item)
}

/** 语义来自哪一层（映射清单用；与 `classifyTwin` 的判定顺序**必须同源**） */
export type TwinProvenance = 'override' | 'symbol-twin' | 'fallback' | 'skip' | 'area' | 'link' | 'none'

/**
 * 一个 tag 的孪生语义来自哪一层（2026-12-08，「3D 模型映射」工具页用）。
 *
 * 判定顺序与 `classifyTwin` 一致：连线（type）→ 区域框 → 显式 skip → 覆盖表 → 图元 `twin` 节 → S5 兜底。
 * 新增判定层时两处一起改；`symbol-twin-map.test.ts` 遍历全库锁住两者一致。
 */
export function twinProvenanceOf(tag: string | null | undefined, type?: string): TwinProvenance {
  if (type === 'sys-line') return 'link'
  if (!tag) return 'none'
  if (tag === AREA_TAG) return 'area'
  if (tag.startsWith('ah-bi-') || DISPLAY_ONLY.has(tag)) return 'skip'
  // 只认自有键：tag 是文档数据，原型链上的名字（constructor/__proto__）不算覆盖
  if (Object.prototype.hasOwnProperty.call(OVERRIDES, tag)) return 'override'
  return lookupSymbol(tag)?.twin ? 'symbol-twin' : 'fallback'
}

/** 角色 → 徽标文案（E1）：面板把这三个路径作为"3D 角色项"列出，图元没有该属性也列（仅 3D） */
const ROLE_TITLES: Record<string, string> = { run: '3D 运行位', level: '3D 液位', value: '3D 读数' }

/** 角色路径的展示顺序：运行位在前——默认选中项就是它 */
const ROLE_ORDER: ReadonlyArray<'run' | 'level' | 'value'> = ['run', 'level', 'value']

export interface TwinRolePath {
  role: 'run' | 'level' | 'value'
  /** bind_attr 路径（props.xxx.val） */
  path: string
  /** 面板徽标文案（3D 运行位 / 3D 液位 / 3D 读数） */
  title: string
}

/**
 * 一个图元的角色路径（E1 的唯一数据源，S2 起数据源 = 覆盖表 ∪ 图元 `twin` 节）。
 * 只看 run/level/value——fault 不走 bind（由运行页把 `<devid>.__prio` 合成点位交给 faultOf）。
 */
export function twinRolesOf(tag: string | null | undefined): TwinRolePath[] {
  if (!tag) return []
  // 只认自有键：tag 是文档数据，`constructor` / `__proto__` 这类名字走原型链会取到函数（内核 R48 同款纪律）
  const own = Object.prototype.hasOwnProperty.call(OVERRIDES, tag) ? OVERRIDES[tag] : undefined
  const roles: Partial<Record<'run' | 'level' | 'value', string>> =
    own?.roles ?? lookupSymbol(tag)?.twin?.roles ?? {}
  const out: TwinRolePath[] = []
  for (const role of ROLE_ORDER) {
    const path = roles[role]
    if (path) out.push({ role, path, title: ROLE_TITLES[role] })
  }
  return out
}
