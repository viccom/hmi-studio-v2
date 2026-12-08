/**
 * spec 校验（2026-12-08 方案 §5.5）：保存前跑；**错误**拦保存，**警告**放行但逐条显示。
 *
 * 原则：
 * - 错误 = 渲染会破 / 行为会静默不动 / 场景图会崩（退化几何、悬空引用、成环、inline 缺锚点）；
 * - 警告 = 合法但可能不是本意（新键与已有键同形、ref 与部件包围盒偏差大导致缩放失真）。
 *
 * 本模块不写 UI：返回中文条目，设计器逐条渲染。
 */
import { specFingerprint, specPartBounds } from './spec-models'
import {
  MAX_PARTS, SPEC_BEHAVIOR_TYPES, SPEC_ID_RE, type SpecBehavior, type SpecPart, type SpecPartSize, type TwinModelSpec,
} from './spec-types'

export interface SpecValidation {
  errors: string[]
  warnings: string[]
}

const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const sizeObj = (size: SpecPartSize | [number, number, number]): SpecPartSize =>
  (Array.isArray(size) ? {} : size) as SpecPartSize

const pos3 = (v: unknown): boolean => Array.isArray(v) && v.length === 3 && v.every(isFiniteNum)

/** 退化几何：每维必须 > 0（0/负数/NaN 会渲染成破面） */
function sizeErrors(part: SpecPart): string[] {
  const errs: string[] = []
  const o = sizeObj(part.size)
  const need = (label: string, v: unknown): void => {
    if (!isFiniteNum(v) || v <= 0) errs.push(`部件「${part.id}」的 ${label} 必须是大于 0 的数（现在是 ${String(v)}）`)
  }
  switch (part.shape) {
    case 'box': {
      const s = part.size
      if (!Array.isArray(s) || s.length !== 3) {
        errs.push(`部件「${part.id}」是 box，size 必须是 [x,y,z] 三元组`)
      } else {
        need('x 尺寸', s[0]); need('y 尺寸', s[1]); need('z 尺寸', s[2])
      }
      break
    }
    case 'cylinder':
    case 'pipe':
      need('半径 r', o.r); need('高 h', o.h)
      break
    case 'sphere':
      need('半径 r', o.r)
      break
    case 'cone':
      need('底半径 r0', o.r0); need('顶半径 r1', o.r1); need('高 h', o.h)
      break
    case 'torus':
      need('环半径 R', o.R); need('管半径 r', o.r)
      break
    case 'flange':
      need('半径 r', o.r)
      break
  }
  if (!pos3(part.pos)) errs.push(`部件「${part.id}」的 pos 必须是 3 个有限数`)
  if (part.rot !== undefined && !pos3(part.rot)) errs.push(`部件「${part.id}」的 rot 必须是 3 个有限数`)
  return errs
}

function behaviorErrors(b: SpecBehavior, ids: Set<string>): string[] {
  const errs: string[] = []
  if (!SPEC_BEHAVIOR_TYPES.includes(b.type)) errs.push(`行为类型「${String(b.type)}」不合法（只支持 4 种）`)
  if (!ids.has(b.part)) errs.push(`行为引用的部件「${b.part}」不存在（悬空行为 = 静默不动）`)
  if (b.type === 'state-rotate' || b.type === 'state-slide') {
    if (!['x', 'y', 'z'].includes(b.axis)) errs.push(`行为「${b.part}」的 axis 必须是 x/y/z`)
    if (!isFiniteNum(b.closed) || !isFiniteNum(b.open)) errs.push(`行为「${b.part}」的 closed/open 必须是有限数`)
  }
  if (b.type === 'lamp' && (typeof b.colorOn !== 'string' || !b.colorOn)) {
    errs.push(`灯行为「${b.part}」必须给 colorOn`)
  }
  return errs
}

/** parent 引用必须存在且不成环 */
function parentErrors(parts: SpecPart[]): string[] {
  const errs: string[] = []
  const byId = new Map(parts.map((p) => [p.id, p]))
  for (const p of parts) {
    if (p.parent === undefined) continue
    if (!byId.has(p.parent)) {
      errs.push(`部件「${p.id}」的父件「${p.parent}」不存在`)
      continue
    }
    const seen = new Set<string>([p.id])
    let cur: SpecPart | undefined = p
    while (cur?.parent) {
      if (seen.has(cur.parent)) {
        errs.push(`部件「${p.id}」的父件链成环（${[...seen, cur.parent].join(' → ')}）`)
        break
      }
      seen.add(cur.parent)
      cur = byId.get(cur.parent)
    }
  }
  return errs
}

