# AGENTS.md —— hmi-studio-v2 工作区约定

**定位：基于自研内核 [`@iotgit/hmi-core`](../hmi-core) 的 SCADA 应用仓**——负责后端
对接（rs-iot）、行业资产、页面壳与部署；2D 与 3D 的组态编辑/查看能力来自内核。
- **2D**：hmi-studio 的 2D 复刻（代码主体复制自 hmi-studio，MIT，消费内核默认出口与 `./packs/industry`）。
- **3D 场景**：消费内核 `./3d` 子入口（`MtSceneEditor`、引擎面、绑定/事件求值与落地、文档装配；
  里程碑 B/C 已落地，路由 `/screens3d`、`/edit3d/:id`、`/view3d/:id`；资产是 `public/models/*.glb`）。
- **3D 孪生**：把 2D 画面按投影契约转 3D（内核 `./twin` 的 `MtTwinViewer`；运行页 `/view/:id?mode=2d|3d|both`、
  工具页 `/twin-models`）。**与上面的「3D 场景」是两条互不相通的线**：孪生吃 2D 图元，场景吃 `SceneDoc`/GLB。

**术语必读**：图元 / 图元实例 / 图元孪生语义 / 分类器 / 覆盖表 / 模型键 / 模型构造器 / 模型实例 /
实例覆写 / 灰盒 / 清单四类——定义与"别用"对照见 [`docs/twin-glossary.md`](docs/twin-glossary.md)。
写代码、写文档、对话一律用该表的词；尤其"3D 场景"只指 SceneDoc 那条线，2D 投影出来的视图叫"3D 孪生视图"。
**渲染链路**（源 → 屏的 7 段，带行号与不变量）见 [`docs/twin-render-pipeline.md`](docs/twin-render-pipeline.md)。

**「3D 模型组态 / 3D 组态编辑器」= 上述「3D 场景」线**：编辑器本体是 hmi-core 的 meteor3d vendor
唯一副本（`src/scene3d/vendor/meteor3d/`，上游与补丁见内核 `PATCHES.md`），本仓 `src/modules3d/`
只是**集成层**（路由 `/screens3d`、`/edit3d/:id`、点位绑定与工厂场景数据）。**不要**与孪生线的
「模型设计」页（TwinPane / 孪生作者工作台，属 `./twin` 线）混称——两条线互不相通。

**职责边界**（与 hmi-core 的分工，改错层 = 架构回退）：

| 属于本仓（应用层） | 属于 hmi-core（内核层，本仓不改） |
|---|---|
| rs-iot API/SSE/命令桥/告警聚合与 5 档告警色板 | 2D/3D 绑定求值与落地、动作表、动画、事件解释器 |
| 行业图元资产（2D `symbols/`、`screen-assets/`；3D `modules3d/adapter/industrial-parts.ts`） | 图元/3D 资产注册**契约**与通用内置控件 |
| 页面壳（顶栏/列表/路由/导航：`EditView`/`ViewView`/`Scene3DEditHost`/`Scene3DHost`） | `MtEdit`/`MtPreview`/`MtSceneEditor`/`MtSceneViewer` 组件本体与 vendor 唯一副本 |
| 品牌色板（`--hmi-*` 覆盖，theme-bridge.css） | `--hmi-*` token 定义与默认值 |
| 存储实现（screens API、本地图库后端、3D `RsIotSceneAdapter`） | 存储注入**接口**（`localFileStorage`、`SceneStoreAdapter`）与 3D 文档装配（`docToUpstream`/`mergeSceneDoc`） |

内核能力缺口 → 提需求给 hmi-core（走五问判定），**不在本仓 hack 绕过**。

---

## 1. 不可协商的底线

1. **不改 hmi-studio**：它是只读参考源；任何改进都落在本仓或 hmi-core。
2. **不碰长期资产**：rs-iot 上的 protected 画面（`water-demo-m3` / `iot-*` / `bi-station` 等 28 张，
   清单见 `screen-assets/protected.ts`）只读不写；e2e 只用 `e2e-v2-*` 命名空间并在 finally 清理。
   任何 e2e 跑完后核对：`/api/v1/screens` 无 `e2e-v2-*` 残留、protected 数量不变。
3. **后端地址**：rs-iot = `127.0.0.1:20000`（**不是 8790**，那是 safebot-agentd）。
4. **不谎报**：门禁没跑不说通过；跳过/失败/不可达要说明。
5. **主题链不双源**：本仓用自有主题链（`webhmi_theme` + `html.dark`），MtEdit 传
   `use-theme-toggle="false"` + `data-hmi-theme="host"`；不得再引入第二个主题事实源。
6. **CSS 加载顺序**：`hmi-core/dist/style.css` 先、`theme-bridge.css` 最后——`--hmi-*` 品牌覆盖
   靠后者胜出（内核默认值兜底）；动 `main.ts` import 顺序前先理解这条。

---

