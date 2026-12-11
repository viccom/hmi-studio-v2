/**
 * 实时点位流契约（GET /api/v1/rtdatas/subscribe 的客户端流语义）：
 * connect（构造即连）→ snapshot 全量逐点 onPoint → datachange 增量 onPoint；
 * 断线自管重连（指数退避 1s 起步翻倍封顶 30s，连接成功复位；连续 3 次失败后
 * probeUnauthorized 探 401 → 'auth-failed' 终止重连并上抛，ViewView 走全局登出链）。
 * 流层（EventSource）由 E2E 真实验证——jsdom 单测只覆盖解析纯函数（sse.test.ts）。
 * 实现：lib/sse.ts createRtdataStream（返回本接口句柄面）。
 */
import type { RtPoint } from './frames'

/** 链路状态：online/offline；auth-failed = 连续失败后探测 401（凭证失效，终态） */
export type StreamState = 'online' | 'offline' | 'auth-failed'

export interface RtdSourceOptions {
  devs: string[]
  /** 缺省 endpoints.API_BASE（gateway 部署 '/api/rsiot'——T18） */
  base?: string
  /** 服务端推送间隔毫秒（缺省 1000） */
  interval?: number
  /** 每次（重）连前取 token（鉴权形态随部署：dev=同步 Cookie；gateway=进 query，endpoints.ts） */
  getToken?: () => string | null
  onPoint: (p: RtPoint) => void
  onState?: (s: StreamState) => void
}

/** 实时点位流句柄（订阅 → snapshot → datachange → 关闭；close 后不再回调） */
export interface RtdSource {
  /** 更换订阅设备集：立即重建连接并重推 snapshot 全量（代际计数作废在飞探测） */
  resubscribe(devs: string[]): void
  /** 关闭流：停止重连与在飞探测，关闭底层连接 */
  close(): void
}
