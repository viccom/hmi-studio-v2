/**
 * 编辑器版投影报告（E4）：把"为什么我的设备没进 3D"变成可操作的一句话。
 *
 * 内核的 `layout.skipped` 只有 `{ id, reason }`（K3 是可选项，不做）；宿主按 id 回查文档拿到 tag，
 * 再按原因给建议。报告出在编辑器 3D 窗格的「投影报告」页，运行页的浮层报告仍用内核文案。
 */
import type { IExportJson } from '@iotgit/hmi-core'
import type { TwinLayout, TwinNoteCode, TwinSkipReason } from '@iotgit/hmi-core/twin'

/** 报告条目原因：内核的未投影原因 + K6 的提示原因（兜底 / 模型键未注册）+ 宿主的"只画 2D 的管线" */
export type TwinReportReason = TwinSkipReason | TwinNoteCode | 'pipe-2d'

export interface TwinReportRow {
  id: string
  reason: TwinReportReason
  /** 图元的 tag（回查文档；查不到为空串） */
  tag: string
  /** 面向组态人员的行动建议 */
  text: string
}

export interface TwinReportOptions {
  /**
   * 把"只画在 2D 的管线"（`ah-pipe`）也列进来（编辑器版报告用）。
   * 它是**显式 skip** 的合法 2D 画法——内核既不进 skipped 也不进 notes，运行页不该为它报警；
   * 但组态人员做孪生画面时最需要这一句"改用管线（进 3D）"。默认 false。
   */
  pipes2d?: boolean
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

/** K6 提示原因的建议文案：兜底项**已经投影**（灰盒），但这不是合格的设备形状 */
const NOTE_ADVICE: Record<TwinNoteCode, string> = {
  fallback: '没有孪生语义：已用兜底灰盒显示。请换用「过程设备 / 阀门管件 / 仪表计量」里的图元，或给图元写 twin 语义。',
  'model-missing': '模型键没有注册（拼写错误或插件版本漂移）：已落成兜底灰盒，请检查图元语义里的 model。',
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

/** 递归收集某个 tag 的图元 id（组合里的也要算——孪生画面里本就不该成组，但报告不能因此漏报） */
function idsOfTag(doc: IExportJson, tag: string): string[] {
  const out: string[] = []
  const walk = (items: unknown): void => {
    for (const raw of Array.isArray(items) ? items : []) {
      const it = raw as { id?: unknown; tag?: unknown; children?: unknown } | null
      if (!it || typeof it !== 'object') continue
      if (it.tag === tag && it.id !== undefined && it.id !== null) out.push(String(it.id))
      walk(it.children)
    }
  }
  walk(doc.json)
  return out
}

export function twinReport(doc: IExportJson, layout: TwinLayout, options: TwinReportOptions = {}): TwinReport {
  const tags = tagMap(doc)
  const rows: TwinReportRow[] = []
  for (const s of layout.skipped) {
    const tag = tags.get(s.id) ?? ''
    const text = tag === 'ah-pipe' && s.reason !== 'hidden' && s.reason !== 'override-hidden'
      ? PIPE_ADVICE
      : ADVICE[s.reason]
    rows.push({ id: s.id, reason: s.reason, tag, text })
  }
  // K6：兜底 / 模型键未注册的提示也进报告（这些图元已投影，不是"未投影"）
  for (const n of layout.notes ?? []) {
    rows.push({ id: n.id, reason: n.code, tag: tags.get(n.id) ?? '', text: NOTE_ADVICE[n.code] })
  }
  // 编辑器版：只画在 2D 的管线单列（它是显式 skip，上面两条通道都到不了它）
  if (options.pipes2d) {
    for (const id of idsOfTag(doc, 'ah-pipe')) rows.push({ id, reason: 'pipe-2d', tag: 'ah-pipe', text: PIPE_ADVICE })
  }
  const blocking = rows.filter((r) => r.reason !== 'hidden' && r.reason !== 'override-hidden').length
  return { devices: layout.items.length, links: layout.links.length, areas: layout.areas.length, rows, blocking }
}
