# hmi-studio-v2 —— 2D HMI 组态复刻（自研 hmi-core 驱动）

用**自研库 [`@iotgit/hmi-core`](https://github.com/viccom/hmi-core) 替代闭源 maotu**，1:1 复刻 hmi-studio 的 2D 组态
编辑/浏览功能，并已接入 3D 组态与 AI 助手面板（hmi-studio 归档后，本仓接管对外入口）。

> 只想快速看 DEMO？见 [`docs/demo-quickstart.md`](docs/demo-quickstart.md)：零后端，`npm ci` + `npm run dev:sim`。

- 代码来源：hmi-studio 的 2D 部分（`src/lib` / `src/symbols` / `src/screen-assets` / 4 页 / 6 组件）**原样复制**，
  唯一改写是 `from 'maotu'` → `from '@iotgit/hmi-core'`（29 处 + inline type + CSS）。
- 后端：生产/联调复用 rs-iot（`:20000`，gateway `:18080`）；DEMO 可使用仓库内置仿真后端，零 rs-iot。
- 与 hmi-studio 共存：各用独立 dev 端口（v2 `5274` / e2e `5294`）与独立 e2e 命名空间（`e2e-v2-*`）。

---

## 当前状态：P1–P3 完成

| 门禁 | 结果 |
|---|---|
| `npm run typecheck` | ✅ 0 错误 |
| `npm test`（82 文件） | ✅ **1224 passed** |
| `npm run build` | ✅ |
| `npm run e2e:sim`（51 项） | ✅ **51 passed** |

**已复刻的功能**（与 hmi-studio 2D 一比一）：
登录/守卫、画面列表（卡片墙/缩略图/新建/删除/分组）、编辑器（MtEdit 全功能：拖入/选中/组合/撤销/属性面板/绑定面板/
存为符号/我的符号/版本面板/插件加载）、运行页（MtPreview + SSE 数据桥 + 合成点位 + 告警横幅/抽屉 +
命令桥 `$rsiot` + 画面互跳 + 自适应缩放 + BI 通道 B）。

**真实 rs-iot e2e 覆盖**（节选，`e2e/`；仿真专项见 `npm run e2e:sim`）：
`smoke` 登录守卫+列表 / `edit-roundtrip` 拖入→保存→刷新保真 / `bind-flow` 绑定落库+SSE 直写+阈值变色 /
`editor-shell` DOM 锚点+7 图元组+主题+工具栏 / `reg-combin` 我的符号拖入展开 /
`hmi-core-batch1` 值映射 + 页级事件 / `event-types` 事件类型 8 种 / `actions` 动作表端到端（navigate/setProps/emit） /
`batch-f` 图元包（左面板/拖入渲染/重载不降级/属性面板改色/运行页像素断言）/
`lifecycle` 生命周期（定时器不跨画面存活、列表页缩略图不执行画面脚本）/
`panel-layout` 属性面板布局（超长标题不压行、输入框不被截断）/
`symbol-groups` 第三方图元按设备语义分组（10 组，无平铺大组）/
`orphan-tag` 含未注册 tag 的画面不崩屏（占位代替整屏中断）。

---

## 运行

### 只想看 DEMO（推荐）

```bash
npm ci
npm run dev:sim      # http://127.0.0.1:5274 → admin/任意非空口令
```

不需要 rs-iot、Docker 或兄弟目录 `../hmi-core`。完整演示路线、画面清单和光伏昼夜说明见
[`docs/demo-quickstart.md`](docs/demo-quickstart.md)。

### 接真实 rs-iot 开发

```bash
npm ci
npm run dev          # 需要 rs-iot :20000；http://127.0.0.1:5274 → admin/admin
npm run typecheck && npm test && npm run build
npm run e2e          # 需 rs-iot 存活；自动起 5294
```

### 依赖获取（重要）

`@iotgit/hmi-core` 钉的是 **公开 GitHub tag tarball**：
`https://github.com/viccom/hmi-core/archive/refs/tags/v0.19.0.tar.gz`。不需要 GitHub SSH key、
登录凭据或本地 hmi-core 仓库；`dist/` **故意入库**，所以 clone 后无需先构建依赖库。

本仓不使用 git+ssh 依赖。`.npmrc` 的 `allow-git=root` 只作为将来临时改用 git 依赖时的兜底。

### 后端地址（重要）

**rs-iot 在 `127.0.0.1:20000`**，不是 8790（8790 是 safebot-agentd）。
`vite.config.ts` 的 `/api` 代理默认指向 20000；e2e 的 `RSIOT_BASE` 同理。

### 仿真模式（零 rs-iot，全流程可跑）

没有 rs-iot 也能把整套应用跑起来——内置仿真后端（`src/mock-backend/`）在 vite dev server 同进程
拉起一个零依赖的 REST+SSE 服务（设计：`docs/plans/2026-12-07-sim-backend.md`）：画面/场景/符号
CRUD 带版本与 `if_version` 乐观锁、实时值确定性曲线（值 = f(t)，同一时刻永远同一值）、告警按目录
LIMITS 评估（安全区曲线：正常态无告警）、命令回执、历史回放——形状逐字段对齐 `src/lib/` 实测的
rs-iot 契约，**应用代码一行不改**，只换 proxy 目标。

```bash
npm run dev:sim      # http://127.0.0.1:5274 → admin/任意口令；/api → 仿真后端（:21000）
npm run e2e:sim      # 仿真全流程 e2e（51 项：登录/列表/实时/编辑闭环/版本回滚/命令/告警/画面变更/3D/三模式/深链重定向/观感一致·浮层与点击/孪生/光伏等）
npm run sim:server   # 只起仿真后端本体（手工 curl 联调用，:21000）
```

- seed 画面：工业 SCADA 5+10 张（L1/四单元/L3 面板）、BI 大屏、泵房演示 A/B、图元陈列室、
  三户家计量、3D 厂区场景、**净水因果模型 `plant-demo`**、**光伏因果模型 `solar-pv`**、
  **孪生演示 `twin-demo-pump`**（sys-line 连线 + 角色绑定 + id=devid，运行页顶部
  「并排 / 2D / 3D」切换）——全部由仓库自己的 `screen-assets/*` 生成器产出，与真后端同源。
- 告警剧本：周期 300 s，120–150s wm1 流量越高高限 fire→clear（横幅可见）；
  `POST /api/v1/sim/alarm-boost {seconds}` 可立即注入（e2e 不等窗口）。
- `GET /api/v1/sim/field?field=<dev>.<tag>` 读点位当前值（命令闭环断言免解析 SSE）。
- 内存态：进程重启即回 seed；写断言只用 `e2e-sim-*` 命名空间。
- 不仿真：`/api/agent/*`（AI 助手；dev:sim 下 500 属预期，面板自带降级）。
- 与真后端并存：仿真 dev 用 21000、e2e 用 21095，rs-iot 的 20000 不受影响；不带 `RSIOT_SIM=1`
  的 `npm run dev` / `npm run e2e` 路径与插件加载完全不变。

### 3D 孪生（2D 画面自动投影，`@iotgit/hmi-core/twin`）

与手工 3D 场景（`/screens3d`）是两条能力：孪生把**任意 2D 画面**按 `src/twin/classify.ts`
（宿主的行业语义注入点：设备占地/绑定角色/模型键）实时投影成 3D 地面布局，
同一份画面文档、同一批 SSE 点位驱动 2D 与 3D。运行页顶部导航 **[返回 | HMI 首页 | 并排 | 2D | 3D]** 切换
（`?mode=both|3d` 可深链；旧 `/twin/:id` 重定向到 3D 模式）。
「返回」在运行页优先回到上一幅 HMI 画面，其次使用浏览器历史；直接深链打开时回退到对应列表页。
「HMI 首页」固定回画面列表；3D 场景运行/编辑页也提供同一组页面级导航。

- 演示画面：`twin-demo-pump`「取水泵房（孪生演示）」（`src/screen-assets/twin-demo.ts`）——
  7 台设备（id=devid）+ 6 条 `sys-line` 连线 + `ah-zone-frame` 区域框，投影报告零缺漏；
  右上值牌（总流量/管网压力/罐液位）走真实点位，底部按钮下发启停/开合命令。
- 孪生画面三条制作纪律（`twin-demo.ts` 文件头）：设备间连线用 `sys-line`（非 `ah-pipe`）、
  run 绑 `props.animation.val`（布尔两档，2D 叶轮才会转）/ level 绑 `props.h.val`、
  设备图元 id = devid（告警 `__prio` 寻址），3D 铭牌文字走图元顶层 `twin3d.label`。
- 故障口径为**点级**：绑定的每个点位里任一 `<field>.__prio > 0` 才判故障——不会因为
  同一台设备的另一个测点报警把无关图元染红。
- 现有工业画面不改也能切 3D：设备照常落位，展示件与 `ah-pipe` 进投影报告列明原因——
  不静默退化。
- **并排观感（R50/R51）**：2D 按「图元内容包围盒」取景，画布使用浅色底 `#F0F0F0`；
  3D 舞台保持深色底 `#10151b`（地面色单独补偿 WebGL 提亮）。**2D 的外围层（标题 + 读数 + 图例）与 3D 同款
  DOM 浮层**（同一套 `.twin-card` 样式/字号，不再画进画布）；**操作统一为「点图元/铭牌 → 弹
  面板」**（2D、3D 同一面板，操作成功后自动收起），底部文字按钮已移除。3D 视角与区域平台
  保持原样（斜俯视 + 实心台）。
- 编辑器画布对绑了点位的图元显示 `点位 N` 角标（hmi-core `render-core`），
  hover 列出每条 `bind_id → bind_attr`；预览/运行页不显示。
- 内核依赖已收口为公开 tag tarball `v0.19.0`（见 `package.json` / `package-lock.json`）。

---

## 与 hmi-studio 的差异（仅在自研库能力边界内）

| 项 | hmi-studio（maotu 0.6.5） | hmi-studio-v2（hmi-core） |
|---|---|---|
| 组态内核 | 闭源 maotu npm | 自研 hmi-core（LGPL 派生 + 逆向补齐） |
| 事件流（`eventFlow` 执行器） | 有（x6 9 节点） | **无**（画面 `eventFlow: []`，不消费） |
| 页级 `eventList`（mounted/属性监听） | 有 | **无**（画面全用图元级事件） |
| group 子图元事件绑定 | 有 | **无**（画面无 group 事件） |
| `bind_mapping` 值映射 | 有 | **无**（生成器一律空数组） |
| `model` 图元（子画面引用） | 有 | **无**（hmi-studio 未使用） |
| 未注册属性 | 静默丢弃 | **兜底保留**（优于原版） |
| 布尔 trigger 值 | 字符串化恒真 | **按描述符归一**（优于原版） |

以上"无"项均不影响 hmi-studio 现有 16 张工业画面 + 7 个生成器的完整链路。

---

## 目录

```
src/
├── main.ts / router.ts / App.vue     入口（pinia 供 3D + AI store；3D 与 AI 面板已接入）
├── views/         LoginView / ScreenListView / EditView / ViewView
├── components/    BindPanel / ScreenThumb / AlarmBanner / AlarmDrawer / ThemeToggle / VersionPanel
├── lib/           27 个纯逻辑模块（api/screens/binds/sse/alarms/bridge/command/nav/synthetic/bi-*/device-*/…）
├── symbols/       56 图元 TS + 41 Vue 组件 + registry/groups/my-symbols/plugin-*/…
├── screen-assets/ 7 画面生成器 + iot-catalog + protected + 6 个快照基线
└── styles/        screen-list.css / theme-bridge.css
e2e/               helpers（e2e-v2- 隔离）+ 9 个 spec
```

---

## 数据隔离（重要）

v2 的 e2e **不跑 hmi-studio 的 globalSetup**（后者会无条件 PUT 覆盖 27 个长期资产）。
v2 只用 `e2e-v2-*` 前缀播种并在 `afterAll` 清理；长期资产只 GET 校验存在，绝不写。

---

## 依赖

`@iotgit/hmi-core`（公开 tag tarball `v0.19.0`）、vue 3.5、vue-router 4、element-plus 2.8、@vueuse/core 10、echarts 5、vue-echarts 6。
**不装** maotu；3D 依赖（three/pinia 等）与 AI 依赖（`@incremark/vue`、`dompurify`）**已装**；
**不配** UnoCSS/svg-icons（hmi-core 产物已含）。
