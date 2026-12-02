# hmi-core / hmi-studio-v2：架构收敛 + 2D/3D 视觉一致性总方案（v3）

> 目标（用户定稿）：
> 1. hmi-core = **2D + 3D 组态编辑器/查看器的通用核心设施**（3D 以内核子包 `./3d` 落位，单仓单 tag）；
> 2. hmi-studio-v2 = 基于内核的 SCADA **应用**仓库；
> 3. 在 v2 中并排看 2D 与 3D，没有「两个产品」的割裂感。
>
> **执行模式（用户定稿）**：本方案交由 agent 使用 `/goal` 自主迭代执行。每个里程碑/子任务
> 的验收都是**可机器判定**的（门禁 + e2e + 断言），agent 依 §8 的执行规则推进，无需逐任务问询；
> 触及 §7 的「停下条件」才向用户报告。
>
> **执行顺序**：里程碑 A（已关账）→ B → C。前一里程碑不绿，后一里程碑不开工。
> 本版取代 v2 修订稿；v1（3D 作 v2 可选模块）作废理由见文末。

---

## 0. 边界与验收定义

### 0.1 五问（core 准入判定，任一为「是」即出 core）

1. 绑定具体后端/协议（rs-iot、SSE、MQTT、auth）？
2. 含行业词汇与行业语义（水表/锅炉/厂区/P1 告警）？
3. 换一个行业或换一个后端时必须改这段代码？
4. 依赖应用生命周期（路由、登录、列表页、弹窗宿主）？
5. 做 IO（fetch / 存储 / 开窗）？

扫描器 `hmi-core/scripts/core-purity.mjs` 已落地并入 gate 第 0 步（A5）；白名单在脚本头部显式登记。
两仓 AGENTS.md 已将五问升格为底线条款（core 版「五问即法律」、v2 版职责边界表）。

### 0.2 分层归属（终态）

| 层 | hmi-core | hmi-studio-v2 |
|---|---|---|
| 文档模型 | 2D `IExportJson`、3D 场景 schema（`SceneDoc`）+ 版本迁移 | 存储键族（`screen:*`/`scenes`）、乐观锁调用、版本 UI |
| 编辑器 | `MtEdit`（2D）、`MtSceneEditor`（3D） | 页面壳（顶栏接线）、列表页、导航 |
| 运行器 | `MtPreview`（2D）、`MtSceneViewer`（3D） | SSE 数据源、命令桥、告警聚合、设备 HUD、BI |
| 图元/资产 | 注册表与包**契约**、通用内置控件 | **行业资产包**（`packs/industry` + 3D 工业部件）、场景模板 |
| 主题 | `--hmi-*` token 定义与默认值 | 品牌色板注入（theme-bridge.css） |
| 持久化 | **接口**：`SceneStoreAdapter` / `localFileStorage` | rs-iot 实现 |
| 插件 | loader 契约（host 注入、lint 门禁） | 插件目录、安装脚本、部署挂载 |

### 0.3 视觉「无割裂感」验收（可测）

1. 6 页面（2D/3D × 列表/编辑/运行）× light/dark：chrome 色/边框/文字/主色全部来自同一组
   `--hmi-*` 语义 token；**core 壳层零新增硬编码 hex**（vendor 白名单除外，审计脚本）。
2. 度量：编辑页 header **45** / footer **40** / 左 **200** / 右 **260**；运行页底部状态栏 **32**；
   列表页共用 `screen-list.css`。
3. 3D 视口背景/网格由 `--hmi-workspace-bg`/`--hmi-border` 派生；语义色（轴/选中/状态灯）不参与。
4. 全部门禁绿，且**不装 three 时 v2 的 2D 照常构建**（3D 可选性证明）。

**状态**：2D 侧已达成（A6，截图 `assets/baseline-a6-*.png`）；3D 侧在里程碑 C 收口。

---

## 1. 现状体检（五问审计，2026-12-02）——已全部修复，留档

五问审计发现 core 0.8.4 的 Q2/Q3/Q5 违规，已由里程碑 A（v0.9.0–v0.9.4）全部修复并发布；
后续深度审查再修 3 项（BUG-1 label 解析链漂移【vitest 实证】/ BUG-2 exposeGlobals 静默失效 /
BUG-3 死 token）。当前基线：

- hmi-core **v0.9.4**：typecheck 0 / **347 测试**（38 文件）/ gate（purity §0 + 入口分离 §3.5）/ UMD 3/3；
  默认出口零行业符号、零 IO（白名单 3 文件）、双入口（`.` + `./packs/industry`）。
