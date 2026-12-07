# hmi-studio-v2 零 rs-iot 运行模式（仿真后端）——实施计划

**目标**：rs-iot 不在时，`npm run dev`（及 e2e）用内置仿真后端跑通 v2 全流程——登录、画面列表、
2D 编辑/保存/版本、运行页实时值/告警/SSE、3D 场景、命令下发。rs-iot 在时行为完全不变。

## 现状结论（已逐文件核实）

耦合全部集中在应用层 `src/lib/`（+ `modules3d/store.ts` 的场景存储），有天然分层，内核零耦合：

| 绑定面 | 文件 | 端点/形状 |
|---|---|---|
| 鉴权 | `lib/api.ts`（JWT+401）、`lib/auth.ts` | `POST /api/v1/user/login` |
| 画面 CRUD+版本 | `lib/screens.ts` `screensApi()` | `/api/v1/screens`（10 路径） |
| 3D 场景 CRUD | `modules3d/store.ts` `sceneStore()` | `/api/v1/scenes` |
| 实时值流 | `lib/sse.ts` `createRtdataStream()` | `EventSource /api/v1/rtdatas/subscribe`，帧形状按 rs-iot 源码反推 |
| 告警 | `lib/alarms.ts` | `GET /api/v1/alarms` + `EventSource /api/v1/events?types=alarm` + `DELETE /api/v1/alarms?key=` |
| 命令 | `lib/bridge.ts`、`lib/command.ts` | `POST /api/v1/command/send`（12s 回执语义） |
| 设备树/注册表 | `lib/device-tree.ts`、`lib/device-registry.ts` | `/api/v1/devices`、`/api/v1/devreg` |
| 历史查询 | `ViewView.vue:281` 直连 | `POST /api/v1/history/batch` |
| 符号图包 | `lib/symbols-api.ts` | `/api/v1/symbols` |
| 数据语义 | `lib/synthetic.ts` | `__prio/__alarms` 合成字段、五档告警 |
| 部署 | `vite.config.ts` proxy、`endpoints.ts` | `/api` → 20000；`VITE_API_BASE` 烘入 |

**关键架构事实（改造的可行性依据）**：
1. `screensApi(client)` / `sceneStore(client)` / `symbolsApi(client)` **本来就接受注入的 HTTP 客户端**——只是从来只有 rs-iot 一份。
2. `createRtdataStream` 的消费方只依赖 `{onPoint, onState, close, resubscribe}` 四个方法——流是可替换的。
3. 内核 R48 的 `checkRevision(baseRevision, stored, baseDoc?)` 就是给任意存储实现用的乐观锁契约。
4. `hmi-core/verification/twin/sim.ts`（确定性仿真 t→点位值+质量窗口）可直接作为实时数据的种子。

## 方案：`src/mock-backend/` 仿真后端 + 环境开关

**不做**内核改动、**不碰** `lib/` 现有 rs-iot 代码的对外行为。加一个平行实现，按环境变量切换：

```
src/mock-backend/
  store.mjs? no → ts
  store.ts        内存数据库：screens / scenes / versions / devices / alarms（启动时 seed 演示画面）
  seed.ts         演示画面数据（2–3 张：复用 protected 生成器的产物结构，不连 protected）
  realtime.ts     实时值仿真（借鉴 core verification sim：周期曲线 + 质量窗口 + 告警剧本）
  server.ts       仿真 HTTP/SSE 服务（纯 node http，无依赖），实现下面列的端点子集
```

**切换开关（唯一入点）**：`vite.config.ts` 的 proxy——`RSIOT_SIM=1 npm run dev` 时把 `/api`
proxy 指到 `http://127.0.0.1:21000`，并预启动仿真服务。应用代码**一行不改**（它只认同源 `/api`）。

```ts
// vite.config.ts 的改动就这一处逻辑：
const rsiot = process.env.RSIOT_BASE ?? 'http://127.0.0.1:20000'
const sim = process.env.RSIOT_SIM === '1'
proxy['/api'].target = sim ? 'http://127.0.0.1:21000' : rsiot
// vite 的 configureServer 钩子里：sim 时 spawn/启动 mock server（或 import 内联启动）
```

