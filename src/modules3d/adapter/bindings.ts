/**
 * 宿主 3D 绑定/告警胶水（审查 B 类 P1 瘦身，2026-12-03）。
 *
 * 绑定求值（`evalPointToBindings`）、落地（`applyBindingEffect`）与订阅字段推导
 * （`boundFieldsOf`/`boundDevsOf`）全部来自内核 `@iotgit/hmi-core/3d`，本仓不再维护第二份。
 * 本文件只保留**宿主语义**：
 *   - 5 档告警优先级色板 `prioToColor`（灰/P1 红/P2 橙/P3 黄/P4 蓝，与 2D `modules3d/geometry` 同源——
 *     不等价于内核 3 色默认 `prioToHighlightHex`，不能替换）
 *   - `applyAlarms`（按宿主告警色板调 HighlightManager）
 *   - `applyPointToBindings`（按 SceneManager 实例保活已建 label 集合，调内核求值+落地）
 */
import {
  applyBindingEffect,
  evalPointToBindings,
  type SceneDoc,
  type ViewerSceneManagerLike,
} from '@iotgit/hmi-core/3d'

/** 告警优先级 → 颜色（5 档宿主色板：0 正常灰 / 1 P1 红 / 2 P2 橙 / 3 P3 黄 / 4 P4 蓝） */
const PRIO_COLORS = [0x6b8299, 0xff3b4e, 0xff8c2a, 0xffd23f, 0x3d9dff] as const

export function prioToColor(prio: number): number {
  const i = Math.max(0, Math.min(PRIO_COLORS.length - 1, Math.round(Number.isFinite(prio) ? prio : 0)))
  return PRIO_COLORS[i]
}

/** 宿主运行页需要的 SceneManager 面 = 内核落地最小面 + 告警高亮管理器 */
export interface RuntimeSceneManager extends ViewerSceneManagerLike {
  highlightManager?: {
    enable(obj: unknown, opts?: Record<string, unknown>): boolean
    disable(obj: unknown): boolean
  }
}

/** 按 SceneManager 实例保活已创建的 label id：首次 createLabel，后续走 updateLabel（随 sm 销毁 GC） */
const labelsBySm = new WeakMap<object, Set<string>>()
function createdLabelsOf(sm: RuntimeSceneManager): Set<string> {
  let s = labelsBySm.get(sm)
  if (!s) {
    s = new Set()
    labelsBySm.set(sm, s)
  }
  return s
}

/** 应用一批点位（SSE onPoint 调用）：走内核求值 + 内核落地，不调 render()（由上游 rAF 驱动） */
export function applyPointToBindings(
  sm: RuntimeSceneManager,
  doc: SceneDoc,
  field: string,
  value: number,
): number {
  const created = createdLabelsOf(sm)
  let n = 0
  for (const { binding, effect } of evalPointToBindings(doc, field, value)) {
    if (applyBindingEffect(sm, binding.targetBid, effect, created)) n++
  }
  return n
}

/** 应用告警优先级（`__prio` 合成点 → 对象高亮；0 = 关高亮） */
export function applyAlarms(
  sm: RuntimeSceneManager,
  doc: SceneDoc,
  prioByDev: ReadonlyMap<string, number>,
): number {
  let n = 0
  for (const b of doc.bindings ?? []) {
    const prio = prioByDev.get(b.devId ?? '') ?? 0
    const obj = sm.findObjectByBid(b.targetBid)
    if (!obj) continue
    if (prio > 0) {
      if (sm.highlightManager?.enable(obj, { color: prioToColor(prio), intensity: 0.55 })) n++
    } else {
      sm.highlightManager?.disable(obj)
    }
  }
  return n
}