## 2. 唯一改写面（相对 hmi-studio）

源码与 hmi-studio 的差异只允许出现在：

| 位置 | 改动 |
|---|---|
| `package.json` | 依赖 `maotu@0.6.5` → `@iotgit/hmi-core`（`github:viccom/hmi-core#v0.15.0`），加 3D peer（`three`/`pinia`/`3d-tiles-renderer`/`three-mesh-bvh`/`@tweenjs/tween.js`）与 AI 依赖（`@incremark/vue`、`dompurify`） |
| `.npmrc` | `allow-git=root`（npm 12 默认 `none`）。**升级 tag 的坑**：旧 lock 把 git 依赖钉成 `git+ssh://…#<commit>`，直接改 `package.json` 再 install 会报 `EALLOWGIT: non-root packages`——一次性 `npm_config_allow_git=all npm install` 刷 lock（仅本次、不改全局）；**升级后核对 lock 的 resolved commit 与内核仓 HEAD tag 一致**（v0.9.3 曾因 lock 滞后装到补正前产物，像素采样才发现） |
| `src/symbols/pack-symbols.ts` | 行业图元 import 自 `@iotgit/hmi-core/packs/industry` 子入口（v0.9.0 起；其余 2D 仍走默认出口） |
| 全仓 import | 2D：`from 'maotu'` → `from '@iotgit/hmi-core'`；3D：消费 `@iotgit/hmi-core/3d` |
| `src/main.ts` | `maotu/dist/style.css` → `@iotgit/hmi-core/dist/style.css` + `@iotgit/hmi-core/dist/hmi-core.css`（3D 样式，位于 `theme-bridge.css` 之前）；挂载 `createPinia()`（供 3D vendor `useEditorStore` 使用） |
| `src/App.vue` | **挂 `AiDrawerHost`**（AI 助手：全局悬浮入口 + 右侧抽屉；v2 无 `/dev` 路由，可见性只判 `/login`） |
| `src/components/chat/**`（新） | AI 面板从 hmi-studio 移植。**v2 版差异（视觉重塑）**：外壳 `el-drawer`（`:modal="false"` 非模态，选中图元时可同时看画布）、四个弹窗 `el-dialog`、`chat-theme.css` 改为 `--el-*` 单源别名（不抄色值，随 theme-bridge 自动变深浅、去渐变）、入口只判 `/login` |
| `src/lib/sanitizeMarkdown*`（新） | AI 输出 Markdown 的 DOMPurify 消毒（同 hmi-studio 移植） |
| `src/router.ts` | 删 `/dev/*`；3D 路由直接注册 `/screens3d`、`/view3d/:id`、`/edit3d/:id` |
| `src/views/ScreenListView.vue` | 删 `optionalNav` |
| `src/views/EditView.vue` | MtEdit 加 `data-hmi-theme="host"`（停用内核内置 EP 深色覆盖）；`@on-selection-change` → `setAgentPageSelection`（AI 上下文知道选中的图元，hmi-core v0.14.0 出口） |
| `public/models/` + `src/modules3d/asset-urls.ts` | 3D GLTF 资产入库（2026-12-03，来源 = 当年调研资产服务器的上传件，**许可未记录**——私有仓内部使用，对外发布前需确认）：`asset-urls.ts` 在两个文档入口（`store.get` / `store-adapter.load`）把 v1 制作期的遗留绝对 URL（meteor3d-server :3002，已退役）重写到同源 `BASE_URL + models/<文件名>`，白名单 origin 之外的 URL 一律不动；编辑器再保存会落重映射后的同源 URL——数据自愈 |
| `src/styles/theme-bridge.css` | 增补 `--hmi-*` → 控制台色板映射（**必须位于文件末尾**，保证覆盖优先级） |
| `vite.config.ts` | 端口 5274；proxy：`/api/agent` 与 `/api/gw` → 18080、其余 `/api` → 20000（**具体前缀必须声明在通配 `/api` 之前**）；`optimizeDeps.exclude: ['@iotgit/hmi-core']` |

**`optimizeDeps.exclude` 不可删**：否则 vite 预打包副本与 dist 原件形成双 leftAsideStore
（注册表不共享 → 左面板只剩内置图元）。

**改内核消费面后的强制验证**：typecheck + 全量单测 + build + **e2e**（尤其 `symbol-groups`/
`reg-combin`——它们最吃注册表单例与图元包数据）。

---

## 3. 门禁

