/**
 * 后端契约层（Phase 3）——把散在 lib 各文件头注释里的 rs-iot 契约收敛为 TypeScript 类型层。
 * 只做类型与文档，不做运行时适配器/抽象工厂（未来第三种数据源的接入面另起阶段）。
 * 实现文件以「显式返回类型 / implements」标注与本层的关系；**契约描述现实**——
 * 实现与预期不符处以现状为准并在本文件与各契约文件注释中记录。
 *
 * ## 契约清单（给"未来第三种数据源"的接入说明书——行格式：方法 路径 → 请求 → 响应 ｜ 类型 ｜ 实现/消费）
 *
 * ### 传输与鉴权
 * - 任意 REST：api()（lib/api.ts，实现 RestClient）——JWT Bearer 自动注入 + 401 onUnauthorized 回调 + 15s AbortSignal 超时
 * - POST /api/v1/user/login {user_id,pass} → 200 {status:'ok',token,user} + Set-Cookie(webhmi_session)；401 纯文本 ｜ 消费 lib/auth.ts
 * - POST /api/v1/user/logout · /api/v1/user/session — → 200 {status:'ok'}（尽力而为） ｜ 消费 lib/auth.ts
 *
 * ### 目录面（只读）
 * - GET /api/v1/devices — → { <devid>: {owner_inst, desc, type, children:[{label,value,tag类型}]} } ｜ DeviceCatalog ｜ 消费 lib/device-registry.ts（命令归属）/ lib/device-tree.ts（图元级联）
 * - GET /api/v1/devreg — → { <devid>: {desc, devid, effective:{<tag>:{desc,unit,dec,min,max,bool}}} } ｜ 未类型化（消费侧未依赖）
 *
 * ### 资源族 screens / scenes / symbols（类型 contract/resources.ts）
 * - GET    /api/v1/<plural> — → {<plural>: string[]} ｜ ResourceCrud.list
 * - GET    /api/v1/<plural>/:id — → {id, doc, version}；404 纯文本；scenes 非 3D 文档 422 ｜ ResourceCrud.get
 * - PUT    /api/v1/<plural>/:id[?if_version=n] 全量 doc → {status:'ok',version}；409 {current_version,message}；
 *          **非对象体 → 400** ｜ ResourceCrud.put / VersionConflict
 * - DELETE /api/v1/<plural>/:id — → {status:'ok'}（rs-iot 幂等；mock 缺资源 404 文本） ｜ ResourceCrud.del
 * - GET    /api/v1/<plural>/:id/versions — → {versions:[VersionMeta]}（seq 降序） ｜ ResourceStore.versions
 * - GET    /api/v1/<plural>/:id/versions/:seq — → {id,seq,ts,author,doc}；404 文本 / rs-iot TTL 410 ｜ ResourceStore.versionDoc
 * - POST   /api/v1/<plural>/:id/rollback {to_version}[?if_version=n] → {status:'ok',version}；
 *          **缺 to_version → 400** ｜ ResourceStore.rollback
 * - 方法不匹配集合端点 → **405**（集合端点只有 GET/PUT/DELETE 三条路径）
 * - 实现：screens=screensApi（lib/screens.ts）；scenes=sceneStore（modules3d/store.ts，另有 getRaw）；symbols=symbolsApi（lib/symbols-api.ts，仅 CRUD 4 端点）
 * - 变更事件：资源变更 → /api/v1/events 的 `screen` 命名事件 ｜ ResourceMutateEvent ｜ 消费 lib/alarms.ts parseScreenEvent
 *
 * ### 实时数据（SSE，类型 contract/frames.ts + rtd.ts）
 * - GET /api/v1/rtdatas/subscribe?dev_id=a,b&interval=ms — → SSE `snapshot`{dev,points} 连接即全量 + `datachange`{changes,removed,ts} 值变才推 ｜ SnapshotFrame/DatachangeFrame/RtCell ｜ 实现 lib/sse.ts createRtdataStream（RtdSource）
 *
 * ### 告警与事件（SSE + REST，类型 contract/alarms.ts）
 * - GET /api/v1/alarms — → AlarmItem[]（ts 倒序，根数组） ｜ AlarmItem（mock 侧 AlarmEngine.list 已标注此类型）
 * - DELETE /api/v1/alarms?key= — → {status:'ok'}（人工清除=确认，后端发 clear 事件收敛）
 * - GET /api/v1/events?types=alarm,screen — → SSE 命名事件 `alarm`{kind:'alarm',...} + `screen` ｜ AlarmEvent/ResourceMutateEvent ｜ 实现 lib/alarms.ts createAlarmStream
 *
 * ### 命令（类型 contract/commands.ts）
 * - POST /api/v1/command/send {instance,devid,cmd:'write',data:JSON字符串} → 200 {status:'ok'[,request_id][,acked]} / 404 纯文本（instance 未运行）/ 422 {status:'error',error}（非可写位/坏 data）/ 503 / 504 {status:'timeout'}（**503/504 仅 rs-iot 有，mock 不产生**） ｜ CommandReq/CommandSendResponse/CommandChannel ｜ 实现 lib/command.ts buildCommandReq + lib/bridge.ts 发送链（12s 写回执窗口，客户端 15s 上层窗口）
 *
 * ### 仿真控制面（仅 mock-backend，rs-iot 无——e2e/演示用，不在消费侧契约内）
 * - GET  /api/v1/health → {status:'ok',mode:'sim'}
 * - GET  /api/v1/sim/field?field= → {field,value}；**未知字段 404**（免解析 SSE 读当前值）
 * - POST /api/v1/sim/alarm-boost {seconds?} → {status:'ok',injected}（注入一批活动告警；
 *        **缺省 seconds=0 即立即自动清除，不传就别指望它留着**）
 * - POST /api/v1/sim/reset → {status:'ok',cleared_alarms,cleared_keys,physics_bound}（物理回初态 + 清命令 + 清告警）
 *
 * ### 历史（未类型化——消费侧组件直连）
 * - POST /api/v1/history/batch {queries:[{dev_id,tag,start,end,agg?,interval?}]} → {results:[{dev_id,tag,points,count}]}
 *
 * ### 仿真专用（仅 mock-backend，rs-iot 无）
 * - GET  /api/v1/health — → {status:'ok',mode:'sim'}
 * - GET  /api/v1/sim/field?field=dev.tag — → {field, value}（免解析 SSE 读当前仿真值）
 * - POST /api/v1/sim/alarm-boost {seconds} — → {status:'ok', injected}（手动拉起告警剧本）
 */
