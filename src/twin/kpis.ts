/**
 * 孪生 KPI 条取数（宿主侧，纯函数）：从画面文档里挑「有真实点位绑定的读数图元」，
 * 交给 MtTwinViewer 的 kpis 渲染成右上角 KPI 卡；**2D 面板的浮层读同一份结果**，
 * 两侧 KPI 完全同源（R51）。
 *
 * 取值口径与 2D 运行页的直写面一致：`ah-digital-display` 读 `props.value.val`、
 * 内置文本值牌读 `props.text.val`——两者都是 BindPanel「选中点位 → 绑定属性」的常用目标。
 * 模板/宿主合成点（`@dev.*`、`__sys.*`）不是可订阅 field，排除。
 */
import type { IExportJson } from '@iotgit/hmi-core'
import type { TwinKpi } from '@iotgit/hmi-core/twin'

interface PelBind {
  bind_id?: string
  bind_attr?: string
}

interface PelLite {
  id?: string
  title?: string
  tag?: string
  props?: Record<string, unknown>
  binds?: PelBind[]
  children?: PelLite[]
}

/** 存图 props 容忍平面值 / { val } 描述符两种形状 */
function flatProp(props: unknown, key: string): unknown {
  const v = (props as Record<string, unknown> | undefined | null)?.[key]
  return v && typeof v === 'object' && 'val' in v ? (v as { val: unknown }).val : v
}

const realBind = (attr: string) => (b: { bind_id?: string; bind_attr?: string }): b is { bind_id: string } =>
  b.bind_attr === attr && typeof b.bind_id === 'string' && b.bind_id.includes('.') && !b.bind_id.startsWith('@')

/** 点位 → 中文标签/单位（宿主行业词表；2D 浮层与 3D KPI 卡共用同一份） */
export interface KpiLabel { label?: string; unit?: string }
export type KpiLabelOf = (field: string) => KpiLabel | undefined

export function pickTwinKpis(doc: IExportJson | undefined, labelOf?: KpiLabelOf, max = 4): TwinKpi[] {
  if (!doc) return []
  const out: TwinKpi[] = []
  const meta = (field: string, fallback: string): Required<KpiLabel> => {
    const m = labelOf?.(field)
    return { label: m?.label ?? fallback, unit: m?.unit ?? '' }
  }
  const walk = (pels: unknown[]): void => {
    for (const p of pels) {
      if (out.length >= max) return
      if (!p || typeof p !== 'object') continue
      const it = p as PelLite
      if (it.tag === 'ah-digital-display' || it.tag === 'ah-kpi-card') {
        const b = (it.binds ?? []).find(realBind('props.value.val'))
        if (b) {
          const fallback = String(flatProp(it.props, 'label') || it.title || '读数')
          const unit = String(flatProp(it.props, 'unit') ?? '').trim()
          const m = meta(b.bind_id, fallback)
          out.push({ id: it.id ?? b.bind_id, label: m.label, unit: unit || m.unit, field: b.bind_id })
        }
      } else if (it.tag === 'text-vue') {
        const b = (it.binds ?? []).find(realBind('props.text.val'))
        if (b) {
          const fallback = b.bind_id.split('.')[1] ?? it.title ?? '读数'
          out.push({ id: it.id ?? b.bind_id, ...meta(b.bind_id, fallback), field: b.bind_id })
        }
      }
      if (it.children) walk(it.children)
    }
  }
  walk(Array.isArray(doc.json) ? doc.json : [])
  return out.slice(0, max)
}
