# hmi-core / hmi-studio-v2：架构收敛 + 2D/3D 视觉一致性总方案（v2）

> 目标（用户定稿）：
> 1. hmi-core = **2D + 3D 组态编辑器/查看器的通用核心设施**（3D 以内核子包 `./3d` 落位，单仓单 tag）；
> 2. hmi-studio-v2 = 基于内核的 SCADA **应用**仓库；
> 3. 在 v2 中并排看 2D 与 3D，没有「两个产品」的割裂感。
>
> **执行顺序（用户已定）**：先把两仓按「五问」约束清理达标并全量验证通过（里程碑 A），
> 再开工 3D 内核化与视觉一致性（里程碑 B/C）。前一里程碑不绿，后一里程碑不开工。
> 本版取代 2026-12-02 的初版方案（初版把 3D 放 v2 可选模块，与 core 定位不符，作废）。

---

## 0. 边界与验收定义

### 0.1 五问（core 准入判定，任一为「是」即出 core）

1. 绑定具体后端/协议（rs-iot、SSE、MQTT、auth）？
2. 含行业词汇与行业语义（水表/锅炉/厂区/P1 告警）？
3. 换行业或换后端时必须改这段代码？
4. 依赖应用生命周期（路由、登录、列表页、弹窗宿主）？
5. 做 IO（fetch / 存储 / 开窗）？

### 0.2 分层归属（终态）

| 层 | hmi-core | hmi-studio-v2 |
|---|---|---|
| 文档模型 | 2D `IExportJson`、3D 场景 schema（objects/materials/animations/bindings/events）+ 版本迁移 | 存储键族（`screen:*`/`scenes`）、乐观锁、版本 UI |
| 编辑器 | `MtEdit`（2D）、`MtSceneEditor`（3D）、选择/拖拽/吸附/撤销/连线/网格 | 页面壳（顶栏接线）、列表页、导航 |
| 运行器 | `MtPreview`（2D）、`MtSceneViewer`（3D）、绑定求值/触发/页级事件/动作表/动画 | SSE 数据源、命令桥、告警聚合、设备 HUD、BI |
| 图元/资产 | 注册表与包**契约**、通用内置控件（text/card/kv/now-time/sys-button） | **行业资产包**（工艺设备/P&ID/工业 3D 部件）、场景模板 |
| 主题 | 语义 token 层（`--hmi-*`）+ 深浅两套 + 3D 视口主题化 | 品牌色板注入（`--hmi-*` → 控制台色值） |
| 持久化 | **接口**：`SceneStoreAdapter` / 资产存储注入 | rs-iot 实现 |
| 插件 | loader 契约（host 注入、lint 门禁） | 插件目录、安装脚本、部署挂载 |

### 0.3 视觉「无割裂感」验收（可测）

1. 6 页面（2D/3D × 列表/编辑/运行）× light/dark：chrome 底色/边框/文字/主色全部来自同一组
   `--hmi-*` 语义 token（v2 注入 EP 色板实现）；壳层零硬编码 hex（审计脚本）。
2. 度量：编辑页 header **45** / footer **40** / 左 **200** / 右 **260**；运行页底部状态栏 **32**；列表页共用样式。
3. 3D 视口背景/网格由 `--hmi-workspace-bg`/`--hmi-border` 派生；语义色（轴/选中/状态灯）不参与。
4. 全部门禁绿（见各里程碑验收），且**删 3D 能力后 v2 的 2D 照常构建**（可剔除性）。

---

## 1. 现状体检（五问审计结论，2026-12-02）

