/**
 * 孪生语义表（宿主侧的行业语义注入点，@iotgit/hmi-core 0.16 `./twin` 契约）。
 *
 * 内核 `projectTwin` 不含任何具体图元知识：每张 2D 画面落到地面，靠的就是这里
 * `classifyTwin(item)` 对每个图元给出 symbol / area / link / skip 判定。
 * 判定表按 `src/symbols/groups.ts` 的分组组织：设备 / 管件 / 仪表给 TwinSymbolRule，
 * 区域框（ah-zone-frame）给 area，连线给 link，纯展示件给 skip（明知不投影、不进未投影清单），
 * **未知 tag 返回 null**（进投影报告的 unclassified 清单，不静默吞掉）。
 *
 * 模型键取内核内置集合（`hmi-core/src/twin/models.ts` 实证）：
 * pump / fan / motor / agitator / tank / instrument / valve:gate / valve:control /
 * valve:check / flow-meter / switch / generic（其余落 generic）。
 *
 * 宿主点位约定（孪生画面制作规则，roleFields 按 bind_attr 在 item.binds 里查点位）：
 *  - run   绑 `props.animation.val`（泵/风机/搅拌本来就是 switch 属性，2D 叶轮随之转动；
 *    电机/阀类没有该属性——SVG 图元忽略未知 props，绑上只喂 3D，不影响 2D 渲染）；
 *  - level 绑 `props.h.val`（罐/液位计现成属性，0–100%）；
 *  - value 绑 `props.text.val`（值牌路径，统一约定；仪表盘面 2D 读数走各自的
 *    props.value/flow/total，与本角色互不干扰）；
 *  - fault 不走 bind：由运行页把 `<devid>.__prio` 合成点位交给 `faultOf` 判定，
 *    所以本表没有 fault 角色。
 *
 * 孪生画面约定：设备图元的 `id` = devid（如 `dev_em1`），faultOf 靠
 * `${item.id}.__prio` 查告警。classify 本身不依赖该约定，仅注释备忘。
 *
 * extents 入参 w/d/h 是**已乘过 scale（米）的盒子尺寸**（inline 的 d 由投影取宽的一半）；
 * 下面的占地公式是本仓自写的占地表征，不搬内核验证工程的具体数值。
 */
import type { IDoneJson } from '@iotgit/hmi-core'
import { twinExtentsOf } from '@iotgit/hmi-core/twin'
import type { TwinClassify, TwinExtents, TwinSymbolRule } from '@iotgit/hmi-core/twin'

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
 * tag → 孪生规则。threshold 缺省 0.5、levelRange 缺省 [0,100] 是内核 projectTwin
 * 的兜底，这里对用到对应角色的条目显式写出，让表本身可读、可审计。
 */
const TWIN_RULES: Record<string, TwinSymbolRule> = {
  // ── 过程设备 ──
  'ah-pump': { model: 'pump', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  'ah-fan': { model: 'fan', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  'ah-agitator': { model: 'agitator', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  // 电机 2D 是 common_animations 整件旋转、没有 animation 开关属性——run 位仍按约定绑（见文件头）
  'ah-motor': { model: 'motor', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: elevation },
  'ah-tank': { model: 'tank', binding: 'level', roles: { level: LEVEL }, levelRange: [0, 100], extents: vessel },
  // 液位计：细罐当仪表读，模型键按"仪表=instrument"归类，液位角色照常
  'ah-level-gauge': { model: 'instrument', binding: 'level', roles: { level: LEVEL }, levelRange: [0, 100], extents: vessel },

  // ── 阀门管件（inline 骑管；阀类无 animation 属性，run 位绑上只喂 3D 状态灯）──
  'ah-gate-valve': { model: 'valve:gate', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: fitting },
  'ah-butterfly-valve': { model: 'valve:control', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: fitting },
  'ah-check-valve': { model: 'valve:check', orientation: 'inline', extents: fitting },
  'ah-ball-valve': { model: 'valve:control', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: fitting },
  'ah-safety-valve': { model: 'valve:control', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: fitting },
  'ah-solenoid-valve': { model: 'valve:control', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: fitting },
  // 流量计只报「有没有流」：读数大于阈值即运行，带动两端管线流动
  'ah-flow-meter': { model: 'flow-meter', orientation: 'inline', binding: 'state', roles: { run: RUN }, threshold: 0.5, extents: fitting },

  // ── 仪表计量（读数走 value 角色；盘面 2D 仍由各自 value/flow/total 属性驱动）──
  'ah-gauge-pressure': { model: 'instrument', binding: 'value', roles: { value: VALUE }, extents: (w) => standInstrument(w) },
  'ah-thermometer': { model: 'instrument', binding: 'value', roles: { value: VALUE }, extents: (w) => standInstrument(w) },
  'ah-water-meter': { model: 'instrument', binding: 'value', roles: { value: VALUE }, extents: (w) => standInstrument(w) },
  'ah-gas-meter': { model: 'instrument', binding: 'value', roles: { value: VALUE }, extents: (w) => standInstrument(w) },
  'ah-power-gauge': { model: 'instrument', binding: 'value', roles: { value: VALUE }, extents: (w) => standInstrument(w) },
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
 * 一个图元的角色路径（E1 的唯一数据源，不在面板里另建映射）。
 * §7-H 的顾虑（"临时真源"）不成立：这就是语义表本身；S2 把语义挪到图元定义旁边之后，
 * 只需要把这个函数的实现换成语义注册表查询，面板不动。
 *
 * 只看 run/level/value——fault 不走 bind（由运行页把 `<devid>.__prio` 合成点位交给 faultOf）。
 */
export function twinRolesOf(tag: string | null | undefined): TwinRolePath[] {
  const rule = tag ? TWIN_RULES[tag] : undefined
  const roles = rule?.roles ?? {}
  const out: TwinRolePath[] = []
  for (const role of ROLE_ORDER) {
    const path = roles[role]
    if (path) out.push({ role, path, title: ROLE_TITLES[role] })
  }
  return out
}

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
])

/** 只圈地的区域框：投影成 3D 地面平台，标题取 props.title（平面值 / { val } 描述符都兼容） */
const AREA_TAG = 'ah-zone-frame'

/** 存图 props 容忍两种形状：保存态平面值 / 仍是 { val } 描述符（同内核 project.ts 的 prop()） */
function flatProp(props: unknown, key: string): unknown {
  const v = (props as Record<string, unknown> | undefined | null)?.[key]
  return v && typeof v === 'object' && 'val' in v ? (v as { val: unknown }).val : v
}

/** 一个图元的孪生判定：设备/管件/仪表 → symbol，区域框 → area，sys-line → link，展示件 → skip，其余 → null */
export function classifyTwin(item: IDoneJson): TwinClassify | null | undefined {
  // 连线只认 type：内核对 sys-line 有专门链路（挂接边中点折线）
  if (item.type === 'sys-line') return { link: 'flow' }
  const tag = item.tag ?? ''
  if (tag === AREA_TAG) return { area: { title: String(flatProp(item.props, 'title') ?? '区域') } }
  const rule = TWIN_RULES[tag]
  if (rule) return { symbol: rule }
  if (tag.startsWith('ah-bi-') || DISPLAY_ONLY.has(tag)) return { skip: true }
  // 未知 tag：null 进未投影清单，不静默
  return null
}
