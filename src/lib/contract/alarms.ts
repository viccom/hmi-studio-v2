/**
 * 告警契约（rs-iot，T8 实测 2026-10-25 curl + 源码；实现：lib/alarms.ts + mock realtime.ts）：
 * - REST GET /api/v1/alarms → AlarmItem[]（ts 倒序，空 → []——根数组，非信封对象）
 * - SSE GET /api/v1/events?types=alarm[,screen] → 命名事件 `alarm`：
 *     data {kind:'alarm', action:'fire'|'clear', key, level?, source?, message?, ts?}
 *   （帧体外层多一个 kind:'alarm' 字段——parseAlarmEvent 忽略之，契约只收业务字段）
 * - 人工清除 = DELETE /api/v1/alarms?key=（后端发 clear 事件收敛；rs-iot 无 confirm 语义）
 * - 事件流与数据流（/api/v1/rtdatas/subscribe）是两个端点——告警走第二条 EventSource
 *   （routes_rtdata_subscribe.rs SubQuery 实证；P0 起 types=alarm,screen 单连接双事件）
 *
 * 级别两套口径（均为实现现状，契约照实拆分）：
 * - 线上级别（rs-iot 实测三档）：AlarmLevel = 'info'|'warn'|'error'；但 AlarmItem.level /
 *   AlarmEvent.level 类型是宽松 string（客户端对未知级别兜底——横幅 info 色、优先级按 P3）。
 * - 宿主 5 档告警优先级色板 AlarmPrio（0-4）：0 正常灰 / 1 P1 红 / 2 P2 橙 / 3 P3 黄 / 4 P4 蓝
 *   ——颜色常量 modules3d/adapter/bindings.ts prioToColor；派生映射 lib/synthetic.ts
 *   prioOfLevel：error→P1、warn→P3、info→P4，P2 预留联锁。是宿主派生档位，不是后端字段。
 */
import type { ResourceMutateEvent } from './resources'

/** 线上告警级别枚举（rs-iot 实测三档；未知级别客户端容错，不回 4xx） */
export type AlarmLevel = 'info' | 'warn' | 'error'

/** 宿主 5 档告警优先级（0=正常灰 … 4=P4 蓝；派生自 AlarmLevel，非后端字段） */
export type AlarmPrio = 0 | 1 | 2 | 3 | 4

/** 活动告警条目（REST 快照 / SSE fire 聚合共用形状） */
export interface AlarmItem {
  key: string
  /** 线上三档 AlarmLevel；类型放宽为 string（未知级别兜底——AlarmBanner/AlarmDrawer 现状） */
  level: string
  source: string
  message: string
  /** ISO8601（REST/SSE 同格式） */
  ts: string
  count?: number
}

/** SSE `alarm` 命名事件体（不含外层 kind 字段——解析器剥除） */
export interface AlarmEvent {
  action: 'fire' | 'clear'
  key: string
  level?: string
  source?: string
  message?: string
  ts?: string
}

/** SSE data 帧 → AlarmEvent（实现：alarms.ts parseAlarmEvent；坏 JSON/缺 key/未知 action → undefined 静默丢帧） */
export type AlarmEventParser = (raw: string) => AlarmEvent | undefined

/** SSE data 帧 → 资源变更事件（实现：alarms.ts parseScreenEvent；坏帧 → undefined 静默丢帧） */
export type ScreenEventParser = (raw: string) => ResourceMutateEvent | undefined

/** 告警/事件流句柄（实现：alarms.ts createAlarmStream；重连/失效探测语义与 contract/rtd.ts RtdSource 同款） */
export interface EventStreamHandle {
  close(): void
}
