/**
 * 编辑器"演示数据"的取值（E3）。
 *
 * **与运行页同源**：直接复用仿真后端的 `valueAt`（方案 §7-D 的结论）。编辑器预览与运行页是同一张
 * 画面的两种看法，值必须一致——否则会出现"编辑器里是流动的水管、运行页是钢管"这类矛盾
 * （2026-12-08 用户实测，根因就是当时另写了一条平行曲线）。
 *
 * 时间基准也照抄后端：`Date.now() / 1000`（`mock-backend/server.ts` 的 `Date.now() / 1000`），
 * 所以两个页面在同一时刻对同一点位得到**同一个值**，不只是"同一套规律"。
 *
 * 目录之外的字段（`__sys.running` 这类运行页合成点位、未知 tag）后端返回 `null`——这里同样返回
 * `null` 并由调用方跳过，不编造数值。
 */
import { valueAt, bindPlantPhysics } from '../mock-backend/realtime'
import { createPlantPhysics } from '../mock-backend/physics'

/**
 * 浏览器侧预览实例（Phase 1 因果工艺模型）：`plant_tank.*` / `plant_pump.*` 四个字段的模型代码与运行页/仿真后端
 * **同一份**（physics.ts），避免"两套曲线"回归。与后端权威实例的差别：
 * - 无命令源——没有人对它 applyWrite/processDueCommands，永远 auto 初态，水位由 PI 守在 50% 附近；
 * - 没有 server 定时器——demoTick/demoValueAt 取值时按真实时钟差惰性 tick（编辑器逐帧取值即推进）。
 * 因此编辑器预览的 tank 水位与运行页 SSE 的权威水位**走势一致但不逐值相等**（有状态模型无法
 * 按墙钟对齐，Phase 1 接受；dev_pt1 等解析式字段仍两页逐值同源）。
 */
const previewPhysics = createPlantPhysics()
let previewLastMs = Date.now()
function advancePreview(): void {
  const now = Date.now()
  previewPhysics.tick(Math.min(5, Math.max(0, (now - previewLastMs) / 1000)))
  previewLastMs = now
}
bindPlantPhysics(previewPhysics)

/** 仿真/演示曲线：`valueAt` 本身。测试用它锁住"两页同源"（纯透传，不推进预览实例） */
export function valueAtSource(field: string, tSec: number): number | string | boolean | null {
  return valueAt(field, tSec)
}

/** 编辑器预览现在用的取值函数（与运行页同一个） */
export function demoSourceOf(): (field: string, tSec: number) => number | string | boolean | null {
  return valueAt
}

/** 当前时间基准（秒）：与 `mock-backend/server.ts` 的推送基准一致 */
export function demoTick(): number {
  advancePreview()
  return Date.now() / 1000
}

/** 布尔类点位：按目录语义判断（只用于断言与日志，取值一律走 valueAt） */
const BOOL_FIELD = /(status|alarm|active|open$|fault|_run$|run$|valve_|load_)/i

export function isBoolField(field: string): boolean {
  return BOOL_FIELD.test(field)
}

/** 某点位在 t 秒的演示值；目录之外返回 `null`（调用方跳过） */
export function demoValueAt(field: string, tSec: number): number | string | boolean | null {
  advancePreview()
  return valueAt(field, tSec)
}

/** 一批字段在同一时刻的演示值表（取不到的字段不出现） */
export function demoPointValues(fields: readonly string[], tSec: number): Record<string, number | string | boolean> {
  advancePreview()
  const out: Record<string, number | string | boolean> = {}
  for (const f of fields) {
    const v = valueAt(f, tSec)
    if (v !== null && v !== undefined) out[f] = v
  }
  return out
}