export * from './frames'
export * from './rtd'
export * from './commands'
export * from './resources'
export * from './alarms'

// ---- 传输面（实现：lib/api.ts api()）----

/** JSON REST 客户端动词面：非 2xx 统一抛 ApiError（401 触发 onUnauthorized 回调链） */
export interface RestClient {
  get(path: string): Promise<unknown>
  post(path: string, body?: unknown): Promise<unknown>
  put(path: string, body?: unknown): Promise<unknown>
  del(path: string): Promise<unknown>
}

// ---- 目录面（消费：device-registry.ts / device-tree.ts；宽松形状——字段缺失跳过）----

export interface DeviceChildTag {
  /** 展示名（图元级联叶节点 label） */
  label: string
  /** 位号 tag（寻址唯一格式 = `${devid}.${value}`——bind_id / SSE 订阅键） */
  value?: string
  /** 值类型（仿真给 'bool' | 'number'；消费侧不依赖） */
  type?: string
}

export interface DeviceEntry {
  /** 宿主实例 ID（多宿主逗号串——命令路由取首段；rsiot 系统设备 = 'self'） */
  owner_inst?: string | null
  desc?: string
  children?: DeviceChildTag[] | null
  [k: string]: unknown
}

export type DeviceCatalog = Record<string, DeviceEntry>
