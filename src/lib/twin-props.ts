/**
 * 编辑器 3D 属性页的"表单 ↔ 图元 twin3d 覆写"纯逻辑（E2）。
 *
 * 分工（方案 §3.3 E2）：
 * - 内核 `twinOverrideErrors` 只校验**形状**（有限数 / 非空串 / 枚举），不限幅；
 * - 宿主 UI 守自己的界：`offset` ±1 m（它同时挪动挂接点与铭牌锚点）、`yawDeg` ±180°
 *   （**不能限 ±45°**：twin-demo 自己的两台泵就是 180°，§8-7）；
 * - `extents` 不给 UI（会让 2D 盒子与 3D 占地两套尺寸并存）；
 * - `model` **给 UI**（2026-12-08 用户要求"让人类用户能自建 3D 模型"）：单实例换模型键，
 *   是三条人工路径里的第一条（另两条：导入 GLB 资产 → `glb:` 键；外部工具产 GLB 再导入）。
 */
import { twinOverrideErrors } from '@iotgit/hmi-core/twin'
import type { TwinItemOverride, TwinOrientation, TwinTransformDelta } from '@iotgit/hmi-core/twin'

/**
 * 朝向的"默认"用非空哨兵 `inherit`：el-select 把空串当成"没有值"（显示占位符——实测是英文
 * "Select"），用户看不出当前是默认；哨兵让下拉有一个可见的选中项，写回时再丢掉。
 */
export type TwinOrientationDraft = TwinOrientation | 'inherit'

export interface TwinOverrideDraft {
  label: string
  /** 3D 模型键；`inherit` 哨兵 = 跟随图元语义（不写覆写）——空串会被 el-select 当成"无值"显示英文 Select */
  model: string
  orientation: TwinOrientationDraft
  yawDeg: number
  offsetX: number
  offsetZ: number
  hidden: boolean
}

export const OFFSET_LIMIT_M = 1
export const YAW_LIMIT_DEG = 180

/** 平移写回精度（米）：射线给的增量是浮点，按毫米取整，免得文档里躺着一串 0.30000000000000004 */
const OFFSET_PRECISION = 1000

export const EMPTY_DRAFT: TwinOverrideDraft = {
  label: '', model: 'inherit', orientation: 'inherit', yawDeg: 0, offsetX: 0, offsetZ: 0, hidden: false,
}

/** 本页拥有写回权的键；`extents` 不在其中——它是占地（改 2D 的框才是正解），本页只保留、不编辑 */
export const UI_OWNED_KEYS: ReadonlyArray<keyof TwinItemOverride> = ['label', 'model', 'orientation', 'yawDeg', 'offset', 'hidden']

/** 图元当前的 twin3d（宽松读取：文档可能来自别处）→ 表单初值 */
export function draftOf(override: unknown): TwinOverrideDraft {
  const o = (override && typeof override === 'object' ? override : {}) as TwinItemOverride
  const offset = (o.offset && typeof o.offset === 'object' ? o.offset : {}) as { x?: unknown; z?: unknown }
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const orientation: TwinOrientationDraft =
    o.orientation === 'elevation' || o.orientation === 'plan' || o.orientation === 'inline' ? o.orientation : 'inherit'
  return {
    label: typeof o.label === 'string' ? o.label : '',
    model: typeof o.model === 'string' && o.model ? o.model : 'inherit',
    orientation,
    yawDeg: num(o.yawDeg),
    offsetX: num(offset.x),
    offsetZ: num(offset.z),
    hidden: o.hidden === true,
  }
}

/**
 * 表单 → 覆写对象。空/零值不写（覆写只存"与投影默认值的差异"）；
 * 什么都不剩时返回 `undefined`（调用方据此删掉图元顶层 `twin3d`）。
 */
export function buildOverride(draft: TwinOverrideDraft): TwinItemOverride | undefined {
  const out: TwinItemOverride = {}
  if (draft.label.trim()) out.label = draft.label.trim()
  if (draft.model && draft.model !== 'inherit') out.model = draft.model.trim()
  if (draft.orientation && draft.orientation !== 'inherit') out.orientation = draft.orientation
  if (draft.yawDeg) out.yawDeg = draft.yawDeg
  const x = draft.offsetX || 0
  const z = draft.offsetZ || 0
  if (x || z) out.offset = { ...(x ? { x } : {}), ...(z ? { z } : {}) }
  if (draft.hidden) out.hidden = true
  return Object.keys(out).length ? out : undefined
}

/**
 * 表单 → 写回文档的 `twin3d`（深度审查补正）。
 *
 * 规则：**UI 拥有的键以表单为准，其余键原样保留**。文档里可能已有 `model` / `extents` 覆写
 * （文档作者 / 导入文件写的；本页按方案不编辑它们）——只写 `buildOverride(draft)` 会把它们整段删掉，
 * 模型键一丢就直接掉回 generic 灰盒。什么都剩不下时返回 `undefined`（调用方据此删掉图元顶层的 `twin3d`）。
 */
export function mergeTwinOverride(prev: unknown, draft: TwinOverrideDraft): TwinItemOverride | undefined {
  const base: TwinItemOverride = prev && typeof prev === 'object' && !Array.isArray(prev) ? { ...(prev as TwinItemOverride) } : {}
  for (const key of UI_OWNED_KEYS) delete base[key]
  Object.assign(base, buildOverride(draft) ?? {})
  return Object.keys(base).length ? base : undefined
}