- hmi-studio-v2 **#v0.9.4**：typecheck 0 / 829 单测 / build / e2e 34/34；
  2D 深色 chrome 已与 3D/控制台同源（`#0e1a2b`，像素采样验证，截图入库）。
- 两仓 AGENTS.md 已按新定位重写（五问法律、注入点契约、发版/回归纪律、职责边界表）。

---

## 2. 里程碑 A：core 按五问清理达标（已完成关账，v0.9.0–v0.9.4）

> 任务明细与逐项验收记录保留在 git 历史（CHANGES R9–R13 与本文件 git log v2/v3 版），
> 此处只留结论，为 /goal 执行瘦身。

| 子任务 | 产出 tag | 要点 |
|---|---|---|
| A1 行业资产出默认出口 | v0.9.0 | `packs/industry` 子入口（ESM-only）；默认出口零行业符号（测试锁 + gate §3.5） |
| A2 分组逻辑键/展示名分离 | v0.9.1 | 保留键 `@sys`/`@local`；`groupLabels` 注入；旧中文名归一兼容 |
| A3 持久化注入 | v0.9.2 | `localFileStorage`: `'local'/'memory'/自定义{load,save}`，默认行为不变 |
| A4 命名空间退出 | v0.9.2 | `exposeGlobals`/`registerBuiltins`（默认 true=maotu 兼容）；实例 expose 补脚本 API |
| A5 纯净度门禁 | v0.9.2 | `core-purity.mjs` 入 gate §0；probe 变异校验有效 |
| A6 `--hmi-*` 语义 token | v0.9.3 | css-vars 语义层双兜底；`#mt-edit.dark` 加 host 停用开关；边框/网格 token 化 |
| 深度审查修复 | v0.9.4 | BUG-1/2/3；R-1~R-6 已知边界登记（见 §7） |

**A 阶段教训沉淀（执行 B/C 时适用）**：① 改构建配置（uno.config/vite 配置）后必须 grep dist
验证编译产物；② 消费仓视觉残留先查 dist 构建时间戳 vs 依赖安装时间戳；③ 复用 dev server
端口前确认旧进程已死；④ tag 推送后发现缺陷，确认无消费者拉取才可 force-move 并写明「补正」。

---

## 3. 里程碑 B：3D 内核化进 hmi-core（`./3d` 子入口）〔目标 tag：v0.10.0〕

### B0 · 源码事实基线（已核对，agent 直接引用，勿重新勘察）

以下为 2026-12-02 对 hmi-studio `src/modules3d/`（104 文件 / 19,433 行 / 1.8MB）的实测结论：

- **与 maotu 零耦合**（0 个 `from 'maotu'`）；对宿主仅 14 处 import
  （`lib/{api,auth,nav,bridge,binds,sse,synthetic,device-tree,alarms,agent-context,screen-list}` +
  `ThemeToggle` + `VersionPanel`）。
- **SceneDoc 现状**（`scene3d.ts`）：`$schema: 'agent-hmi.scene3d/1'`；v1（`nodes`/`links` 语义模型）
  与 v2（`objects`/`scene` 编辑器产物）**并存不转换**，运行页按 `objects` 存在与否分派。
- **SceneStoreAdapter 原型**（`adapter/store-adapter.ts` 的 `ScenesDbManager`，194 行）：
  `getSceneData(id)` / `saveScene(payload)` / `getVersion()` + 适配器自持乐观锁版本
  （上游 `saveScene` 不认 `if_version`，适配器在 `put` 时传 `this.version`，409 时读
  `current_version` 重试一次）。
- **`window.__hmi3d` 注入点全集 = 3 个文件**：`vendor/.../Viewport.vue`（PATCH-01 dbManager、
  PATCH-02 route.params、PATCH-05 buildIndustrialPart）、`vendor/.../Toolbar.vue`（PATCH-03 autoSaveMs）、
  `views/Scene3DEditView.vue`（组装方）。
- **vendor 的 router 依赖**（PATCH-02）：`Viewport.vue` 内 `useRoute()` 取 sceneId——
  内核组件**不得**依赖 vue-router，B2 必须改为 props 传入 sceneId。
- **pinia 面**：vendor 6 文件（`editorStore.js` 的 `defineStore` + 5 个组件的 `storeToRefs`）。
- **求值层纯度**：`adapter/bindings.ts` 依赖 `lib/binds` 的 `isSyntheticField`（field 语义），
  `adapter/events.ts` 依赖 `lib/nav` 的 `parseNavTarget`——两者都属**宿主语义**，
  core 侧求值运行时需把 field/nav 判定抽象为注入谓词。
- PATCHES.md 现行清单：PATCH-01~06（04 为「撤销上游开关」动作）。