| 问 | hmi-core 0.8.4 | 证据 |
|---|---|---|
| Q1 后端/协议 | ✅ 0 命中 | `fetch|axios|EventSource|WebSocket|mqtt|/api/v1|Authorization` 全仓 0；动作表只上抛宿主 |
| Q2 行业词汇 | ❌ 违反 | `src/symbol-packs/`：112 工艺设备（FUXA）+ 30 P&ID 仪表；且经 `src/index.ts:84-93` **默认出口**导出。行业词**只**在这 4 个文件，其余干净 |
| Q3 换行业要改码 | ⚠️ 部分 | 换后端不用改；换行业须删改 symbol-packs；分组名 `'本地文件'/'系统组件'` 是**逻辑常量**（`left-aside.ts:9-13` 相等判断 + UI 硬编码）；菜单/属性标题/ace 补全全中文硬编码，无 i18n 层 |
| Q4 应用生命周期 | ✅ 基本 | 无 router/登录/location；边角：window 全局句柄（maotu 契约）、向宿主 app 注册 5 组件（应可选关闭） |
| Q5 IO | ⚠️ 部分 | `mt-color-scheme`（受控模式已不写）；`mt-disable-classify`、`mt-local-file`（上传图元 base64 持久化，最差一项：宿主无法换存储/禁用）；FileReader（能力合理，落盘应可注入）；无 window.open |

hmi-studio-v2 侧消费面（本方案改动的影响范围）：
- 值导入仅 `MtEdit / MtPreview / leftAsideStore`；类型导入若干；
- **`src/symbols/pack-symbols.ts` 从 core 默认入口 import `procEquipmentPackItems` 等** → M2 移包时 v2 要同步改 import（一次协调）。

---

## 2. 里程碑 A：core 按五问清理达标 + v2 回归全绿（开工前置，先做完）

> 产出 hmi-core **v0.9.0**（纯 2D，不含 3D）。A 不完成不开 B。

> **版本裁定（2026-12-02 实施期修正）**：A1 从默认出口移除公开符号，按 semver 属 breaking → **minor v0.9.0**（原计划误写 patch v0.8.5）。且 A1 **不留 deprecated re-export**——rollup 单入口打包会把 re-export 的行业数据（216KB）重新打进主 bundle，隔离失效，与 §0.3「默认出口零行业符号」验收冲突；唯一消费者 v2 同批改 import，缓冲期无对象。里程碑 tag 相应后移：B→v0.10.0，C→v0.10.1。

### A1 · 行业资产出默认出口（Q2/Q3）

- `src/symbol-packs/` → 新子入口 `@iotgit/hmi-core/packs/industry`（`exports` + 独立 d.ts）；
- 默认入口 `src/index.ts` **本版本暂保留 re-export 并标 `@deprecated`**（v2 是单一消费者，下个大版本移除）；
- v2 `src/symbols/pack-symbols.ts` 同步改 import 到子入口。

### A2 · 分组保留 id + 可注入标签（Q3）

- 内部逻辑改用常量 id：`'系统组件'→SYS_GROUP`、`'本地文件'→LOCAL_GROUP`（`registerConfig` 保留旧名兼容映射）；
- 新增 `labels?: Partial<Record<string,string>>` prop（MtEdit/MtPreview 传入，默认 zh-CN 包）。
- 本步不追求全量 i18n，只把**逻辑键与展示名分离**；文案集中到 `src/i18n/zh-CN.ts`，为后续 en 包铺路。

### A3 · 本地上传持久化注入（Q5）

- `MtEdit` 新 prop：`localFileStorage?: 'local' | 'memory' | { load(): ILeftAsideConfigItem[]; save(v): boolean }`，默认 `'local'`（现行为）；
- 配额提示/回滚逻辑移入默认实现，注入实现自行负责。

### A4 · 宿主命名空间可退出（Q4 边角）

- `exposeGlobals?: boolean`（默认 true，maotu 兼容）：false 时不写 `window.$*`，脚本 API 改由组件实例 expose；
- `registerBuiltins?: boolean`（默认 true）：false 时不向宿主 app 注册内置组件（消费者自注册）。

### A5 · 纯净度门禁（固化，防回潮）

