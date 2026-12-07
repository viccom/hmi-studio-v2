/**
 * 绑定面板的属性下拉计算（E1 的纯逻辑层）。
 *
 * 规则（方案 §3.3 E1 + §3.1 "S1 为什么这样定"）：
 *  - 下拉 = 图元已有属性 ∪ 该图元的孪生角色路径（`twinRolesOf(tag)`）；
 *  - 角色路径即使图元没有对应属性也列出（`only3d = true`，面板标"仅 3D、不影响 2D"）——
 *    运行时的 `writePath` 按需创建路径，2D 渲染忽略未知属性；
 *  - 同一条路径既是已有属性又是角色时**合并成一条**并带上角色徽标（罐的 `h`、泵的 `animation`）；
 *  - 默认选中角色项（运行位优先）；非设备图元保持旧行为（fill → text → 首个），不改老用户的习惯；
 *  - 颜色属性单独标出来：`applyPoint` 把点位原值直写，布尔/数值点位不加成对触发器时 2D 会变色/变黑。
 */
import type { IDoneJson } from '@iotgit/hmi-core'
import { twinRolesOf } from '../twin/classify'

export interface BindPropOption {
  /** 属性路径（props.<key>.val）：绑定事实的 bind_attr */
  path: string
  /** 属性键（props 的顶层键） */
  key: string
  /** 下拉主文案：已有属性用属性标题，仅角色路径用角色标题 */
  title: string
  role?: 'run' | 'level' | 'value'
  /** 角色徽标文案（3D 运行位 / 3D 液位 / 3D 读数） */
  roleTitle?: string
  /** 图元没有这个属性——只喂 3D，2D 不受影响 */
  only3d: boolean
  /** 这是颜色属性：点位原值会直写，布尔/数值点位需要成对触发器 */
  colorWrite: boolean
}

interface PropDescriptor {
  title?: unknown
  type?: unknown
}

function descriptors(item: IDoneJson): Record<string, PropDescriptor> {
  const p = item.props as Record<string, PropDescriptor> | undefined
  return p ?? {}
}

/** 图元已有属性 ∪ 角色路径（按 path 去重，角色信息合并到已有属性上） */
export function bindOptionsFor(item: IDoneJson): BindPropOption[] {
  const props = descriptors(item)
  const out: BindPropOption[] = []
  for (const key of Object.keys(props)) {
    const d = props[key] ?? {}
    out.push({
      path: `props.${key}.val`,
      key,
      title: typeof d.title === 'string' ? d.title : key,
      only3d: false,
      colorWrite: d.type === 'color',
    })
  }
  for (const r of twinRolesOf(item.tag)) {
    const existing = out.find((o) => o.path === r.path)
    if (existing) {
      existing.role = r.role
      existing.roleTitle = r.title
      continue
    }
    out.push({
      path: r.path,
      key: r.path.slice('props.'.length, -'.val'.length),
      title: r.title,
      role: r.role,
      roleTitle: r.title,
      only3d: true,
      colorWrite: false,
    })
  }
  return out
}

/** 默认选中：角色项优先（运行位→液位→读数）；否则旧行为 fill → text → 首个 */
export function guessBindPath(item: IDoneJson): string {
  const opts = bindOptionsFor(item)
  const role = opts.find((o) => o.role)
  if (role) return role.path
  const keys = opts.map((o) => o.key)
  if (keys.includes('fill')) return 'props.fill.val'
  if (keys.includes('text')) return 'props.text.val'
  return opts[0]?.path ?? ''
}

/** 选中的路径是不是颜色属性（面板据此给"会直写原值"的提醒） */
export function isColorWrite(item: IDoneJson, path: string): boolean {
  const key = path.slice('props.'.length, -'.val'.length)
  const d = descriptors(item)[key]
  return d?.type === 'color'
}