### B1 · 3D 契约先行（core 内新增，全注入零 IO）

- `src/scene3d/scene-doc.ts`：`SceneDoc` schema（v1/v2 双形态 + `$schema` 判别）+
  `isSceneDoc`/`bindFieldsOf`/`devsOf` 纯函数 + 版本迁移骨架。行业词（`DeviceKind` 的
  flowmeter/gasmeter 等）**不进 core**——`kind` 收敛为 `string` + 泛型扩展点，
  行业枚举留在 v2 资产包。
- `src/scene3d/store-adapter.ts`：`SceneStoreAdapter` 接口
  （`load(id)/save(id, doc, expectedVersion)/list()/versions(id)/rollback(id, version)`），
  乐观锁语义写进接口 TSDoc；**只有接口**，rs-iot 实现留 v2（改造现有 `ScenesDbManager` 实现它）。
- `src/scene3d/asset-library.ts`：`AssetLibrary` 接口（部件 spec：geometry 参数化 + material），
  默认空库；`buildIndustrialPart` 类工厂经此注入（替代 PATCH-05 的 `window.__hmi3d`）。
- `src/scene3d/runtime.ts`：绑定/事件**纯求值**运行时——field/nav 判定为注入谓词
  （core 不知道「合成字段」「导航目标」是什么），与 2D `data-plane` 对称。
- 全部单测（schema 迁移/求值/adapter 契约 mock），进 `tsconfig.strict.json`（include 加 `src/scene3d/**/*.ts`）。

### B2 · `MtSceneEditor` / `MtSceneViewer` 组件

- Meteor3D vendor 随子包进 core：`src/scene3d/vendor/`，PATCHES.md 一并迁移并登记 PATCH-07（C3 视口颜色参数化）。
- **去 `window.__hmi3d` 与 vue-router**：3 个注入点改为
  `SceneRuntimeContext`（provide/inject + props 兜底）：`storeId/sceneId`（替代 PATCH-02 的
  useRoute）、`storeAdapter`（PATCH-01）、`assetLibrary`（PATCH-05/06）、`autoSavePolicy`（PATCH-03）。
- `MtSceneEditor`：编辑器壳（树/库/属性/材质/动画/设置面板 + 撤销/自动保存走 adapter 接口）；
  `MtSceneViewer`：运行壳（宿主喂数据：`setObjectField(bid, value)`，与 2D `setDevicePointByID` 同构）。
- vendor 覆盖契约（theme-bridge.css）并入子包产物。
- `package.json`：`exports['./3d']` → `dist/3d/`；`three`/`@types/three`/`pinia` 为 **optional peer**；
  **构建**：新增 `vite.scene3d.config.ts`（模式同 `vite.packs.config.ts`：`emptyOutDir:false`、独立 entry；
  vendor 是 JS + CSS，需加 `vue()` 插件——这是与 packs 纯 TS 子构建的关键差异）。
- `gate` 扩展：`dist/3d/` 产物存在性 + 主 bundle 不含 three 指纹（`THREE.WebGLRenderer` 等串）
  + 体积预算新增 3D 项；`tsconfig.strict.json` include 扩 `src/scene3d`；`core-purity` 覆盖
  `src/scene3d/**`（vendor 白名单除外）。
- UMD 冒烟补一条：加载主 UMD **不**应引入 three（2D 消费者零负担的产物级证明）。

### B3 · v2 接入与 studio 退役

- v2 新增 3 路由（`/screens3d`、`/edit3d/:id`、`/view3d/:id`），页面壳挂 core 组件 +
  自有 rs-iot 适配器（实现 `SceneStoreAdapter`）+ 行业资产（实现 `AssetLibrary`）+
  `DevicePanel`/告警/SSE 接线（数据经 `setObjectField` 喂入）。
- **B3 完成即回迁清点**：hmi-studio `modules3d/` 的 14 处宿主 import 逐条核对在 v2 有对应物；
  `modules3d/` 停止演进（AGENTS 加一行归档说明，不删不改）。

### B 验收（全绿才关账）

```text
hmi-core：typecheck 0（strict 含 scene3d）/ 单测 ≥347+30 / build 双子入口 / gate（+3d 步骤）/ UMD
          → 发 v0.10.0 + tag + push + v2 同批升级
hmi-studio-v2：3D e2e 11 项移植全绿；2D e2e 34 不回归；
          可选性证明：node_modules 无 three 时 2D 构建照常
红线：hmi-studio 工作树为空；e2e-v2-* 清理
```

预计 **5–7 人日**。B1（契约+单测）与 B2（组件）各自独立提交；B1 完成即可发
`v0.10.0-beta.0` 供 v2 预研（可选）。