- 新增 `scripts/core-purity.mjs`：扫 `src/`（排除 `packs/industry`、`compat` 白名单、注释、测试）：
  `fetch(|axios|EventSource|WebSocket|/api/v1|Authorization|window.open|localStorage（白名单：theme 非受控 + localFile 'local' 默认实现）|vue-router|vueuse 之外的路由依赖` 命中即失败；
  行业词表（水表/锅炉/厂区/变送器/换热器/P&ID…）只允许出现在 `packs/industry/`；
- 纳入 `npm run gate` 第 0 步。

### A6 · 主题色板变量化（为 C 阶段铺路，顺带做）

- hmi-core 全部 chrome 色改读 `--hmi-*` 语义变量，默认值 = 现值（`--hmi-chrome-bg: var(--el-bg-color, #141414)` 形式，双兜底）；
- v2 `theme-bridge.css` 增补 `--hmi-*` → 控制台色板的映射；
- 效果即初版方案的 Phase 1 主项：2D 深色底从写死 `#141414` 变为跟随 `--el-bg-color`，**消除最大色差**。

### A 验收（全绿才关账）

```text
hmi-core：typecheck(含 strict) 0 / 单测 ≥326（新增 A1-A5 回归 + purity 自检用例）/
          build / gate（含 core-purity 步骤）/ UMD 冒烟 3/3 → 发 v0.9.0 + tag + push
hmi-studio-v2：升级 #v0.8.5 → typecheck 0 / 829 单测 / build / e2e 34/34 全绿
双主题截图：2D 编辑/运行/列表 light+dark 与改造前对比存档（docs/plans/assets/baseline-*）
红线：hmi-studio 工作树为空（只读事实源不变）；e2e 只用 e2e-v2-* 前缀并清理
```

预计 **2–2.5 人日**（A1–A5 约 1.5，A6 约 0.5–1）。

---

## 3. 里程碑 B：3D 内核化进 hmi-core（`./3d` 子入口，单仓单 tag）〔目标 tag：v0.10.0〕

### B1 · 3D 契约先行（core 内新增，全注入零 IO）

- `src/scene3d/`：3D 文档 schema（`SceneDoc`：objects/materials/animations/bindings/events）+ `$schema` 版本判别与迁移（纯函数）；
- `SceneStoreAdapter` 接口：`load(id) / save(id, doc, version) / list() / versions(id) / rollback(...)`——**只有接口**，rs-iot 实现留在 v2；
- `AssetLibrary` 接口：工业/通用 3D 部件的数据驱动定义（geometry spec + material），默认空库；
- 3D 绑定/事件求值运行时：从 `modules3d/adapter/bindings.ts|events.ts` 抽**纯求值**部分（与 2D `data-plane` 对称），
  field 解析、导航执行留宿主；
- 全部单测（jsdom/headless），进 strict 范围。

### B2 · `MtSceneEditor` / `MtSceneViewer` 组件

- Meteor3D vendor（69 文件/1.5MB）随子包进 core：`src/scene3d/vendor/`，PATCHES.md 纪律一并迁移；
- **去 `window.__hmi3d`**：`Viewport/Toolbar` 的注入点改为组件 props/`SceneRuntimeContext`（provide/inject）；
- `MtSceneEditor` = 编辑器壳（场景树/库/属性/材质/动画/设置面板 + 撤销/自动保存**接口**）；
  `MtSceneViewer` = 运行壳（SSE 数据由宿主喂：`setObjectField(bid, value)`，与 2D `setDevicePointByID` 同构）；
- 面板/工具条样式 = 现有 vendor 覆盖契约（`theme-bridge.css`）并入组件库产物；
- 出口：`exports['./3d']`；`three`/`pinia`（vendor 内部 6 处 defineStore）为 **optional peer**——
  `peerDependenciesMeta` 标注，2D 消费者零负担；
- `core-purity` 门禁覆盖 `src/scene3d/`（禁 fetch/localStorage/window.open；vendor 白名单除外）。

### B3 · v2 接入与 studio 退役