/** 文档里已有、但本页不编辑的覆写键（面板据此提示"还有模型 / 占地覆写，本页不会动它们"） */
export function foreignOverrideKeys(prev: unknown): string[] {
  if (!prev || typeof prev !== 'object' || Array.isArray(prev)) return []
  return Object.keys(prev).filter((key) => !(UI_OWNED_KEYS as readonly string[]).includes(key))
}

/** 一次 3D 拖拽的位姿增量：直接用内核 `MtTwinViewer` 的 `transform` 事件载荷类型（R57），
 *  这里只做别名再导出——事件形状由内核定义，宿主不复制第二份定义 */
export type { TwinTransformDelta }

/** 限幅（含非有限数兜底为 0）：拖出量程就停在边界上——文档回推后设备会落回该位置，是可见的反馈 */
function clamp(v: number, limit: number): number {
  if (!Number.isFinite(v)) return 0
  return Math.max(-limit, Math.min(limit, v))
}

/** 按精度取整（默认毫米）：射线增量是浮点，不取整会在文档里留下 0.30000000000000004 这种噪音 */
function round(v: number, precision = OFFSET_PRECISION): number {
  const r = Math.round(v * precision) / precision
  return Object.is(r, -0) ? 0 : r
}

/**
 * 把一次拖拽的增量加到图元已有的 `twin3d` 覆写上（R57 的写回核心，纯函数）。
 *
 * 为什么是「加」而不是「赋值」：内核给的增量相对**本次手势开始前**的投影结果，而设备的绝对
 * 位置 = 2D 盒子投影 + 当前覆写，只有宿主读得到当前覆写是多少。连续拖两次要能累加，
 * 第二次不能把第一次抹掉。
 *
 * 规则：
 * - `offset` / `yawDeg` 逐分量累加后按宿主量程限幅（±1 m / ±180°），平移取整到毫米；
 * - 归零的分量删键，两个分量都零就删掉整个 `offset`（回到 2D 原位时不留覆写）；
 * - **其余键（`model` / `extents` / `label` / `hidden` / `orientation`）原样保留**——拖拽只改位姿；
 * - 全部抵消时返回 `undefined`（调用方据此删掉图元顶层的 `twin3d`）。
 *
 * 不做"回到生成序即删键"的完整 prune：那需要传投影基线，而拖拽改的恰恰是基线之外的
 * 相对量（offset / yaw 的基线恒为 0），逐值判零就是正确的 prune。
 */
export function applyTransformDelta(prev: unknown, delta: TwinTransformDelta): TwinItemOverride | undefined {
  const base: TwinItemOverride =
    prev && typeof prev === 'object' && !Array.isArray(prev) ? { ...(prev as TwinItemOverride) } : {}
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

  const prevOffset = prev && typeof prev === 'object' && !Array.isArray(prev)
    ? ((prev as TwinItemOverride).offset ?? {})
    : {}
  const x = round(clamp(num(prevOffset.x) + delta.offsetX, OFFSET_LIMIT_M))
  const z = round(clamp(num(prevOffset.z) + delta.offsetZ, OFFSET_LIMIT_M))
  if (x || z) base.offset = { ...(x ? { x } : {}), ...(z ? { z } : {}) }
  else delete base.offset

  const yaw = clamp(num(base.yawDeg) + delta.yawDeg, YAW_LIMIT_DEG)
  if (yaw) base.yawDeg = yaw
  else delete base.yawDeg

  return Object.keys(base).length ? base : undefined
}

/**
 * 校验（内核形状校验 + 宿主量程）。返回人类可读的问题清单；空 = 可以写回。
 * 注意：先跑宿主量程（说人话），再跑内核形状（兜底）。
 */
export function validateOverride(override: TwinItemOverride | undefined): string[] {
  if (!override) return []
  const problems: string[] = []
  const yaw = override.yawDeg ?? 0
  if (Math.abs(yaw) > YAW_LIMIT_DEG) problems.push(`偏航超出 ±${YAW_LIMIT_DEG}°`)
  const offset = override.offset ?? {}
  for (const axis of ['x', 'z'] as const) {
    const v = offset[axis] ?? 0
    if (Math.abs(v) > OFFSET_LIMIT_M) problems.push(`平移 ${axis} 超出 ±${OFFSET_LIMIT_M} m`)
  }
  // 内核形状校验（它只校验形状、不限幅——量程是本模块的职责）
  for (const e of twinOverrideErrors(override)) problems.push(e)
  return problems
}

/** 这个覆写会不会影响 2D / 挂接点（面板据此给提示） */
export function overrideWarnings(override: TwinItemOverride | undefined): string[] {
  if (!override) return []
  const out: string[] = []
  if (override.model) out.push(`本图元实例改用模型键 ${override.model}（只影响这一台；图元语义与其他画面不变）`)
  if (override.orientation) out.push('朝向决定 2D 盒子高读到 3D 的哪一维（同时改模型本体与挂接面）')
  if (override.offset) out.push('平移会同时挪动挂接点与铭牌锚点：管线端点会跟着走')
  if (override.hidden) out.push('只在 3D 隐藏，2D 仍显示')
  return out
}