/**
 * 校验一个 spec。`others` 传其余已存模型（用于「同形」警告）；同 id 自动排除。
 */
export function validateSpec(spec: TwinModelSpec, others: TwinModelSpec[] = []): SpecValidation {
  const errors: string[] = []
  const warnings: string[] = []

  // 身份与参考尺寸（保存/注册的前置条件）
  if (!SPEC_ID_RE.test(spec.id)) errors.push('模型 id 只能用小写字母/数字/连字符（模型键是 spec:<id>）')
  if (!spec.name || !spec.name.trim()) errors.push('模型名不能为空')
  const ref = spec.ref
  if (!ref || !isFiniteNum(ref.w) || !isFiniteNum(ref.h) || !isFiniteNum(ref.d) || ref.w <= 0 || ref.h <= 0 || ref.d <= 0) {
    errors.push('参考尺寸 ref 的 w/h/d 必须都是大于 0 的数')
  }

  // 部件
  if (!Array.isArray(spec.parts) || spec.parts.length === 0) {
    errors.push('至少要有一个部件')
  } else {
    if (spec.parts.length > MAX_PARTS) errors.push(`部件数 ${spec.parts.length} 超过上限 ${MAX_PARTS}（网格预算）`)
    const seen = new Set<string>()
    for (const p of spec.parts) {
      if (!p || typeof p.id !== 'string' || !p.id) {
        errors.push('有部件缺 id')
        continue
      }
      if (seen.has(p.id)) errors.push(`部件 id「${p.id}」重复`)
      seen.add(p.id)
      errors.push(...sizeErrors(p))
    }
    // 行为
    const ids = new Set(spec.parts.map((p) => p.id))
    for (const b of spec.behaviors ?? []) errors.push(...behaviorErrors(b, ids))
    // 父件
    errors.push(...parentErrors(spec.parts))
  }

  // inline 必须有锚点（否则管线端点贴不上，2026-12-07 踩过）
  if (spec.orientation === 'inline') {
    const a = spec.anchor?.inline
    const lf = a?.lengthFactor
    const fa = a?.flangeAt
    if (!a || !isFiniteNum(lf) || lf <= 0 || lf > 1 || !isFiniteNum(fa) || fa <= 0 || fa >= 0.5) {
      errors.push('inline 模型必须给锚点：lengthFactor ∈ (0,1]、flangeAt ∈ (0,0.5)')
    }
  }

  // 警告 1：与已有模型几何同形（同形仅行为不同是合法变体，只提示）
  if (!errors.length) {
    try {
      const fp = specFingerprint(spec)
      for (const other of others) {
        if (other.id === spec.id) continue
        if (specFingerprint(other) === fp) {
          warnings.push(`与模型「${other.name}」几何完全相同（只差行为/材质时是合法变体，确认不是重复造）`)
          break
        }
      }
    } catch {
      // 编译失败已由上面结构校验覆盖，这里不追加噪音
    }
  }

  // 警告 2：ref 与实际包围盒偏差 >10%（会导致整体缩放失真）；inline 的 ref 指沿管长度，不参与比对
  if (!errors.length && spec.orientation !== 'inline' && ref && isFiniteNum(ref.w) && isFiniteNum(ref.h) && isFiniteNum(ref.d)) {
    try {
      const b = specPartBounds(spec)
      const dev = (a: number, r: number): number => Math.abs(a - r) / Math.max(1e-6, r)
      if (dev(b.w, ref.w) > 0.1 || dev(b.h, ref.h) > 0.1 || dev(b.d, ref.d) > 0.1) {
        warnings.push(
          `参考尺寸 ref（${ref.w}×${ref.h}×${ref.d}）与部件实际包围盒（${b.w.toFixed(2)}×${b.h.toFixed(2)}×${b.d.toFixed(2)}）偏差超过 10%——` +
          '挂到图元上会整体缩放失真，建议更新 ref',
        )
      }
    } catch {
      // 同上
    }
  }

  return { errors, warnings }
}