- v2 删除自建 3D 需求，改 `import { MtSceneEditor } from '@iotgit/hmi-core/3d'`；
- v2 保留：rs-iot `ScenesDbManager` 适配器（实现 `SceneStoreAdapter`）、`plant-scene`/`industrial-parts` 行业资产、
  `DevicePanel`（P 级 HUD）、告警接线、列表页与路由、`scene3d.spec` 的 e2e 壳；
- hmi-studio 的 `modules3d/` 停止演进（归档说明；不删不改，保持只读）。

### B 验收

```text
hmi-core：./3d 独立构建进 dist/3d/；单测 +30~50（schema 迁移/求值/adapter 契约 mock）；
          purity 门禁覆盖 3d 源码；UMD 冒烟 +3D 用例；gate 全绿 → 发 v0.10.0
v2：新增 3 路由（/screens3d /edit3d/:id /view3d/:id）挂 core 组件 + 自有适配器；
    2D e2e 34 不回归 + 3D e2e 11 移植全绿；删 node_modules 里 three 后 2D 构建照常（可选性证明）
```

预计 **5–7 人日**。产出 hmi-core **v0.10.0**。

---

## 4. 里程碑 C：视觉一致性收尾（两仓小步）

| # | 内容 | 归属 |
|---|---|---|
| C1 | 度量固化进 core 壳：3D 编辑 45/40/200/260（与 2D 同值，token 化 `--hmi-m-*`）、Toolbar 进底栏、运行页 48 顶栏 → 32 底部状态栏 | core |
| C2 | vendor 覆盖契约补齐：`.section/.divider/.toolbar/.mode-status/switch/滚动条/select`、`--control-*` 接 `--el-*`；EP 弹层统一 | core |
| C3 | 3D 视口主题化：clear color/网格/缩略图 ← `--hmi-workspace-bg`/`--hmi-border`，`html.dark` 切换实时重算；语义色保留；`SceneManager` 颜色参数化 = PATCH-07 登记 | core |
| C4 | 2D 网格 `pattern-grid` 色由 token 派生 | core |
| C5 | v2 品牌注入：`theme-bridge.css` 补全 `--hmi-*` 映射；字体栈 `--hmi-font` | app |
| C6 | v2 `e2e/visual-coherence.spec.ts`：6 页面 × 2 主题采样断言（背景=token、度量=基准）+ 双主题截图人工评审 | app |
| C7 | 文档：core `docs/architecture.md`（五问边界+分层表）、v2 `AGENTS.md`/README 更新；CHANGES/ROADMAP 收口 | 两仓 |

预计 **3–4 人日**。产出 hmi-core **v0.9.1** + v2 最终回归。

---

## 5. 总量与顺序

```text
里程碑 A（v0.9.0）2–2.5d  ──全绿──▶  里程碑 B（v0.10.0）5–7d  ──全绿──▶  里程碑 C（v0.10.1）3–4d
hmi-core + v2 同步回归               core 为主，v2 接入                  core 壳层 + v2 验收
总计 10–13.5 人日；每个里程碑独立可回滚（tag 回退 + v2 依赖回指）
```

## 6. 风险与决策记录

1. **2D 深色底变化**（A6）：`#141414 → #0e1a2b`，有意的产品决策（消除主色差），CHANGES 记录；基线截图可回滚。
2. **symbol-packs 移子入口**（A1）：v2 单点改 import；默认入口 deprecated re-export 缓冲一个大版本。
3. **vendor 升级重放**：覆盖契约清单化（C2）+ PATCHES.md 迁移（B2），升级成本可控。
4. **pinia 依赖**：vendor 编辑器 store 需要；作 optional peer 只影响 3D 消费者；内核化时评估去 pinia 化（B1 期间决策，不阻塞）。
5. **不做**：像素级 vendor 重写；3D 视口与 2D 画布同介质；hmi-studio 的任何改动。

## 7. 当前状态