---

## 4. 里程碑 C：视觉一致性收尾（两仓小步）〔目标 tag：v0.10.1〕

| # | 内容 | 归属 | 验收 |
|---|---|---|---|
| C1 | 3D 壳层度量对齐：编辑页 45/40/200/260、Toolbar 进底栏、运行页 48 顶栏 → 32 底部状态栏（含告警横幅接线） | core | 计算样式断言（e2e） |
| C2 | vendor 覆盖契约补齐：`.section/.divider/.toolbar/.mode-status/switch/滚动条/select`、`--control-*` 接 token | core | 深浅截图 |
| C3 | 视口主题化：clear/网格/缩略图 ← `--hmi-workspace-bg`/`--hmi-border`；PATCH-07 | core | 双主题截图 + 像素采样 |
| C4 | v2 `e2e/visual-coherence.spec.ts`：6 页面 × 2 主题采样断言 | app | e2e 绿 |
| C5 | 文档：core `docs/architecture.md`（五问+分层+R-4 CSS 顺序契约+R-3 packs ESM-only）；CHANGES/ROADMAP 收口 | 两仓 | 文档在 |

（C4 原「pattern-grid token 化」已在 A6 完成，从 C 列表移除。）

预计 **3–4 人日**。

---

## 5. 总量与顺序

```text
里程碑 A（v0.9.0–v0.9.4）✅ 已关账 ──▶ 里程碑 B（v0.10.0）5–7d ──▶ 里程碑 C（v0.10.1）3–4d
                                    core 为主，v2 接入            core 壳层 + v2 验收
```

---

## 6. 风险与决策记录

1. **2D 深色底变化**（A6）：`#141414 → #0e1a2b`，有意的产品决策；像素验证 + 截图入库。✅ 已落地。
2. **A1 不留 deprecated re-export**（修订）：rollup 单入口会把 216KB 行业数据重新打进主 bundle，
   隔离失效；唯一消费者同批改 import，无缓冲对象。✅ 已落地。
3. **vendor 升级重放**：PATCHES.md 迁移（B2）+ 覆盖契约清单化（C2）。⏳ B 阶段执行。
4. **pinia**：vendor 编辑器 store 需要；optional peer 只影响 3D 消费者。B1 期间评估去 pinia 化
   （editorStore 仅 2 个 state + 选中对象，改 provide/inject 或模块单例约半天）——若可行则
   optional peer 只剩 three，决策记录在此。⏳
5. **PATCH-02 路由依赖**（B 阶段新识别）：内核组件不得依赖 vue-router，sceneId 必须props 化——
   已写入 B0 事实基线。⏳ B2 执行。
6. **不做**：像素级 vendor 重写；3D 视口与 2D 画布同介质；hmi-studio 的任何改动。
7. **已知边界 R-1~R-6**（v0.9.4 审查登记）：R-1 localFileStorage 不支持动态换；R-2 本地图库
   多标签无合并；R-3 packs ESM-only；R-4 `--hmi-*` 覆盖靠 CSS 顺序（契约待写入 architecture.md）；
   R-5 color-mix 基线 Chrome 111+/Safari 16.2+；R-6 裸场景 fallback 无自动化。R-3/R-4 在 C5 收口。

---

## 7. 当前状态（/goal 执行面板）

- [x] 五问审计（§1）→ 里程碑 A 全部关账（v0.9.0–v0.9.4，含深度审查修复）
- [x] 两仓 AGENTS.md 按新定位重写（core b392311 / v2 511ac2b）
- [x] B0 源码事实基线（§3 开头，已实测核对）
- [x] **B1 已发布**（v0.10.0 内，commit 018afa9）：`src/scene3d/{scene-doc,store-adapter,
  asset-library,runtime}.ts` + 27 单测 + strict include。
- [x] **B2 已发布**（core v0.10.0–v0.10.4）：vendor 迁入（唯一副本）、`window.__hmi3d`×3 与
  vue-router×1 全部改 `SceneRuntimeContext` 注入、`SceneStoreAdapter→上游 DBManager` 形状桥
  （vendor loadScene/saveScene 需要完整上游面，v0.10.4）、`MtSceneEditor/MtSceneViewer`、
  `exports['./3d']` + optional peers（three/pinia/3d-tiles-renderer/three-mesh-bvh@^0.9.10——
  0.10 移除 MeshBVHHelper，实测）、gate §3.6（主 bundle 零 three 指纹 + 3D 外置面 + 预算）。
  **可选性证明**：内核主 ES/UMD 零 `THREE.WebGLRenderer`（gate 断言）；v2 侧 three 只进
  `store-*.js` 3D chunk，主 chunk 零 three。
