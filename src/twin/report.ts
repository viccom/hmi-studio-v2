/**
 * 编辑器版投影报告（E4）：把"为什么我的设备没进 3D"变成可操作的一句话。
 *
 * 内核的 `layout.skipped` 只有 `{ id, reason }`（K3 是可选项，不做）；宿主按 id 回查文档拿到 tag，
 * 再按原因给建议。报告出在编辑器 3D 窗格的「投影报告」页，运行页的浮层报告仍用内核文案。
 */
import type { IExportJson } from '@iotgit/hmi-core'
import type { TwinLayout, TwinSkipReason } from '@iotgit/hmi-core/twin'

export interface TwinReportRow {
  id: string
  reason: TwinSkipReason
  /** 图元的 tag（回查文档；查不到为空串） */
  tag: string
  /** 面向组态人员的行动建议 */
  text: string
}

export interface TwinReport {
  devices: number
  links: number
  areas: number
  rows: TwinReportRow[]
  /** 会挡住"报告零缺漏"的行数（hidden / override-hidden 是主动行为，不算缺漏） */
  blocking: number
}

const ADVICE: Record<TwinSkipReason, string> = {
  unclassified: '没有孪生语义：从左侧「过程设备 / 阀门管件 / 仪表计量」里换一个图元；展示件不影响 3D。',
  hidden: '图元被隐藏（2D 属性里的"隐藏"），3D 也不会画。',
  'override-hidden': '图元用「3D 属性」关掉了 3D（2D 仍在）。',
  'link-end-unbound': '连线端点没吸附：选中连线，把端点小圆点拖到设备边中点的吸附点上。',
  'link-end-missing': '连线端点吸附到了没投影的图元（展示件或已隐藏）——换一台设备，或改用「管线（进 3D）」。',
  degenerate: '连线不足两个点：删掉重画，或把端点拖到设备上。',
}

/** `ah-pipe` 是"名字最像管线、却永不进 3D"的图元（S4 已改名，指引里也写了），单独给一句更直白的话 */
const PIPE_ADVICE = '这条线只画在 2D（带流向箭头的装饰件）：要进 3D 请改用系统组件里的「管线（进 3D）」。'

function tagMap(doc: IExportJson): Map<string, string> {
  const out = new Map<string, string>()
  for (const it of doc.json ?? []) {
    const tag = (it as { tag?: unknown }).tag
    if (typeof tag === 'string') out.set(String((it as { id?: unknown }).id ?? ''), tag)
  }
  return out
}

export function twinReport(doc: IExportJson, layout: TwinLayout): TwinReport {
  const tags = tagMap(doc)
  const rows: TwinReportRow[] = []
  for (const s of layout.skipped) {
    const tag = tags.get(s.id) ?? ''
    const text = tag === 'ah-pipe' && s.reason !== 'hidden' && s.reason !== 'override-hidden'
      ? PIPE_ADVICE
      : ADVICE[s.reason]
    rows.push({ id: s.id, reason: s.reason, tag, text })
  }
  const blocking = rows.filter((r) => r.reason !== 'hidden' && r.reason !== 'override-hidden').length
  return { devices: layout.items.length, links: layout.links.length, areas: layout.areas.length, rows, blocking }
}