- [x] 五问审计完成（本文件 §1）
- [x] **A1 已发布**：core `v0.9.0`（packs/industry 子入口 + 默认出口零行业符号 + gate §3.5），
  v2 `#v0.9.0`，真实 git 依赖下 829 单测 / e2e 34/34。
- [x] **A2 已发布**：core `v0.9.1`（分组逻辑键 `@sys`/`@local` + `groupLabels` 注入 +
  旧中文保留名归一兼容；CHANGES R10；336 单测 + gate/UMD 绿）。
  v2 `#v0.9.1`：typecheck 0 / 829 单测 / build / **e2e 34/34（含左面板注册链 symbol-groups）**——
  A2 向后兼容实证。v2 暂未使用 `groupLabels`（无改名需求时保持默认 zh-CN）。
- [x] **A3/A4/A5 已发布**：core `v0.9.2`（localFileStorage 注入 / exposeGlobals+registerBuiltins /
  core-purity 五问门禁入 gate §0，probe 变异校验过）；v2 `#v0.9.2`，e2e 34/34。
- [x] **A6 已发布**：core `v0.9.3`（`--hmi-*` 语义 token 层 + `#mt-edit.dark` EP 覆盖加
  `:not([data-hmi-theme=host])` 停用开关 + 边框/网格 token 化；**实施事故记录**：首改 uno.config
  的脚本断言失败被跳过、tag 打在未改状态——像素采样发现后补正 commit e863c33 并 force-move tag）。
  v2 `#v0.9.3`：theme-bridge 注入 `--hmi-*`、EditView 打 host 标记；重 build 后（旧 dist 是
  色差残留源）像素验证：**dark 下编辑器 topbar/左栏/右栏 = #0e1a2b、footer = #040b16**，
  与 3D/控制台同源；light 正常。截图 `docs/plans/assets/baseline-a6-*.png`（6 页面 × 2 主题）。

**里程碑 A 关账（A1–A6 全部发布）**。

**深度审查追加（同日）**：对 A1–A6 全部代码（±920 行）做了逐文件审查 + 21 项探针，
发现并修复 3 项（BUG-1 label 解析链漂移【已实证】/ BUG-2 exposeGlobals 静默失效无提示 /
BUG-3 死 token），发布 core **v0.9.4**（+2 回归用例，347 测试）；v2 `#v0.9.4` 回归
829 单测 / e2e 34/34。记录级边界 R-1～R-6 登记如下，不修：

| # | 边界 | 说明 |
|---|---|---|
| R-1 | `localFileStorage` prop 仅 setup 时 resolve | 运行中动态更换实现不生效；需要时重新挂载组件 |
| R-2 | 本地图库无多标签合并 | `lastGood` 快照语义，后写覆盖（旧版同，非回归） |
| R-3 | `./packs/industry` 为 ESM-only | UMD `<script>` 消费者不可用；文档待补一句 |
| R-4 | `--hmi-*` 宿主覆盖靠 CSS 加载顺序 | v2 已保证 theme-bridge 最后加载；其它宿主需遵守（契约待写入 docs/architecture.md） |
| R-5 | `color-mix` 浏览器基线 Chrome 111+/Safari 16.2+ | 老浏览器网格派生色失效（不影响功能） |
| R-6 | 非宿主裸场景（无 EP dark css）的 fallback 无自动化 | 双兜底字面量保证，e2e 覆盖 v2 场景 |教训沉淀：① 改 uno.config 这类「构建配置」后必须
grep dist 验证编译产物，不能只信脚本改写成功；② v2 排查视觉残留先查 **dist 构建时间戳 vs
依赖安装时间戳**；③ dev server 端口复用时先确认旧进程已死（--force 不重启已运行实例）。
- [ ] 里程碑 B / C 依赖 A 关账

初版方案（3D 作 v2 可选模块）作废理由：与「core=2D+3D 内核」定位冲突，且会把
rs-iot 适配器、行业资产、主题桥混进应用层，后续换领域无法复用。