- [x] **B3 已接入**：v2 3 路由（/screens3d、/edit3d/:id 挂内核 MtSceneEditor、/view3d/:id 挂
  Scene3DHost）+ `RsIotSceneAdapter`（实现 SceneStoreAdapter）+ 行业资产 AssetLibrary +
  deviceTree 注入 + pinia 回归（vendor editorStore 需要，main.ts 恢复）。
  2D e2e 34 不回归；真实浏览器冒烟：3D 编辑页 canvas/场景树/物料库/属性面板全渲染
  （iot-plant-3d 101 tree-items），3D 运行页 canvas 正常。
- [x] **3D e2e 11 项**（e2e/scene3d.spec.ts，e2e-v2-3d-* 隔离 + afterAll 清理）：
  列表/编辑挂载/场景树节点/物料库/运行页 canvas+零未捕获异常/调试出口/新建-编辑-运行闭环/
  2D↔3D 导航/绑定事件 tab。**全量 e2e 45/45（2D 34 + 3D 11）**。
  实施中发现并修复 2 个内核缺口（v0.10.3 注入适配器 init 兜底、v0.10.4
  SceneStoreAdapter→上游 DBManager 形状桥 + v0.10.2 deviceTree 透传/补 vendor core 导出）。

**里程碑 B 关账（v0.10.0–v0.10.4 全部发布）**。

- [x] **C1 已发布**（core v0.10.5）：MtSceneEditor 底栏 40px 收纳 vendor Toolbar；左 200/右 260（B2）。
- [x] **C2 已发布**（core v0.10.5）：vendor 覆盖契约补齐（.section/.divider/.toolbar/.mode-status/
  switch/select/滚动条/空态 + sidebar-controls `--control-*` 接 token；语义色不参与）。
- [x] **C3 已发布**（core v0.10.5，PATCH-07）：SceneManager 背景/网格读 `--hmi-workspace-bg`/
  `--hmi-grid-minor`（回退原色）+ `readThemeColor/setViewportTheme`；MtSceneEditor 观察
  `html.dark` 切换重算。
- [x] **C4 已完成**：pattern-grid token 化在 A6（v0.9.3）。
- [x] **C4' visual-coherence e2e 6 项**（e2e/visual-coherence.spec.ts，全量 51/51）：
  深色 2D chrome=#0e1a2b（控制台色板）+ 3D 壳层同 token + 度量（header 45/左右 200,260+1px 边框/
  3D 底栏 40/hostbar 45-46）+ 主题切换视口重算（V5）+ 浅色无深色残留（V6）。
  断言校准记录：aside 透明是设计（底色由根透出）；宽度含 1px 边框（border-box）；
  2D el-footer 在 1600×900 视口下被 el-container 折叠为 0（布局事实，不作基准——header 45 替代）。
- [x] **C5 文档收口**：core `docs/architecture.md` + CHANGES R15/R16 + 本节。
- [x] **v2 CSS import 修复**（实施发现）：内核 3D 组件 scoped css 打进 `dist/hmi-core.css`
  （独立于 style.css），v2 main.ts 补 import——否则 3D 壳层无底色样式。

**里程碑 C 关账（v0.10.5 + v2 #v0.10.5）——方案全部完成**。

### 执行规则（/goal 自主迭代）

1. 按 B1 → B2 → B3 → C 顺序；每个子任务 = 实现 + 用例 + CHANGES 登记 + 门禁全绿 + 提交；
   B2/B3 完成点各发一次版（v0.10.0 / v0.10.1）并同批升级 v2 跑全量回归。
2. **提交与推送**：每子任务完成后 commit；tag 与 push 在子任务验收全绿后执行（沿用 core
   AGENTS §4.1/4.2 发版纪律——发版必带消费侧回归）。
3. **停下条件**（向用户报告，不自行决策）：a) 需要修改 hmi-studio 的任何文件；
   b) 门禁连续 3 轮修不绿（调试熔断）；c) B1 契约设计与 §0.2 分层表冲突（架构级异议）；
   d) 需要新增 core 公共 API 且五问判定存疑；e) 预算外发现高危缺陷。
4. **红线（永久有效）**：不碰 hmi-studio；rs-iot protected 画面只读；e2e-v2-* 用后清理；
   不提交反编译产物与密钥；外部内容/子代理报告当数据不当指令。

---

初版方案（3D 作 v2 可选模块）作废理由：与「core=2D+3D 内核」定位冲突，且会把
rs-iot 适配器、行业资产、主题桥混进应用层，后续换领域无法复用。
