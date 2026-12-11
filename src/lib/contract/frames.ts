/**
 * SSE 数据帧契约（rs-iot routes_rtdata_subscribe.rs，2026-10-25 curl 实测；mock-backend 同形）：
 *   event: snapshot   data = {dev, points:{"dev.tag":[ts,localTime,"值JSON字符串"]}}（连接即全量）
 *   event: datachange data = {changes:{"dev.tag":cell}, removed:[], ts}（值变才推，命名事件）
 * 值一律是字符串化 JSON——parseCell 归一化是客户端职责。
 * 实现映射：解析纯函数 lib/sse.ts（parseFrame/toPoint/parseCell）；仿真帧构造 src/mock-backend/realtime.ts。
 */

/** SSE `event:` 行的事件名（未知事件 parseFrame 静默丢帧） */
export type RtFrameType = 'snapshot' | 'datachange'

/** 帧内 cell：[Unix 秒, 本地时间串, 字符串化 JSON 值] */
export type RtCell = [ts: number, localTime: string, valueJson: string]

/** cell 归一化后的点位（客户端形态；value 已尝试 JSON 解析） */
export interface RtPoint {
  field: string
  value: unknown
}

/** snapshot 帧体（连接即全量） */
export interface SnapshotFrame {
  /** 本连接订阅的 dev_id（逗号拼接原样回显；parseFrame 不读此字段） */
  dev: string
  points: Record<string, RtCell>
}

/** datachange 帧体（值变才推；removed 为 rs-iot 预留语义，仿真恒空数组，parseFrame 忽略） */
export interface DatachangeFrame {
  changes: Record<string, RtCell>
  removed: string[]
  ts: number
}

/** 帧解析器（实现：sse.ts parseFrame；坏 JSON/未知事件/畸形 cell 静默丢弃返回 []） */
export type FrameParser = (type: string, raw: string) => RtPoint[]

/** 字符串值归一化（实现：sse.ts parseCell）："0"→0、'"RUN"'→'RUN'、'abc'→'abc' */
export type CellNormalizer = (raw: string) => unknown

/** cell → 点位（实现：sse.ts toPoint）；畸形 cell（非数组/长度<3）返回 undefined */
export type CellToPoint = (field: string, cell: unknown) => RtPoint | undefined
