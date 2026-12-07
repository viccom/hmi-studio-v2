/**
 * 编辑器"演示数据"曲线（E3 的数据源，纯函数、零依赖）。
 *
 * 为什么独立成模块（方案 §7-D）：`src/mock-backend/realtime.ts` 的 `valueAt` 依赖
 * `screen-assets/iot-catalog`（整张设备表 + 告警限值），编辑器引它会把设备目录打进编辑页包。
 * 这里只按**点位名**生成一条稳定的周期曲线——不查表、不认识设备，够让作者看到"转/流/液位"。
 *
 * 语义约定（与 deriveTwinLive 对齐）：
 * - 布尔类点位（`*status` / `*alarm*` / `*active` / `*open` / `*fault` / `run` / `valve_*`）返回 0/1；
 * - `level` 返回 0–100（罐/液位计量程）；
 * - 其余返回 0–100 的缓慢波形（流量/压力/读数看起来都在动）。
 * 同一个 field 的输出只取决于 field 与时间 → 可重放、可断言。
 */

/** FNV-1a：字段名 → 稳定种子（同一字段每次运行曲线一致） */
function fnv1a(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** 布尔类点位：按名字判断（与仿真后端 iot-catalog 的 tag.bool 无关，这里只求观感） */
const BOOL_FIELD = /(status|alarm|active|open$|fault|_run$|run$|valve_|load_)/i

export function isBoolField(field: string): boolean {
  return BOOL_FIELD.test(field)
}

/**
 * 某点位在 t 秒的演示值。周期 40–160 秒（由字段名散列决定），相位也按字段散开，
 * 这样一张画面上的设备不会整齐划一地一起启停。
 */
export function demoValueAt(field: string, tSec: number): number {
  const seed = fnv1a(field)
  const phase = ((seed & 0xffff) / 0xffff) * Math.PI * 2
  const period = 40 + (((seed >>> 8) & 0xff) / 0xff) * 120 // 40–160s
  const w = Math.sin((tSec / period) * Math.PI * 2 + phase) // -1..1
  const unit = (w + 1) / 2 // 0..1

  if (isBoolField(field)) {
    // 方波占空比 60%：多数时间"运行"，周期性停一下（作者能看出状态在变）
    return unit > 0.4 ? 1 : 0
  }
  if (/level/i.test(field)) return Math.round(8 + unit * 84) // 8–92%
  if (/pressure/i.test(field)) return Math.round(unit * 800) / 1000 // 0–0.8 MPa
  return Math.round(unit * 1000) / 10 // 0–100（流量/读数/温度）
}

/** 一批字段在 t 秒的值表（E3 每帧推进给 viewer.setPoint） */
export function demoPointValues(fields: readonly string[], tSec: number): Record<string, number> {
  const out: Record<string, number> = {}
  for (const f of fields) out[f] = demoValueAt(f, tSec)
  return out
}