```bash
npm install                         # 拉 github:viccom/hmi-core#v0.13.0（dist 随仓入库，无需先构建）
npm run typecheck                   # 0 错误
npm test                            # 1207（81 文件，含生成器快照、3D 适配器、AI store、孪生 classify/演示画面/基线/3D 属性页、仿真曲线契约单测、五类阀模型形状与对照画面契约单测、全库图元→模型键四类清单单测、本机 GLB 资产库与模型键下拉单测、spec 编译/校验/导入/三模板单测、光伏六件套模型与 solar-pv 画面契约单测、画布浅底契约与 screen-assets 模块图门禁）
npm run build
npm run e2e                         # 72 项（2D + 3D + 视觉一致性 + R-P2 面板 + AI 面板 2D/3D + 3D 布局契约 + 资产 origin；需 rs-iot 存活；跑完核对 e2e-v2-* 已清理）
                                    #   ⚠ 不要与构建 / typecheck 等重负载任务并行：batch-f 的拖拽与保存等待用例对机器负载敏感
                                    #     （2026-12-03 v0.13.0 升级时并行跑出 58/60，空闲重跑 60/60）
npm run dev:sim                     # 零 rs-iot：内置仿真后端（src/mock-backend，设计 docs/plans/2026-12-07-sim-backend.md）
npm run e2e:sim                     # 仿真全流程 41 项（登录/列表/实时/编辑闭环/版本回滚/命令/告警/画面变更横幅/3D/运行页三模式/深链重定向/2D 浅底·3D 深舞台契约·浮层与点击 + 人机组态闭环/孪生模板/零代码旅程（从模板拖设备·拖端点吸附·绑点位）/编辑器孪生窗格（演示数据/即时铭牌/3D 属性写回/报告/人工路径①换模型键/人工路径②导入 GLB）/编辑器三态布局（并排分栏记忆/窄屏降级/3D 点铭牌）/模型设计器（空白三件套全链路/模板朝向冲突/导入 JSON/未选设备只存模型）/画线标题/行业包兜底与质量角标/3D 模型映射清单/光伏电站纯 2D→3D 投影），不需要 rs-iot
git -C ../hmi-studio status --porcelain   # 必须为空
```

**视觉相关改动**（主题/样式/内核 chrome 升级）：额外出双主题截图
（`docs/plans/assets/baseline-*`，light+dark × 列表/编辑/运行）+ 像素采样
（chrome 底色须等于 `--el-bg-color` 系；dark 下编辑器 = `#0e1a2b`、footer = `#040b16`）。

---

## 4. 与 hmi-studio 的能力差异（已知边界）

不支持：事件流执行器（`eventFlow`）、group 子图元事件。
理由：hmi-studio 现有 16 张工业画面 + 7 生成器均不消费这些能力；hmi-core 待补。
（`eventList`/`bind_mapping` 已由 hmi-core 批次 1 补齐；`model` 图元、帧动画、timer 动作表
已由 hmi-core R-P2（v0.13.0）补齐编辑器入口，存量画面仍未使用。）

**AI 助手**：面板已移入本仓（对话/思考折叠/工具卡/审批/结构化提问/供应商/会话/附件/工作区，
`/api/agent/*` 经 gateway 到 reasonix）。**未移入**的是 `mcp/` 工具服务（2048 行，直接 import
hmi-studio 的图元注册表）——它在归档仓继续运行；不迁则 AI 可对话、不能真正读写画面。
3D 页上下文已完整：场景级（名称/分组）+ 选中对象（hmi-core v0.15.0 `MtSceneEditor.onSelectionChange`，运行页与编辑页都已接）。

**主题差异（A6 后的反向优势）**：hmi-studio 的 maotu 内核跟随**操作系统**深浅色
（`useDark` 默认 auto），系统浅色 + 宿主深色时编辑器会被切错；本仓经 `data-hmi-theme="host"`
严格跟随宿主主题链——这是复刻之外的行为改进。

---

## 5. 复制自 hmi-studio 的部分

`src/lib` / `src/symbols` / `src/screen-assets` / 4 个 views / 6 个 components / 2 个 CSS
—— 原样复制（改 import 除外）。hmi-studio 自有代码为 MIT，本仓沿用；
`screen-assets/protected.ts` 的 slug 清单是长期资产保护表，不得删减。

**同步规则**：hmi-studio 里 2D 相关的缺陷修复**择优回迁**本仓（先查 hmi-core 是否已修——
内核修了直接升级依赖即可）；本仓发现内核缺陷 → 提给 hmi-core，不在本仓 monkey-patch。

---

## 6. 部署与联调

- dev：`npm run dev`（:5274，proxy → rs-iot 20000）；e2e 用 5294。
- 内核升级三步：改 `package.json` → 一次性 `npm_config_allow_git=all npm install` →
  **核对 lock resolved commit** → 全量门禁 → 提交（含 lock）推送。
- 排查视觉残留先看两个时间戳：`dist/assets/*.css`（本仓 build 时间）vs
  `node_modules/@iotgit/hmi-core/dist/`（依赖安装时间）——后者新就必须重 build。
- rs-iot 侧要求：历史查询（BI 大屏）依赖 rs-iot 以 `--features history` 构建运行
  （2026-12-02 事故记录见 `~/iot-git/docs/warden-guide.md` 与 `AGENTS.md` 数据采集面节）。