### 仿真服务要实现的端点（与 rs-iot 同形状，lib 层零改动）

| 端点 | 行为 |
|---|---|
| `POST /api/v1/user/login` | `{user_id, pass}` 任意非空通过 → `{token:'mock-*'}` + Set-Cookie |
| `GET/PUT/DELETE /api/v1/screens[...]` | 内存 CRUD + `?if_version=` 乐观锁（409 语义按 rs-iot）+ versions/rollback |
| `GET/PUT/DELETE /api/v1/scenes[...]` | 同上（3D） |
| `GET /api/v1/devices`、`/api/v1/devreg` | seed 的设备清单/注册表 |
| `GET /api/v1/rtdatas/subscribe`（SSE） | 按 `dev_id` 过滤推送仿真帧（形状 = rs-iot 实测帧） |
| `GET /api/v1/events?types=alarm`（SSE） | 剧本化告警 fire/clear |
| `GET/DELETE /api/v1/alarms` | 快照 + 人工清除 |
| `POST /api/v1/command/send` | 模拟 12s 内回执成功/失败剧本 |
| `POST /api/v1/history/batch` | 由同一仿真曲线回填历史桶 |

不实现：`/api/agent`、`/api/gw`（AI 面板降级为请求失败提示，不阻塞其余流程）、`/api/v1/symbols`（有本地兜底则跳过）。

### 演示数据（seed）

- 3 张 2D 画面 + 1 张 3D 场景，slug 用 `sim-*` 前缀；画布内容小而全（绑定值文字、状态色图元、
  命令按钮、一个 BI 面板），点位名与 `realtime.ts` 的仿真曲线一致。
- 设备 3–4 台（`sim-p01`、`sim-t01`、`sim-ft01`），含运行位/液位/读数/命令位。
- 告警剧本：周期性 fire→clear，让告警抽屉、`__prio` 合成字段、3D 故障环都有东西可看。

### e2e 分层

- 新增 `e2e/sim.smoke.spec.ts`：`RSIOT_SIM=1` 起 5294，跑通登录→列表→打开画面→编辑保存→
  运行页有实时值→命令下发回执。不依赖 rs-iot。
- 既有 74 项 e2e 不动，继续要求 rs-iot（它们测的是真后端语义）。
- `package.json` 加脚本：`"dev:sim": "RSIOT_SIM=1 vite --port 5274"`、`"e2e:sim": "RSIOT_SIM=1 playwright test e2e/sim.smoke.spec.ts"`。
  （Windows 下 npm 用 cmd 执行 POSIX 前缀会失败——这两个脚本用 `--script-shell=bash` 跑，
  或写成 `scripts/with-sim.mjs` 里用 `process.env` 设置后再 spawn，规避已知坑。→ 采用后者）

### 明确不做

- 不改 `lib/` 现有文件的行为（rs-iot 路径零回归风险）。
- 不把仿真实现塞进 hmi-core（应用层的演示数据，符合 core 五问）。
- 不做持久化（内存态，重启即 seed）——测试/演示用途。

## 步骤（每步可独立验证）

1. **M1 骨架**：`mock-backend/{store,server}.ts` + vite 开关；`curl` 验证 login/screens CRUD/版本/409。
2. **M2 实时与告警**：`realtime.ts` + 两条 SSE；curl 验证帧形状；运行页能看到数值变化。
3. **M3 seed 画面**：3 张画面数据；列表→编辑→保存→运行全流程人工过一遍。
4. **M4 命令与历史**：command 回执剧本、history/batch；3D 场景 seed；3D 运行页跑通。
5. **M5 e2e:sim**：sim.smoke 全绿；README/AGENTS 补「零 rs-iot 模式」一节（属应用仓 AGENTS，直接改）。

## 风险

- SSE 帧形状必须与 `lib/sse.ts` 的解析逐字段一致（以 sse.test.ts 的纯函数断言为准绳写仿真端）。
- 乐观锁 409 的响应体形状（`screens.ts` 的 `PutResult`）按 `screens.test.ts` 对齐。
- Windows 下环境变量注入：统一经 `scripts/with-sim.mjs`，不写 POSIX 前缀。
