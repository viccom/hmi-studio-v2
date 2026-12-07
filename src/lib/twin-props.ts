/**
 * 编辑器 3D 属性页的"表单 ↔ 图元 twin3d 覆写"纯逻辑（E2）。
 *
 * 分工（方案 §3.3 E2）：
 * - 内核 `twinOverrideErrors` 只校验**形状**（有限数 / 非空串 / 枚举），不限幅；
 * - 宿主 UI 守自己的界：`offset` ±1 m（它同时挪动挂接点与铭牌锚点）、`yawDeg` ±180°
 *   （**不能限 ±45°**：twin-demo 自己的两台泵就是 180°，§8-7）；
 * - `extents` / `model` 不给 UI（前者会让 2D 盒子与 3D 占地两套尺寸并存，后者属于图元语义）。
 */
import { twinOverrideErrors } from '@iotgit/hmi-core/twin'
import type { TwinItemOverride, TwinOrientation } from '@iotgit/hmi-core/twin'

export interface TwinOverrideDraft {
  label: string
  orientation: TwinOrientation | ''
  yawDeg: number
  offsetX: number
  offsetZ: number
  hidden: boolean
}

export const OFFSET_LIMIT_M = 1
export const YAW_LIMIT_DEG = 180

export const EMPTY_DRAFT: TwinOverrideDraft = {
  label: '', orientation: '', yawDeg: 0, offsetX: 0, offsetZ: 0, hidden: false,
}

/** 图元当前的 twin3d（宽松读取：文档可能来自别处）→ 表单初值 */
export function draftOf(override: unknown): TwinOverrideDraft {
  const o = (override && typeof override === 'object' ? override : {}) as TwinItemOverride
  const offset = (o.offset && typeof o.offset === 'object' ? o.offset : {}) as { x?: unknown; z?: unknown }
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const orientation = o.orientation === 'elevation' || o.orientation === 'plan' || o.orientation === 'inline' ? o.orientation : ''
  return {
    label: typeof o.label === 'string' ? o.label : '',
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
  if (draft.orientation) out.orientation = draft.orientation
  if (draft.yawDeg) out.yawDeg = draft.yawDeg
  const x = draft.offsetX || 0
  const z = draft.offsetZ || 0
  if (x || z) out.offset = { ...(x ? { x } : {}), ...(z ? { z } : {}) }
  if (draft.hidden) out.hidden = true
  return Object.keys(out).length ? out : undefined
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
  if (override.orientation) out.push('朝向决定 2D 盒子高读到 3D 的哪一维（同时改模型本体与挂接面）')
  if (override.offset) out.push('平移会同时挪动挂接点与铭牌锚点：管线端点会跟着走')
  if (override.hidden) out.push('只在 3D 隐藏，2D 仍显示')
  return out
}
