/**
 * 命令下发契约（rs-iot routes_command.rs，T7/F-2 实测）：
 *   POST /api/v1/command/send {instance, devid, cmd:'write', data:'<JSON字符串>'}
 *   → 200 {"status":"ok"[,"request_id":…,"acked":true]} / 404 纯文本 "instance not running"
 *   / 422 {"status":"error","error":…} / 503（回执通道关闭）/ 504 {"status":"timeout"}
 *
 * send → ack/超时语义：
 * - rs-iot 写回执（F-2）：实例声明回执能力时最长等 12s 才返回 HTTP 答复；
 *   504 = 投递已发生但 12s 内无业务结果——写可能已生效，按「结果未知」提示（不是发送失败）。
 * - 上层窗口：CommandTracker 默认 15s（lib/command.ts COMMAND_TIMEOUT_MS）> 12s 后端窗口
 *   ——窗口小于后端会抢在后端答复前把「成功/插件明确失败」误报成超时。
 * - 客户端中止（api.ts REST 15s AbortSignal 超时/主动 abort）与 504 同语义：结果未知。
 * - 仿真（mock-backend）：commandAckMs 缺省 300ms——200 {status:'ok',request_id} 立即回
 *   （无 acked 字段），点位值在 +500ms 生效；commandAckMs<=0 时立即生效并带 acked:true。
 *
 * 实现：lib/command.ts（buildCommandReq/CommandTracker/classifyCommandFailure）+
 * lib/bridge.ts 发送链（api().post('/api/v1/command/send')）。
 */

/** 命令状态机：pending 起步，三种终态单向迁移（终态再迁抛 CommandError） */
export type CommandState = 'pending' | 'confirmed' | 'error' | 'timeout'

/** 写命令请求体（data = 插件自解析的 JSON 文本，约定 JSON.stringify({tag, value})） */
export interface CommandReq {
  instance: string
  devid: string
  cmd: 'write'
  data: string
}

/** 200 回执（acked 仅同步 ack 路径出现；rs-iot 异步回执路径只有 status/request_id） */
export interface CommandSendOk {
  status: 'ok'
  request_id?: string
  acked?: boolean
}

/** 422/503 业务拒绝响应体（error = 插件原文，如「插件未连接」「非可写位」） */
export interface CommandSendError {
  status: 'error'
  error: string
}

/** 504 写回执超时响应体（结果未知语义） */
export interface CommandSendTimeout {
  status: 'timeout'
}

export type CommandSendResponse = CommandSendOk | CommandSendError | CommandSendTimeout

/**
 * 命令通道（send → ack/超时语义）。REST 实现面 = api().post('/api/v1/command/send', req)
 * （bridge.ts 发送链：非 2xx 抛 ApiError → classifyCommandFailure 分流）；
 * 契约测试经 mock server 走通 200/422 两腿。
 */
export interface CommandChannel {
  send(req: CommandReq): Promise<CommandSendResponse>
}

/** 命令生命周期（实现：lib/command.ts CommandTracker） */
export interface CommandTrackerLike {
  readonly state: CommandState
  /** error/timeout 附带说明 */
  readonly message: string
  confirm(): void
  error(msg: string): void
  timeout(): void
}

/** 失败分流结果（实现：lib/command.ts classifyCommandFailure） */
export interface CommandFailure {
  /** 展示文本：后端 error 原文 / UNKNOWN_RESULT_TEXT / `HTTP <status>` */
  text: string
  /** true = 投递可能已生效但业务结果未知（504/客户端中止）——按 warning 提示，不报「命令失败」 */
  unknown: boolean
}

/** 失败分流器（入参取 ApiError 的 status/body） */
export type FailureClassifier = (status: number, body: unknown) => CommandFailure
