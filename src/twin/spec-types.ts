/**
 * 参数化 3D 模型的 spec（v1，2026-12-08 方案 §5）。
 *
 * 这是「② 模型构造器（函数）」的数据化：用户在设计器里搭几个基本体 + 挂行为，
 * 存成本结构，编译期由 `specToBuilder` 变回构造器注册进内核注册表。
 *
 * 三个硬约定（改了会与内核/管线脱开）：
 * - 模型键 = `spec:<id>`（`spec:` 前缀必需：注册表优先于内置键，裸 `pump` 会遮蔽内置泵）；
 * - 几何按 `ref` 尺寸搭，编译时整体**均匀**缩放（三轴同比，不拉伸）；
 * - `orientation=inline` 的管件守内核约定：`s = min(w,d)×lengthFactor`，法兰在 `±s×flangeAt`，
 *   管高 `PIPE_Y`、管径 `PIPE_R`——管线端点就贴这两片法兰。
 */

export const SPEC_VERSION = 1 as const
export const SPEC_KEY_PREFIX = 'spec:'
/** 单模型部件上限（网格预算：1000 台场景实测 17 网格/台为基准） */
export const MAX_PARTS = 60

export type SpecOrientation = 'elevation' | 'plan' | 'inline'
export type SpecAxis = 'x' | 'y' | 'z'

export const SPEC_SHAPES = ['box', 'cylinder', 'sphere', 'cone', 'torus', 'pipe', 'flange'] as const
export type SpecShape = (typeof SPEC_SHAPES)[number]

/** 对齐内核 `MAT` 的本体材质（灯/液位不是材质，是行为） */
export const SPEC_MATERIALS = [
  'steel', 'steelDark', 'paint', 'paintDark', 'motor',
  'concrete', 'concreteLight', 'rubber', 'yellow', 'copper', 'shell',
] as const
export type SpecMaterial = (typeof SPEC_MATERIALS)[number]

export const SPEC_BEHAVIOR_TYPES = ['state-rotate', 'state-slide', 'lamp', 'level-fill'] as const

/** `size` 按 shape 取形态（§5.2）：box 给三元组，其余给对象 */
export interface SpecPartSize {
  /** cylinder / pipe：r,h；sphere：r；cone：r0,r1,h；torus：R,r；flange：r */
  r?: number
  h?: number
  r0?: number
  r1?: number
  R?: number
  segs?: number
  /** 圆柱/管段的轴向（box 不用）；缺省 y */
  axis?: SpecAxis
}

export type SpecSize = [number, number, number] | SpecPartSize

export interface SpecPart {
  /** 部件 id（spec 内唯一；行为 / parent 按它引用） */
  id: string
  shape: SpecShape
  size: SpecSize
  /** 相对父件的位置（米，spec 参考尺度） */
  pos: [number, number, number]
  /** 欧拉角（弧度），缺省 0 */
  rot?: [number, number, number]
  mat: SpecMaterial
  /** 父件 id（缺省挂根）；父件旋转会带着子件走 */
  parent?: string
}

export type SpecBehavior =
  | { part: string; type: 'state-rotate'; axis: SpecAxis; closed: number; open: number; ease?: number }
  | { part: string; type: 'state-slide'; axis: SpecAxis; closed: number; open: number; ease?: number }
  | { part: string; type: 'lamp'; colorOn: string; colorOff?: string; intensityOn?: number }
  | { part: string; type: 'level-fill'; range?: [number, number] }

export interface SpecRef {
  w: number
  h: number
  d: number
}

export interface SpecInlineAnchor {
  /** 沿管长度占 min(w,d) 的比例（内核约定 0.85） */
  lengthFactor: number
  /** 法兰位置占 s 的比例（内核约定 0.22） */
  flangeAt: number
}

export interface SpecAnchor {
  inline?: SpecInlineAnchor
}

export interface TwinModelSpec {
  version: typeof SPEC_VERSION
  /** 模型键 = `spec:` + id */
  id: string
  name: string
  orientation: SpecOrientation
  /** 参考尺寸（米）：spec 按它搭 */
  ref: SpecRef
  parts: SpecPart[]
  behaviors?: SpecBehavior[]
  /** 仅 orientation=inline 必填 */
  anchor?: SpecAnchor
  /** 本机资产的最后写入时间（列表排序用；导出时可不带） */
  updatedAt?: number
}

/** 模型键 */
export function specKey(id: string): string {
  return SPEC_KEY_PREFIX + id
}

/** 从模型键反查 spec id；不是 spec: 键返回 null */
export function specIdOf(key: string | null | undefined): string | null {
  if (!key || !key.startsWith(SPEC_KEY_PREFIX)) return null
  return key.slice(SPEC_KEY_PREFIX.length)
}

/** 合法 id：小写字母/数字/连字符（键里不能有冒号、空格、大写） */
export const SPEC_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/

/** 新建 id：名字 slug + 4 位随机 */
export function newSpecId(name: string): string {
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'model'
  const rand = Math.random().toString(36).slice(2, 6)
  return `${slug}-${rand}`
}
