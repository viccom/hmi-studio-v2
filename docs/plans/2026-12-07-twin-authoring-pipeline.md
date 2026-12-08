# 2D 组态即孪生：让非开发人员零代码出高质量 3D

> 状态：方案（**未实施，待开工**；4 项待定事项已于 2026-12-07 全部拍板）。2026-12-07。承接 `2026-12-07-sim-backend.md` 与孪生集成（R49–R53）。
> **二轮审查（2026-12-07，对照代码现状逐条实测）的发现与处置见 §8；正文已按其结论订正，被推翻的条目保留编号并标注"已撤销"。**
> 勘误对照表见 §8-12，文档自身的结构修复见 §8-13，拍板结果见 §8 末尾。
> 目标读者：维护 hmi-core / hmi-studio-v2 的开发；最终受益者是不写代码的画面组态人员。
> **术语**：图元 / 图元孪生语义 / 模型键 / 模型构造器 / 模型实例 / 覆盖表 / 实例覆写 / 灰盒 / 清单四类，见 [`docs/twin-glossary.md`](../twin-glossary.md)（写文档与对话一律用表里的词）。

## 1. 现状（实测，非推测）

内核 `projectTwin(doc, { classify })` 是通用的"读法"引擎：像素换米、盒子落地、连线成折线、
点位成状态。**它不认识任何具体图元**——"这个图元是什么"全由宿主传入的 `classify` 决定。
所以"任意 2D 画面自动出 3D"在内核层面不存在，也没有激活开关；能不能出、出得好不好，
取决于三件事：图元库是否自带 3D 语义、画面是否按契约组态、宿主是否接好了数据。

用 v2 现有的 `classifyTwin` 实测：

| 对象 | 结果 | 说明 |
|---|---|---|
| 注册图元 60 个 | 18 → 设备、1 → 区域、41 → 展示件、0 → 未判定 | 自带图元库已全覆盖（60 = 过程设备 6 + 阀门管件 7 + 仪表计量 5 + 电气与操作 6 + 导航与趋势 3 + 工业功能件 13 + BI 数据图表 20） |
| 行业包图元 142 个（112 `hp-*` + 30 `pi-*`） | 全部未判定 | 行业包不带孪生语义；它们**已注册进左面板、可拖入画面**，但存量画面一处未用 |
| `twin-demo-pump` | 7 设备 / 6 管线 / 1 区域 | 唯一按契约组态的画面 |
| iot 水单元 / demo A | 8 设备 / **0 管线** | 设备能投，管线是 `ah-pipe`（装饰件，永不投影） |
| iot 燃气单元 / catalog 陈列室 | 5 / 18 设备，0 管线 | 同上 |
| 家庭三表 6 张（`home*`） | 0–2 设备，0 管线 | `home-tabs` 水表 / 燃气两张各有 1 个被隐藏的图元（`hidden`） |
| iot L1 总览 / 电单元 / 环境单元、10 张 faceplate、两张 BI 站点、demo B、home-faceplate | **0 设备** | 主体是 KPI 卡片/仪表盘等展示件 |

**改动前基线（2026-12-07 探针实测）**：把 `src/screen-assets/` 的全部构建函数跑一遍得到 **28 份画面文档**
（仿真种子 23 份 + `home-tabs` 3 份 + `home-faceplate` + `bi-station`），用现有 `classifyTwin` 投影：
**未判定 0 个**，未投影合计只有 2 条 `hidden`。原文说的"16 张工业画面"不准，以 28 为准。
这份基线要在阶段 0 固化成用例（§4），作为之后每个阶段"存量不破坏"的机械判据。

编辑器（`MtEdit`）已有/缺失的能力，逐项读码确认：

| 能力 | 状态 | 依据 |
|---|---|---|
| 连线端点吸附到设备边中点并写锚点 | **已有** | `main-panel` 的 `onAdsorbPointMouseEnter` 写 `bind_anchors` + `point_position`；模板 62、69–70 行接通。不受 `canvasCfg.adsorp` 开关控制（那个只管拖图元时的对齐），只看拖端点手柄时的 `intention` |
| 绑定面板把点位绑到图元属性 | **已有** | `BindPanel` 列出 `item.props` 的顶层键（`props.<key>.val`），可手建触发器；不提供 `bind_mapping` |
| 绑定到孪生角色路径（运行位 / 液位 / 读数） | **缺** | 运行位载体 `props.animation.val` 对 7 个设备图元（电机 + 5 种阀 + 流量计）是图元**没有**的属性，读数载体 `props.text.val` 对 5 块仪表同理；面板只列已有属性 → 选不到。**而面板默认猜 `fill`**：颜色属性被点位直写**没有类型转换**（`applyPoint` 原值写入，渲染成 `<use fill="true">`），不加成对触发器时 2D 主体会变成黑色剪影 |
| 绑定进撤销栈 | **缺（现存缺陷）** | `BindPanel` 直改 `item.binds` 后不调 `commitHistory`；撤销栈按"影子快照 vs 当前文档"求差（`store/cache.ts:133`），下一次任何编辑的撤销会**连带抹掉绑定**。内核注释明说宿主面板改完要调它（`mt-edit/index.vue:413-417`）。读码结论，未在浏览器实跑 |
| 单个图元的 3D 属性（铭牌 / 朝向 / 隐藏） | **缺 UI，也缺写回通路** | 内核支持图元顶层 `twin3d`（R34）并有 `twinOverrideErrors` 校验（只校验形状、不限幅），保存与装载都原样保留（`tests/twin-override.test.ts:187`）；但没有任何编辑入口，**宿主也没有公开 API 能改编辑中的单个图元**（`MtEdit` 只暴露 `setImportJson` / `commitHistory`） |
| 编辑时实时看 3D | **缺** | 预览按钮是新开标签页看"已保存"版本；内核没有任何文档变化信号，宿主拿不到编辑中的文档。另：`MtTwinViewer` 每次文档变化**整场景重建**（新建 WebGLRenderer、重烘环境贴图、重分 4096² 阴影贴图、相机与点位值清零），见 K7 |
| 投影报告给出"怎么改"的建议 | **部分** | 有 6 个原因码（`unclassified / hidden / override-hidden / link-end-unbound / link-end-missing / degenerate`），条目只有 `{ id, reason }`、不带 tag；没有面向组态人员的行动建议 |
| 管线入口的命名引导 | **缺（且名字已被占用）** | 内核 `sys-line` 叫"自由连线"（另有 `sys-line-vertical`"自由连线-竖线"，`store/config.ts:6,91`）；而 v2 的 `ah-pipe` 标题**本来就是"工艺管线"**（`pipe.ts:17`，存量画面 29 处在用）——名字最像管线的那个图元恰恰永不进 3D |

> 说明：吸附能力是**读码确认**（处理函数存在且在模板接通），我没有在浏览器里亲手走一遍拖拽手势；
> 实施阶段第一步应先用浏览器把它走通。

## 2. 目标：组态人员的作者旅程（全程不写代码）

1. **从模板开始**：新建画面选"孪生模板"（已放好标题卡、KPI 卡、图例卡、区域框、四台设备、三条管线）。
2. **拖设备**：从左面板"过程设备 / 阀门管件 / 仪表计量"拖入——这些图元**自带 3D 语义**，落画布即可投影。
3. **连管线**：选系统组件里的"管线（进 3D）"，从一个设备的边中点拖到另一个设备的边中点，端点**自动吸附**。
4. **绑点位**：选中设备 → 绑定页 → 点位树里选点 → 属性下拉里带 **「3D 运行位」「3D 液位」「3D 读数」** 标记的选项一目了然
   （图元没有对应属性也列出，标"仅 3D"——这是 S1 + E1 的核心）。
5. **调 3D**：选中设备 → "3D 属性"页改铭牌文字、朝向 / 偏航、微调位置，或让它在 3D 里隐藏
   （**尺寸在 2D 的框上改**，3D 侧不另开一套）。
6. **边做边看**：编辑器右侧实时显示 3D（未保存也即时刷新），下方投影报告直接说
   "2 条管线没接到设备""这条线只画在 2D，请改用管线（进 3D）"。
7. **保存**：运行页并排 / 2D / 3D 即用；实时数据、告警、流动、铭牌全自动。

## 3. 要做的事

### 3.1 图元库（v2 `src/symbols/`）

| # | 改动 | 为什么 |
|---|---|---|
| S1 | **运行位载体不变，由绑定面板提供"角色项"**（2026-12-07 二轮改定）：`classify` 的角色路径保持 `props.animation.val`——8 个设备图元并不需要真的有这个属性，运行时点位只喂 3D、2D 不受影响；改的是 **E1**：`BindPanel` 的属性下拉把语义表里该图元的角色路径列为可选项，标「3D 运行位 / 液位 / 读数 · 仅 3D」 | 零图元改动、零内核改动、**2D 零副作用**、存量画面逐字节不变；与现有约定一致——`twin-demo` 的两台流量计就是这么绑的，`classify.ts` 文件头也早已这样规定。依据见下"S1 为什么这样定" |
| S1-old | ~~给 8 个图元补 `animation` 属性 + 影子链~~ **（已撤销，§7-A）** | 会触发 `symbol-lint` 的 `ANIM_CLASS` 门禁（8 个图元影子链全为 0，实测），须连带补 `<style>`、保证默认 paused 不改 2D 外观；成本与风险最高 |
| S1-fill | ~~运行位改读已有的 `props.fill.val`~~ **（已撤销，§8-1）** | 三个实测问题：① 颜色属性被点位直写**没有类型转换**，不加成对触发器时 2D 主体变黑；② `twin-demo` 的两台流量计只有 `animation` 绑定，改读 `fill` 后**丢失运行位**、管线不再流动，而现有 e2e 抓不到；③ demo A 的蝶阀 `fill` 绑的是告警点，会被误读成"运行" |
| S1-opt | （可选，非必需）**"运行位变色"一键模板**：给绑定加成对互斥触发器（`> 0` → 开色、`<= 0` → 关色），移植内核验证工程的 `runTriggers` | 这是 2D 反馈，不是 3D 的前提。**不要让组态人员手建单边触发器**：只配"开→绿"时关位留下 `fill="false"` 同样变黑；也不要用 `= 1` 判布尔点位（面板把阈值 `Number()` 化、`=` 走字符串比较，永不命中） |
| S2 | 每个设备图元定义旁声明孪生语义（`twin` 节：模型键/朝向/角色/占地预设），`classify` 改用内核 `makeRegistryClassify` 查表（`lookup` **按 tag 建索引**；`overrides` 保留为覆盖层，**可逐条迁移**——见 §7-E） | 语义跟图元走，不再维护一张平行的规则表；**新增图元自动可投影**。**二轮补三点**（`register.ts:116-131`）：① 解析顺序是 `overrides` → 注册项 `twin` 节 → 兜底 `classify`，**area / link / skip 三类仍由兜底 `classify` 处理**，所以 `classifyTwin` 不会消失，只是不再维护设备规则表；② 注册元数据只有 4 个占地预设，预设表达不了的（仪器站杆）留在 `overrides`；③ **非法的 `twin` 节被静默当作没有、不进报告**——v2 注册时要自己调 `validateTwinRegisterMeta` 拦下。类型上不必等 K5：宿主自定义扩展类型即可（内核验证工程先例 `verification/twin/symbols.ts:63`），`registerConfig` 展开时原样保留 |
| S3 | 行业包图元补孪生语义：**定选"在 v2 建覆盖表"**（`classify.ts` 的 overrides），不往 `packs/industry` 塞 `twin` 节 | 142 个行业包图元（112 `hp-*` + 30 `pi-*`）拖进画面后都是未判定；语义进 `packs/industry` 会与"内核不含行业词、语义由宿主注入"的原则冲突（§7-F）。**范围已定（2026-12-07）：只做 30 个 `pi-*`**；另 112 个 `hp-*` 同属行业包，靠 S5 兜底。存量画面一处未用，S3 对存量零影响 |
| S4 | `ah-pipe` 改名，把"工艺管线"这个位置让出来：标题改为"管线（仅 2D，带流向箭头）"（2026-12-07 已定名），指引里写明"要进 3D 请用系统组件里的管线（进 3D）"。**必须与 K2 同一批落地** | 它的标题**现在就是"工艺管线"**（`pipe.ts:17`；原文记成"管道"是错的），存量画面有 29 个 `ah-pipe` 实例。回归面：`iot-function-family.test.ts:37` 及其快照、`iot-screens.test.ts.snap`（28 处）、`demo-screen.test.ts.snap`（1 处）——生成器会拷贝注册表标题（`iot-screens.ts:63`）；已保存画面里的旧标题不变 |
| S5 | **兜底判定（B 档降级，2026-12-07 定）**：`classify` 对**未判定**的图元不再返回 `null`，而是返回兜底图元规则（`TwinSymbolRule`，`model: 'generic'`；**前置 K6** 的报告通道，否则"报告标注兜底"做不到）。`text-vue`、`ah-bi-*` 等**展示件仍显式 `skip`** | 新图元/第三方插件图元**永不凭空消失**：最差也是"标着 ID 的灰盒子 + 报告提示"。**判据（二轮补全）**：不需要"像不像设备"的启发式——展示件靠 `DISPLAY_ONLY` 名单与 `ah-bi-` 前缀挡住，其余**有 tag 而无规则**的一律兜底；**没有 tag 的图元**（图片、视频等纯媒体）判 `skip`。兜底规则必须带 `extents`（`TwinSymbolRule.extents` 必填），用 `twinExtentsOf('box')`。实测 28 份存量画面未判定为 0，S5 对存量零影响 |

**S1 为什么这样定（三轮沿革，均经实测）**

| 版本 | 做法 | 结论 |
|---|---|---|
| 初版 S1-old | 给 8 个图元补 `animation` 属性 | 撤销：触发 `symbol-lint` 的 `ANIM_CLASS`（§7-A） |
| 二版 S1-fill | 运行位改读已有的 `fill` | 撤销：2D 变黑 + 存量回归（§8-1） |
| **现版 S1** | 载体不变，面板把角色路径列为可选项 | **采用（用户已认可）** |

二版错在只搬了内核验证工程的一半：那边是"运行 / 液位绑到填充色 `--mt-hp-static`"，**外加默认勾选的"按运行位变色"触发器**
（`verification/twin/BindPanel.vue:30`、`:119-122`）——触发器负责把原值翻译回颜色。只绑不加，2D 就留着一个无效色。

现版成立的四条依据：

1. **写到图元没有的属性不碍事。** 运行时 `applyPoint` 的 `writePath` 按需创建路径（`src/data-plane/bindings.ts:70-79`），
   SVG 渲染把 props 逐个拼成 `<use …>` 的属性（`mt-edit/utils/index.ts:222-224`）；在没有对应 CSS 的图元上
   `animation="true"` 是惰性属性，**2D 不受任何影响**。
2. **已有先例与成文约定。** `twin-demo.ts:229,234` 的两台流量计只绑 `props.animation.val`，而 `ah-flow-meter` 没有
   `animation` 属性；`classify.ts:15-16` 的文件头早已写明"电机/阀类没有该属性——SVG 图元忽略未知 props，绑上只喂 3D"。
3. **读数角色是同一个问题。** 5 块仪表的读数载体是 `props.text.val`，它们自身都没有 `text` 属性——同一个面板改动一并解决。
4. **不碰 `fill` 就没有连带后果。** `roleFields` 取**第一条** `bind_attr` 匹配的 bind（`project.ts:87`）：`fill` 一旦成为
   运行位载体，任何"为了 2D 变色"再绑一次 `fill` 的操作都会抢走 3D 运行位；而内核的角色路径是单字符串
   （`types.ts:62`、`register.ts:79`），表达不了"animation 优先、fill 兜底"。

**对 S3 的含义**：142 个行业包图元只有 `--mt-hp-line` / `--mt-hp-static` 两个属性（**连 `fill` 都没有**）；
覆盖表里的角色路径同样写图元没有的 `props.animation.val` 即可，**同样不需要补属性**。
E1 的徽标**从语义表的 `roles` 反查**（导出一个 `twinRolesOf(tag)`），属性存在与否不影响标记。

**S5 的三层降级（内核已内置，S5 只补宿主侧兜底）**

内核里"找不到"分两层，后果完全不同：

| 层 | 触发 | 后果 | 现状 |
|---|---|---|---|
| ① 语义未判定 | `classify` 返回 `null` | 连设备都不算，进报告 `unclassified` | **S5 要改的**：改为兜底判定 |
| ② 模型键认不出 | 判成设备了，但 `model` 无对应构造器 | **自动落 `generic`**（0.8 m 高灰盒子），仍是一台设备 | **内核已内置**（`models.ts:309` 的 `default: return generic(item)`） |

模型键的取值链也是三级兜底（`project.ts:253`）：
`图元级 twin3d.model` → `规则的 model` → **图元的 tag 本身** → `generic`。

取值链（`project.ts:253`）：

```js
model: isNonEmptyString(ov?.model) ? ov.model : (rule.model ?? item.tag ?? 'generic')
```

**准确名词（三层，别混）**

| 层 | 名词 | 位置 |
|---|---|---|
| 2D 图元 | **图元**（symbol），`tag` 如 `ah-pump` | `src/symbols/*.ts` |
| 映射规则 | **图元孪生语义**（`TwinSymbolRule` / 注册期 `TwinRegisterMeta`），其 `model` 字段是**模型键** | 宿主 `classify.ts` |
| 3D 模型 | **模型**（`TwinModel`），由 `buildModel(item)` 按模型键分派 | 内核 `src/twin/models.ts` |

所以"准确映射关系"= **图元 tag → 孪生语义（含模型键）→ 模型构造器**；它**不是**"每个图元配一个模型"——
只要求①有判定；②模型键可以是 `generic`。

### 3.2 内核（hmi-core）

| # | 改动 | 规模 |
|---|---|---|
| K1 | **编辑器对外接口（三件套）**：① `MtEdit` 新增 `onDocChange`——对 `globalStore.done_json` 做 **deep watch** 后节流上报（如 200ms）；② expose `getDoc()`（返回 `serializeDocument` 的副本；首帧没有事件可等，必须主动取）；③ expose **按 id 读写图元**（如 `getItem(id)` / `patchItem(id, patch)`） | 小–中。宿主据此做"编辑时实时 3D"与"3D 属性页"。**三点必须照做（§8-4、§8-5）**：(a) 信号**不能挂在撤销提交上**——属性 / 事件面板的编辑与插槽直改都不提交历史，会漏；(b) 只有 ①② 时 E3 能做、**E2 做不了**——旁栏只拿得到 id，`item` 只存在于「绑定」tab 的插槽作用域里，且拖动 / 缩放会整体替换图元对象（`render-core/index.vue:172-183`）；(c) 宿主经 ③ 写入后要自己调 `commitHistory()`。emits 里的 `canvasChange`、`onItemResizeDone` 都是死声明——不要以为可用（§7-C） |
| K2 | **左面板系统项的显示名改由宿主决定**：内核新增 `leftAsideStore.setItemTitle(id, title)`（按图元 id 改任一已注册条目的标题，含系统组）；v2 用它把 `sys-line` / `sys-line-vertical` 显示为"管线（进 3D）" / "管线（竖向，进 3D）" | **原写法（内核里直接把"自由连线"改成"工艺管线"）不可行，两条实测否决（§8-2）**：① 内核有行业词门禁（`scripts/core-purity.mjs:46`），`工艺` 零容忍，`gate` / `build` 第 0 步就红；② 宿主没有改系统项标题的公开接口——`registerConfig` 对保留组直接拒绝、对其余组整组覆盖（`left-aside.ts:43-50`），所以现状下**改名只能在内核做**。新线的标题拷贝自注册项，**两条都要改**（漏了 `sys-line-vertical` 就不一致）。未采用的备选：内核直接改成不含行业词的中性名——更省事，但把行业味留在了通用内核里（2026-12-07 用户拍板：按推荐，用本接口） |
| K3 | （可选）投影报告条目增加 `hint` 字段（面向人的行动建议） | 小；也可全部放宿主。**现状**：条目只有 `{ id, reason }`、不带 tag，宿主按 id 回查文档即可自己出建议（E4 全放宿主），K3 可以不做 |
| K4 | **模型注册表（B 方案，2026-12-07 定）**：新增 `registerTwinModel(key, builder)` / `getTwinModel(key)`，把 `buildModel` 的 `switch` 改成分派：**先查注册表 → 再查内置 11 个键 → 落 `generic`**。宿主的 `modelBuilder` 注入点保留（优先级：`modelBuilder` 返回值 → 注册表 → 内置 → generic） | 让**插件包能自带 3D 形状**（对称于图元注册），不必改宿主代码 |
| K5 | **（后期）** 图元注册项类型放开 `twin?: TwinRegisterMeta`，让"装包即带 3D"成立 | 见 §4ter（阶段 4） |
| K6 | **投影提示通道**：`TwinLayout` 增 `notes: TwinNote[]`（与 `skipped` 平行的通用提示），`TwinItem` 增 `modelSource?: 'builtin' | 'registry' | 'host' | 'generic'`。报告渲染 `notes` + 兜底项 | **S5/S3/K4 都靠它才可观测**（当前报告只列 `skipped`，兜底项是"已投影"的，根本不出现在报告里——见 §7-B） |
| K7 | **（建议）`MtTwinViewer` 文档变化时不整场景重建**：现在 `watch(layout)` 每次都 `scene.dispose()` 后重来——新建 WebGLRenderer、重烘 PMREM 环境、重分 4096² 阴影贴图，并**清空相机、选中、点位值与 KPI**（`mt-twin-viewer.vue:204-217`） | E3 实时预览的前置（§8-6）。按 200ms 推文档 = 每秒 5 次建 / 销毁 WebGL 上下文（代码推断，未实测）。退路：宿主侧改成"拖动结束、停顿 600ms 后才推"，内核侧至少**保留相机与点位值** |
| K8 | **（可选，阶段 3）左面板条目的说明字段**：注册项加可选 `description`，渲染进悬停提示 | 内核左面板每个条目**只渲染缩略图**，标题只在悬停提示里（`layout/left-aside/index.vue:17-56`）——"图元库 3D 语义小字"要显示出来，要么靠 K8，要么把提示并进 `title` 文案（会连带改新建图元的标题与快照）（§8-9） |

**K4 的细节与优先级（已核实的事实）**

- 现状：`src/twin/models.ts` 的 `buildModel(item)` 是**硬编码 `switch`**，无注册表（`grep registerTwinModel\|MODEL_BUILDERS` 零命中）。
- 现有注入点：`TwinSceneOptions.buildModel?: TwinModelBuilder`，签名 `(item: TwinItem) => TwinModel | null | undefined`（返回 `null` 退回内置）；`MtTwinViewer` 用 `:model-builder` 传入。
- 可复用面：`./twin` 子入口 `export * from './blocks'` 导出全部建模构件（`mesh`/`spinner`/`beacon`/`easedLevel`/`plinth`/`pipeStub`/`flange`/`motorBody`/`coupling`/`ladder`…）+ `MAT` 材质 + `TwinModel` 类型 —— 写自定义模型**不需要碰内核源码**。
- K4 之后的解析顺序（四级，越前越优先）：
  1. `TwinSceneOptions.buildModel`（宿主函数式注入，运行期最强）
  2. **注册表**（K4 新增；插件包 `registerTwinModel('compressor', fn)`）
  3. 内置 11 个键（`pump`/`fan`/…/`switch`）
  4. `generic` 灰盒子（S5 的兜底）
- 重名策略：后注册覆盖先注册；`registerTwinModel(key, null)` 显式注销（便于测试与热更）。

### 3.3 编辑器宿主（v2 `EditView` / `BindPanel`）

| # | 改动 | 为什么 |
|---|---|---|
| E1 | **绑定面板角色项 + 徽标**（承载 S1）：① 属性下拉 = 图元已有属性 ∪ **语义表里该图元的角色路径**（没有该属性也列出），后者带「3D 运行位 / 液位 / 读数」徽标和"仅 3D、不影响 2D"小字；② 默认选中改为运行位载体（现在默认猜 `fill`，一点"添加绑定"就把设备变黑）；③ 选了颜色属性而点位不是颜色时给一句提醒；④ 每次改绑定 / 触发器后调 `editRef.commitHistory()` | 组态人员不需要知道"animation 就是运行位"，更不该被 `fill` 的默认值带进坑（§8-1、§8-5）。复用现有 `#deviceBind` 插槽，只改 v2 自己的 `BindPanel`。**角色路径直接从 `classify.ts` 的规则表反查**（导出 `twinRolesOf(tag)`），不另建映射——§7-H 担心的"临时真源"并不存在；S2 落地后换数据源即可 |
| E2 | **"3D 属性"页**：按"会不会让 2D/3D 脱钩"分档给控件（表见下）；经 **K1 的写图元接口**写入图元顶层 `twin3d`，用内核 `twinOverrideErrors` 校验形状 | 内核 `twin3d.extents` 只改挂接 / 铭牌 / 选中环、**不改模型本体**（`project.ts:214-220`：模型的 `w/d/h` 取自 2D 盒子 × scale，`extents` 只流向 `hx/hz` 与 `top`）；手改占地会让两套尺寸并存，与"两侧一致"的既有要求冲突（§7-G） |
| E3 | **并排实时 3D 预览**：编辑器右侧可开关的 3D 窗格，数据源是 `onDocChange`；**推送节奏是"拖动结束 / 停顿后去抖"，不是固定 200ms**（原因见 K7）；带"演示数据"开关（复用仿真曲线 `valueAt`；**注意** `src/mock-backend/realtime.ts` 现在 import 了 `iot-catalog`——那个目录模块自身零依赖，vite 下可跑，只是把设备表打进了编辑页包；要更干净就把 `valueAt` 抽到独立的无依赖模块，见 §7-D），让作者看到运行 / 流动 | 所见即所得，是"高质量"的关键——不靠保存后猜 |
| E4 | **投影报告（编辑器版）**：在预览窗格下方列出未投影项与行动建议 | 把"为什么我的设备没进 3D"变成可操作提示 |
| E5 | 预览按钮保留（新标签页看已保存版本） | 不变 |
| E6 | **运行页的"投影质量"提示**：状态栏加一个可点小角标（有兜底 / 未注册模型时着色），点开是投影报告 | 兜底、模型键未注册、插件语义错**只在编辑器 / 浮层可见**；线上画面退化了没人知道（§7-J）。**"有兜底"的着色依赖 K6**，所以 E6 归阶段 3；阶段 2 可先出"有 N 个未投影"的只读角标（viewer 已暴露 `layout`，宿主读 `layout.skipped` 即可，不必再投影一遍） |

**E2 的控件分档（2026-12-07 细化；二轮订正了偏航一行的上限）**

| 项 | 给不给 | 边界与理由 |
|---|---|---|
| 铭牌文字 | **给** | 纯 3D 侧表现，不动 2D |
| 朝向 `orientation` | **给** | `elevation` / `plan` / `inline` 三选一；它决定 2D 盒子的高读到 3D 的哪一维（`project.ts:214-216`），从而**同时改模型本体、占地读法与挂接面**——UI 要给一句话说明 |
| 附加偏航 `yawDeg` | **给，放开到 ±180°** | 纯 3D 侧、不动 2D（§8-7）。**不能限 ±45°**：内置泵模型的吸入口朝 +x，来水方向相反时就需要 180°——`twin-demo` 自己的两台泵写的正是 `yawDeg: 180`（`twin-demo.ts:206,211`，有单测锁定）；限 45° 等于让组态人员在 UI 里做不出演示画面。"改 2D 的旋转角"也替代不了：那会把 2D 图元本身转过去 |
| 平移 `offset.x/z` | **给**，UI 限 **±1 m** | 它**同时挪动挂接点与铭牌锚点**（管线端点跟着走）；**UI 必须提示**，报告标注"此图元有 3D 位移覆写" |
| 在 3D 隐藏 `hidden` | **给** | 简单可逆；内核已有 `override-hidden` 原因码，报告自动标注 |
| 改占地 `extents` / 尺寸 | **不给** | 唯一会让"2D 盒子"与"3D 占地"两套尺寸并存且互相矛盾的项目；要改尺寸就改 2D 的框 |
| 模型键 `model` 覆写 | **第二阶段不给**（后期可选） | 属于"图元语义"（S2），应由图元定义声明；允许单实例改会让语义两处真源。**注意区分**：本文拒绝的是**单实例**覆写；**图元级映射**（全局改某图元的模型键、可恢复默认）是另一件事，规划见 `docs/plans/2026-12-08-twin-model-authoring.md` §4.2（该文 2026-12-08 立项：映射关联 + 几何拼装 + GLB 导入） |

**E2 的写回校验**：每次改动调内核 `twinOverrideErrors(override)`，非法值**不入档**并就地提示。注意它**只校验形状、不限幅**
（`offset` / `yawDeg` 只要求有限数，`label` 只要求非空，`override.ts:104-112`）——上表的 ±1 m 是宿主 UI 自己要守的界。

**E2 的"复原"入口**：必须给"清空本图元 3D 覆写"一键（等价于删掉图元顶层的 `twin3d`），否则用户改坏了只能改文档。

**E2 的写回通路**：`twin3d` 必须写进**编辑器里的那份文档**（经 K1），不能只在宿主旁路里存一张覆写表——否则编辑器的 JSON 导出、
"存为符号"以及保存前的任何校验都看不到它。保存与装载都原样保留顶层 `twin3d`（`tests/twin-override.test.ts:187`）。

**3D 的数据流（实测链路，回答"2D 绑定是否自动传给 3D"）**

```
2D 图元的 binds[].bind_id/bind_attr
   └─ 内部 projectTwin 的 roleFields()：按规则的 roles[role] 匹配 bind_attr，
      取出该 bind 的 bind_id → TwinItem.fields[role]        （project.ts:264）
        └─ 宿主把点位值写进 PointStore（与喂 2D 的同一张表）
             └─ deriveTwinState(item, values) 读 item.fields[role] 取读数
                → TwinLive（state,running,level,value,alarm）  （state.ts:15；running = 绑了 run 点位
                   且质量为 good 且值 > 阈值，true / 1 / '1' 都算）
                   └─ 每帧 scene.frame 调 e.model.update(dt, t, e.live)（scene.ts:249）
                      → 模型自己决定叶轮转/液位涨/阀杆动
```

**结论：是同一套机制，而且 2D 的绑定是"自动"传到 3D 的**——因为
`roleFields()` 是**从 2D 图元的 binds 里按 `bind_attr` 反查**得到点位的；组态人员在绑定 tab 选的点位，
只要那个 `bind_attr` 命中规则的 `roles`（如 `props.animation.val` → run），3D 就自动拿到。
**不需要额外设置**。唯一的两个前提：① 图元有孪生语义（S2/S5 保证）；② 绑定用的属性路径是角色约定里的那几个
（**属性本身存在与否不重要**——图元没有这个属性时照样能绑，见 S1）。

### 3.4 模板与文档

| # | 改动 |
|---|---|
| T1 | "孪生模板"画面：加入新建画面流程（空白 + 模板二选一），seed 进仿真后端。**现状**：新建是对话框（`ScreenListView.vue:96`、`EditView.vue:228-244`），核心是 `lib/screen-create.ts:16-34` 的"探测到 404 才放行 → PUT 空白画面"，**没有模板概念**。做法：对话框加"从模板创建"，PUT 的是 `buildTwinTemplateScreen()` 而不是 `blankScreen(id)`。模板内容统一为 **4 设备 / 3 管线 / 1 区域**（与原型一致；§2 第 1 步原文写的"两台设备、一条管线"作废），并预绑仿真点位——一打开就是"会动"的 |
| T2 | 一页《孪生画面组态指引》（面向组态人员，图文，放 `docs/`）：三步 + 常见问题（管线没接上 / 设备没动 / 读数不显示）。**二轮补入"陷阱清单"（都有代码依据，见 §8-10）**：① **复制粘贴会清掉连线的锚点**——粘贴后必须重新拖端点吸附；② **把被连线挂着的设备成组、而那条连线不在选择集里**，连线的锚点会被清空；③ **设备进了组合后 2D 绑定不生效**（3D 仍会投影）——孪生画面里不要把设备成组；④ **子画面里的图元不进 3D**；⑤ 不要指望把点位绑到颜色属性上让它"自己变色"（见 S1-opt） |

### 3.5 存量画面（可选）

iot 工艺画面的设备已能投影，但管线用的是 `ah-pipe`，所以没有管路。两个选项：
(a) 生成器把工艺线改画成 `sys-line`（2D 外观需重新核对）；(b) 保持现状，靠投影报告提示，
新画面一律按指引做。建议先 (b)，有需求再逐张改。

## 4. 实施顺序与验收

> 二轮重排（§8-11）：新增**阶段 0**（执行前置）；S5 归阶段 3（依赖 K6）、E6 归阶段 3（着色依赖 K6）；K3 定为可选。

**阶段 0 —— 执行前置（不做完，后面全是沙上建塔；二轮新增）**

| # | 事项 | 为什么是前置 |
|---|---|---|
| 0.1 | **内核未提交的改动先落地**：R49（编辑器绑定角标）、R50（孪生视图背景 / 俯视 / 区域平台三个注入项）及两份未跟踪的测试（`tests/editor-bind-badge.test.ts`、`tests/twin-areas.test.ts`），目前**只存在于主克隆（CRLF 检出）的工作区**；LF 工作区 `hmi-core-twin` 还停在 `aedc8fb`。要在 LF 工作区提交 src + dist + CHANGES，过 `npm run gate` | 内核门禁第 0b 步在 CRLF 工作区必红；所有 K 项都建在这批改动之上 |
| 0.2 | **内核发版 + v2 升级**：打 `v0.16.0`（`package.json` 的版本已是 0.16.0，但没打 tag）并推送；v2 按其 AGENTS 的三步升级（改 `package.json` → `npm_config_allow_git=all npm install` → 核对 lock 的 `resolved` 指向 tag 的 commit） | **现状是致命的**：v2 的 `package.json` 与 lock 钉的都是 `#v0.15.0`，而 **v0.15.0 里根本没有 `./twin` 子入口**；现在能跑，全靠一份 `--no-save` 装进来的本地 0.16.0 包。任何人按声明文件全新安装，typecheck 与 build 都会失败（§8-3） |
| 0.3 | **两仓的未提交工作落定**：v2 有 17 个改动 + 19 个未跟踪项（R49–R53 的全部孪生工作） | 方案的每一步都建在这些改动之上 |
| 0.4 | **固化基线用例**：把 §1 的"28 份存量画面的投影结果"写成快照用例——每张画面的设备数 / 管线数 / **每台设备的 `fields`** | "存量不破坏"要有机械判据；只比投影报告抓不到 §8-1 那种回归（§8-8） |
| 0.5 | **浏览器走通三条手势并录证**：① 拖连线端点到设备边中点吸附；② 加一条绑定 → 做一次可撤销的编辑 → 撤销，看绑定是否被抹掉；③ 复制粘贴"设备 + 管线"，看锚点是否丢失 | 三条都是读码结论，尚未实跑；②③ 若复现，E1 与指引要带着对策开工 |

验收：v2 在干净 clone 上 `npm install && npm run typecheck && npm run build` 通过；基线用例绿。

**阶段 1 —— 打通零代码闭环**（S1、E1、S4 + K2、T1、T2；可选 S1-opt）
验收：一名不了解代码的人只看那一页指引，从"孪生模板"出发，30 分钟内做出
≥5 台设备、≥4 条管线、投影报告零缺漏的画面；保存后运行页并排可见实时状态与流动。
绑定后随手做一次编辑再撤销，**绑定仍在**。

**阶段 2 —— 所见即所得**（K1、K7、E2、E3、E4）
验收：编辑器内未保存即可见 3D；拖动过程中预览不卡死、相机不跳回；改铭牌 / 偏航即时生效；
报告能指出未连接的管线与只画在 2D 的管线；`twin3d` 经"保存 → 刷新"仍在。

**阶段 3 —— 结构与覆盖**（K6 + S5、S2、S3、K4、E6；可选 K3、K8 及 3.5）
验收：新增一个设备图元并声明 `twin` 节后，不改 `classify` 即可投影；行业包图元全部有判定；
`registerTwinModel('my-symbol', fn)` 注册的形状能在运行页出现；未知图元以灰盒出现并在报告里被标注。

**阶段 4 —— 装包即带 3D（后期）**（K5，依赖 K4 与 S2）
验收：一个第三方图元包 import 后，**既不注册模型键也不改宿主语义表**，其图元就在 3D 里出现正确形状。

---

**每个阶段共用的验收（§7-I，二轮加严）**：

- **v2 全量门禁**：`npm run typecheck`（0 错误）/ `npm test` / `npm run build` / `npm run e2e`（需 rs-iot 存活）/
  `npm run e2e:sim`；改了内核消费面时 e2e 必跑（尤其 `symbol-groups`、`reg-combin`）。
- **内核改动的交付纪律**（K 项适用）：实现 + 用例 + `CHANGES.md` 的 R 批次登记；新增导出登记
  `tests/exports.test.ts` 快照；新 prop 的默认值 = 旧行为；src 改完重建并同批提交 dist（LF 工作区）；
  `purity` / typecheck / test / `gate` 全绿；打 tag 后**同批**升级 v2。
- **存量不破坏**：现存 e2e 全绿；**基线用例逐字段一致**（设备数 / 管线数 / 各设备的 `fields`），
  有差异则逐条解释并同步更新基线。
- 补对应自动化用例（尤其 E1 / E2 / E3 的浏览器用例，锁住"不写代码也能做出来"）。
  注意 v2 的 `BindPanel` 与内核 3D 的 `BindingPanel` **共用 `.bind-panel` 类名**
  （`e2e/scene3d-roundtrip.spec.ts` 用的是后者）——新用例的选择器要限定容器。

---

## 4bis. 落地方案：A —— 增量向导（**已定**，2026-12-07）

### 4bis.1 与现有编辑器的关系（实测）

| 项 | 实测事实 | 对方案的含义 |
|---|---|---|
| `MtEdit` 对外插槽 | **只有 1 个：`#deviceBind`**（`index.vue:72`；v2 已用它替换绑定 tab）。作用域只有 `{ item }`——选中图元的响应式对象，**没有回调**；仅在**单选顶层图元**时渲染（`right-aside/index.vue:4`） | E1 可以完全落在宿主侧（改 v2 的 `BindPanel`），**不动内核**；但 E2 在旁栏里拿不到 `item`（见 K1） |
| 右侧面板 tab | 内核自带「配置 / 事件 / 绑定」三个 tab（`select-item-setting.vue:3,92,98`） | 想做"编辑器内第 4 个 tab"要**扩内核插槽面** |
| `MtEdit` emits | 共 8 个：`onPreviewClick/onReturnClick/onSaveClick/onThumbnailClick/onHelpClick/onSelectionChange` 会触发；**`canvasChange`、`onItemResizeDone` 是死声明** | **没有 `onDocChange`** → E3 实时预览的前置是 K1。`onSelectionChange` 的载荷是 **id 数组**（`string[]`），不是图元对象 |
| `MtEdit` expose | 只有 `setImportJson`（整份替换）与 `commitHistory`（把宿主直改记进撤销栈，R42） | **没有按 id 读写图元的接口** → E2 写 `twin3d` 的前置是 K1 |
| 文档变化信号 | **没有**：无事件总线、无提交钩子、无对文档的 watch；撤销历史靠 16 处显式 `addHistory()`，而属性/事件面板编辑与插槽直改**都不提交历史** | K1 不能挂在撤销提交上，要直接 watch 文档 |
| 编辑中文档可及性 | 主出口只导出 `MtDzr / MtEdit / MtPreview / leftAsideStore`；包是单文件打包，`dist/components/**` 只有 `.d.ts`、没有逐模块 JS——**深引 `globalStore` 根本做不到** | 不在宿主侧绕过；按 K1 正式加接口 |
| 拖连线吸附锚点 | `main-panel` 的 `onAdsorbPointMouseEnter` 写 `bind_anchors` + `point_position`，模板 69–70 行接通 | **②连管线本来就是现有能力**，只是入口名字不直观 |
| 绑定 tab 可绑属性 | `BindPanel` 只列 `item.props` 的顶层键；角色路径对应的属性多数图元没有（7 个设备缺 `animation`、5 块仪表缺 `text`） | **③绑点位本来就是现有能力**，但缺的不只是提示——**角色路径在面板里根本列不出来**，得由 E1 补上 |
| 图元 3D 语义 | 只在宿主 `src/twin/classify.ts` 的规则表里 | **①拖设备本来就是现有能力**，缺的只是界面上把语义显示出来（左面板只渲染缩略图，见 K8） |

**结论：四步里有两步半是"已有能力 + 缺提示"，真正的新增只有两处——右侧实时 3D 预览、3D 属性编辑。**
所以 A 不是新做一个编辑器，而是**在同一编辑器上叠一层可选向导**：

- 现有组态方式**逐字节不变**：老用户照旧拖图元、连线、绑点位；
- 新增的是**提示与入口**：图元语义小字（元数据）、绑定属性徽标、管线入口的显示名、3D 预览与报告；
- 向导**不需要用户主动开启**，也不阻断任何既有操作；用户可以完全不看它。

### 4bis.2 A 的落点（"独立 vs 增量"逐项）

| 项 | 性质 | 落点 | 动内核？ |
|---|---|---|---|
| 图元库 3D 语义小字 | 增量（元数据） | `src/symbols/*.ts` 图元定义；**显示要靠 K8**（内核左面板只渲染缩略图，标题只在悬停提示里）或并进 `title` 文案 | 是（K8，可选） |
| 绑定面板角色项 + 徽标 | 增量（提示） | v2 `BindPanel.vue`（经现有 `#deviceBind` 插槽）：属性下拉里**增加**语义表给出的角色路径（图元没有该属性也列出，标「仅 3D」）并加徽标；改完调 `commitHistory` | 否 |
| 管线入口的显示名 | 增量（措辞） | v2 用内核新接口 `setItemTitle` 给两条系统线起名（K2）；v2 同步改 `ah-pipe` 标题（S4）——两者必须同批落地，否则左面板里同名的"管线"分不清哪个进 3D（§8-2） | 是（K2 的小接口） |
| **右侧实时 3D 预览** | **独立** | `EditView` 加一块 pane（现有 `MtEdit` 原样保留在左侧） | **是（K1 接口；重建成本见 K7）** |
| **3D 属性编辑页** | **独立** | 同上 pane 内的 tab；经 K1 的按 id 写图元接口写 `twin3d` | 否（但依赖 K1） |
| 投影报告（编辑器版） | 独立（只读展示） | 预览 pane 下方 | 否 |
| 孪生模板画面 | 增量（数据） | `src/screen-assets/` + 新建流程 | 否 |

即：**只有右栏那两块是"相对独立"的新增；其余全部是在当前基础上加向导式提示。**

### 4bis.3 被否决的替代方案

| 方案 | 内容 | 否决理由 |
|---|---|---|
| B. 编辑器内部向导 | 把 3D 属性做成 `MtEdit` 第 4 个 tab（现有 配置/事件/绑定 三个）、3D 预览嵌进画布区 | 当前只有 `#deviceBind` 一个插槽 → 必须**扩内核插槽面**（改 `select-item-setting.vue`、画布区加插槽），内核改动与回归面显著大于 A；收益（"更一体"）不足以抵消 |
| C. 新模式 | 新建"孪生组态"模式与现有编辑器并列 | 维护两条线、双份 bug 面；现无此必要 |

### 4bis.4 原型

交互原型（单文件、无外部依赖，可直接浏览器打开）：
[`原型/孪生组态编辑器原型.html`](../../原型/孪生组态编辑器原型.html)

它把 A 的形态画了出来：左图元库（带 3D 语义小字）、中 2D 画布（原有拖拽/连线）、右栏 3D 预览
+ 绑定 / 3D 属性 / 投影报告三个 tab，顶部"旅程 1→4"提示当前做到哪一步。
原型中的拖拽、绑定、报告都是**真实计算**（同一份文档 → 投影 → 3D），不是假交互。
已实测：载入模板得 4 设备/3 管线/1 区域/0 未投影；拖入设备 3D 即现；绑定后 3D 叶轮转、
液位升降、管线流动；1440/1024/768 三宽度无横向溢出；控制台零错误。

### 4bis.5 A 的验收（在阶段 1/2 之上补充）

1. 老流程回归：完全不碰新增提示，用老办法组态一张画面，**行为与改动前一致**（现存 e2e 不变）。
   唯一的可见变化是左面板悬停提示里"管线"的名字换了主人（K2 + S4）——没有任何测试断言这两个标题，
   但老用户按名字找图元会拿到不同的东西，指引里要写明。
2. 向导闭环：只用新增提示，不读任何代码文档，做出投影报告零缺漏的画面。
3. 内核改动面：K1（`onDocChange` + `getDoc` + **按 id 读写图元**）+ K2（按 id 改标题的小接口）；**插槽面不动**。
   （二轮审查订正：原写"仅 `onDocChange` + 一行 title"——只读接口做不出 E2，见 §8-6。）

## 4ter. 阶段 4：装包即带 3D（K5，后期）

### 4ter.1 现状与缺口（实测）

| 项 | 事实 |
|---|---|
| 图元注册项类型 | `ILeftAsideConfigItemPublic`（`store/types.ts:26`）**没有 `twin` 字段**：只有 `id/title/type/thumbnail/svg/props/events/ports/width/height/model_json/combin_json/alt_move` |
| 图元包如何进宿主 | `packSymbols()` 从 `@iotgit/hmi-core/packs/industry` 取条目并 `registerConfig` 进左面板；插件包经 `plugin-loader` 的 `registerSymbol` 收集后**聚合一次**注册（同名覆盖） |
| 语义从哪来 | 目前**只在宿主** `src/twin/classify.ts`（或注册期 `twin` 节 + `makeRegistryClassify`，见 S2） |
| 结果 | 第三方图元包要进 3D，**必须由宿主补语义表**（改宿主代码），做不到"装包即用" |

### 4ter.2 K5 要做的三件事

1. **类型放开**：给 `ILeftAsideConfigItemPublic` 加可选 `twin?: TwinRegisterMeta`（内核 `twin/register.ts` 已有该校验：`validateTwinRegisterMeta`，含 `preset`/`roles` 路径/`levelRange` 白名单）。
   ——这是**破坏性最小**的改法：可选字段，老图元零影响。
2. **语义来源优先级**（S2 已建 `makeRegistryClassify`，K5 补插件面）：
   宿主 `overrides`（最强）→ **图元注册项自带的 `twin` 节**（K5）→ 宿主 `classify` → S5 兜底 `generic`。
3. **模型随包走**：插件包在 import 时调用 `registerTwinModel(key, builder)`（K4 的注册表）；
   包内图元的 `twin.model` 写的键即指向它。**图元与模型同包发布**，宿主零配置。

### 4ter.3 一个插件包的完整形态（示意）

```js
// my-pack/index.js —— 第三方图元包，宿主只 import 它
import { registerTwinModel } from '@iotgit/hmi-core/twin'
import * as THREE from 'three'

// ① 自带 3D 形状（复用自己的 three 代码，或内核 ./twin 的 blocks 构件）
registerTwinModel('compressor', (item) => ({
  group: buildCompressorGroup(item),          // THREE.Group
  spinners: [], lamps: [], liquids: [],
  update: (dt, t, live) => { /* live.running 驱动 */ },
}))

// ② 图元条目自带孪生语义（K5 的类型放开后这一节才合法）
export default [{
  id: 'my-compressor', title: '螺杆压缩机', type: 'svg', thumbnail: '...', svg: '...',
  props: { fill: { title: '主体色', type: 'color', val: '#8a939d' },
           animation: { title: '旋转动画', type: 'switch', val: false } },
  twin: { model: 'compressor', orientation: 'elevation', binding: 'state',
          roles: { run: 'props.animation.val' }, extentsPreset: 'box' },
}]
```

宿主侧：`import myPack from 'my-pack'` → `registerSymbol` 每项 + 包内 `registerTwinModel` 已自动执行。
**结果：拖入「螺杆压缩机」，3D 里直接是压缩机**，宿主没写一行语义。

### 4ter.4 为什么放后期

- **依赖前置**：没有 K4（模型注册表）就没有"模型随包走"的落点；没有 S2（语义挪到图元旁）就没有 `twin` 节的读取路径。
- **需求未验证**：当前只有内部图元，宿主语义表够用；过早放开会引入"插件自述语义错误"的排查面。
- **改类型有影响面**：`ILeftAsideConfigItemPublic` 是公开类型，虽然只加可选字段，仍需过一次全量回归 + 消费仓核对。

### 4ter.5 风险

- **插件自述语义不可信**：`twin` 节来自包，`validateTwinRegisterMeta` 只能校验形状合法性（preset 名、路径形态、量程升序），**校验不了语义正确**（比如把液位绑到开关量）。缓解：投影报告把"来自插件自述"的条目单独标注。
- **模型与图元版本漂移**：包升级改了模型键名但没同步 `twin.model` → 落 `generic`。缓解：报告标注"模型键未注册"。
- **同名覆盖顺序**：`registerConfig` 与 `registerTwinModel` 都是后装覆盖，多包冲突时行为需在文档中明确（当前：后装胜）。

## 5. 不做

- 不让 `ah-pipe` 自动变成 3D 管路（它没有锚点与走向，推断不可靠）。
- 不在内核内置任何行业词表或具体图元语义（内核保持"只管怎么读"）。
- 不做"任意画面一键转高质量 3D"的自动重排——3D 的布局来自 2D，2D 乱则 3D 乱。

## 6. 风险

- **吸附手势的可达性**：能力存在但藏在"拖连线端点手柄"里，新人不易发现；指引与报告提示必须到位，必要时加"连接两台设备"的快捷操作。
- **`twin3d` 的保存往返**：内核有往返用例（`tests/twin-override.test.ts:187`），v2 的保存链也不剔顶层字段；仍需在编辑器里实测一次"保存 → 刷新 → 3D 属性仍在"。
- **实时 3D 的性能**：viewer 每次文档变化整场景重建（K7）；K7 落地前只能靠宿主侧去抖兜着，大画面（上百图元）下拖动时的体验没有把握——阶段 2 开工前先拿一张 100 图元的画面实测。
- **左面板的同名条目**："工艺管线"现在就有两处（`ah-pipe`、行业包的 `pi-line-process`）；叫法已定（§8-2），风险落在执行上——K2 与 S4 **必须同批**，漏一个就是两个名字相近的"管线"并存。
- **环境**：本机 GitHub SSH 不通，内核发版（阶段 0.2）与 v2 刷 lock 需要用户在场处理；v2 的 e2e 依赖 `CHROME_PATH`
  （`playwright.config.ts:15` 的默认值是另一台机器的路径）与 rs-iot 存活。

---

## 7. 深度审查发现（2026-12-07 自查，逐条实测）

审的是"照这份方案开工会不会踩空"。结论：**2 处硬伤（按原文做会当场失败）、3 处漏洞（做得出来但会返工）**。

### A（硬伤）S1 会直接踢爆 `symbol-lint` 门禁

- `src/symbols/symbol-lint.ts:50`：`if (s.props?.animation && (!svg.includes('use[animation="true"]') || !svg.includes('animation-play-state: var(--ah-run'))) errs.add('ANIM_CLASS')`
- 实测 8 个待补图元（motor / gate-valve / butterfly-valve / check-valve / ball-valve / safety-valve / solenoid-valve / flow-meter）**影子链全为 0**；合规样本 `pump-centrifugal` 为 1。
- 而 `symbol-lint.test.ts` 对 `allSymbols()` **全量循环**断言 `errs === []` → **加属性 = 门禁红**。
- 处置：**不再补属性**。一轮时改成了"运行位绑已有的 `fill`"，二轮审查又把它否了（2D 变黑 + 存量回归，§8-1）——
  现定为**载体不变、面板提供角色项**（S1 现版，见 §3.1"S1 为什么这样定"）：零图元改动、零门禁风险、2D 零副作用。
- 保留价值：这条实测也是"**不要为了绑点位去改图元**"的判据——凡是"只差一个可绑属性"的图元，
  先看它已有的属性能不能承担角色（`fill` 几乎总有）。

### B（漏洞）S5 说"记进投影报告"——但报告只列 `skipped`

- `mt-twin-viewer.vue:156`：`report = layout.skipped.map(...)`；`TwinLayout` 只有 `skipped`。
- 兜底项**是已投影的**（在 `items` 里），**不会出现在报告**。所以 S5 的"报告标注用了兜底模型"需要**内核新增通道**，二选一：
  1. `TwinItem` 加 `fallback?: boolean`（或 `modelSource`），由报告侧据此单列一条；
  2. `TwinLayout` 加 `notes: TwinNote[]`（与 `skipped` 平行的通用提示通道，供 S5/K4/S3 共用）。
- 处置：S5 增加**前置 K6**（报告通道），否则"S5 只改宿主"这句话不成立。

### C（漏洞）`canvasChange` 是死声明

- `grep -rn "canvasChange" src/` 只有 `mt-edit/index.vue:237` 的 `defineEmits` 一行，**没有任何 `emit('canvasChange')`**。
- 处置：K1 明确"不要以为它可用"；且 K1 除了事件，**必须给 `getDoc()`**——首帧没有事件可等。

### D（漏洞）E3 的演示数据源有额外 import 面

- `src/mock-backend/realtime.ts` 顶部 `import { IOT_DEVICES, ... } from '../screen-assets/iot-catalog'`。
- 编辑器里引它 → 设备目录（含告警限值表）被打进编辑页。功能可行，但**与"编辑器不该背设备目录"的边界不符**。
- 处置：把 `valueAt` 抽到无依赖模块（如 `src/lib/sim-curve.ts`），`realtime.ts` 复用它；或 E3 先不接演示数据（只显示"未绑/离线"）。

### E（补充）S2 与 `makeRegistryClassify` 的接法要说准

- `makeRegistryClassify({ lookup, overrides, classify })` 的 `lookup` 是 `(tag) => { twin? } | undefined`——所以 S2 要**把注册表条目按 tag 建索引**（`allSymbols()` → `Map<tag, entry>`），不是直接传 `allSymbols`。
- 且它**先查 `overrides`**（宿主覆盖表，优先级最高）→ 再查注册 `twin` 节 → 再落 `classify`。这意味着 S2 之后 `src/twin/classify.ts` 的规则表**仍可保留**作为覆盖层（不必一次删空），迁移可以逐条做。**这点降低了 S2 的风险**，方案应写明。

### F（补充）后端图元（`pi-*`）的语义归属需要决定

- S3 写了"可在 hmi-core 的 `packs/industry` 加 `twin` 节，或在 v2 建覆盖表"——**两个选项的后果不同**：
  - 加在 `packs/industry`：内核里就含了行业语义（与"内核不含行业词、语义由宿主注入"的原则**冲突**）；
  - 建在 v2 覆盖表：内核保持纯净，但语义又回到宿主（与 S2"跟图元走"的初衷相反）。
- 处置：建议**明确选"v2 覆盖表"**，并接受"第三方包的语义由消费方补"这一现实（这正是阶段 4/K5 要解决的）；在此之前不要往 `packs/industry` 塞 `twin`。

### G（补充）E2 的"尺寸"项与既有决策相冲突

- 方案里 E2 允许改"尺寸"，但内核 `twin3d.extents` **只改挂接/铭牌/选中环，不改模型尺寸**（这是内核 CHANGES 里已登记的"仍未修"项）。
- 更要紧的是：**用户明确要求过"2D/3D 要一致"**，手改占地会让两者脱钩。
- 处置（2026-12-07 细化）：E2 按分档给控件——**不给 `extents`**，但把"平移/偏航"配上限（±1 m / ±45°）
  并强制 UI 提示"会同时挪动挂接点"；另加"清空 3D 覆写"一键复原。详见 §3.3"E2 的控件分档"。
- 一并确认：模型尺寸**完全来自 2D 盒子**（`project.ts:214` 的 `w = box.width * scale`），
  所以"3D 比 2D 大/小"这类问题**应该改 2D 的框**，而不是加 3D 覆写。

### H（补充）阶段顺序有一处倒置

- 现文：阶段 1 = S1/S4/K2/E1/T1/T2；阶段 2 = K1/E2/E3/E4。
- 但 **E1（徽标）依赖 S2 的语义表**（要知道哪个 `bind_attr` 是 run）——若 S2 在阶段 3 才做，E1 就得先在宿主硬编码一份角色映射（临时真源）。
- 处置：**E1 第一阶段直接反查 `classify.ts` 的规则表**（导出 `twinRolesOf(tag)`），S2 落地后换数据源即可——
  并不需要另建一份"临时真源"（二轮订正）。S2 留在阶段 3。

### I（补充）验收缺"存量画面不被破坏"这一项

- S1/S5/S2 都改图元与判定，会波及**28 份存量画面**（清单见 §1 基线）。
- 处置：每个阶段验收加一条"现存 e2e 全绿 + 现有画面的投影结果与改动前一致（或差异逐条解释）"。
  二轮加严：比的不只是报告，而是**每台设备的角色字段**，并固化成基线用例（§4 阶段 0.4、§8-8）。

### J（补充）尚无"退化可观测"手段

- 兜底（S5）、模型键未注册（K4）、插件语义错误（4ter.5）这三类问题都只在**报告**里可见，而报告当前是 viewer 上的一个浮层。
- 处置：**运行页也应有"投影质量"提示**（哪怕只是状态栏一个可点的小角标），否则线上画面退化了没人知道。建议列入阶段 3。

---

## 8. 二轮审查（2026-12-07，对照代码现状，逐条实测）

审的还是同一个问题："照这份方案开工会不会踩空"。这次不看方案本身，而是把方案里的每条事实拿去对代码：
四路并行核验（编辑器扩展面 / 绑定链路 / 孪生内核 API / 两仓约定与回归面），外加一个只读探针把 28 份存量画面全部投影了一遍。
结论：**3 处照原文做会当场失败、5 处做得出来但会返工或留隐患、若干处事实记错**。正文已按下面的处置改好，这一节保留证据链。

### 硬伤（照原文做会失败）

**§8-1 S1-fill：运行位改读 `fill` 不可行**（已撤销，改为 S1 现版）

- **2D 侧**：`applyPoint` 把点位原值直接写进 `bind_attr`（`src/data-plane/bindings.ts:214`），`fill` 被拼成 `<use fill="…">`
  的属性（`mt-edit/utils/index.ts:222-224`），**没有类型转换**。绑布尔 / 数值点位又不加触发器，主体就是一个无效色。
  仓库自己在 `demo-screen.ts:10` 就写过："泵 fill 直写 cpu 原值是无效色（同 tick 被触发覆盖）"。
  内核验证工程之所以没事，是因为它的绑定面板**默认勾选**"按运行位变色"（`verification/twin/BindPanel.vue:30,119-122`）——
  上一轮只搬了前一半。
- **存量侧（探针实测）**：把 8 个图元的 `run` 改成 `props.fill.val` 后，28 份画面里有 3 台设备的角色变了——
  `twin-demo-pump` 的 `flow-101` / `flow-102` **丢失运行位**（它们只有 `animation` 绑定，`twin-demo.ts:229,234`）；
  `demo.a` 的蝶阀**凭空得到运行位 = `rsiot.alarm_active`**（它的 `fill` 绑的是告警点）。现有 e2e 只断言
  "7 台设备 / 6 条管线 / 没有未投影"，这两类变化**都抓不到**。
- **根因**：`roleFields` 取第一条 `bind_attr` 匹配的 bind（`project.ts:87`），而内核的角色路径是单字符串
  （`types.ts:62`、`register.ts:79`）——`fill` 身上再绑任何别的点都会抢角色，也表达不了"animation 优先、fill 兜底"。
- **处置**：载体不变、面板提供角色项（S1 现版）。现版不改 `classify`，存量画面的投影结果与改动前逐字节相同。

**§8-2 K2：把"自由连线"改成"工艺管线"会让内核门禁变红，而且这个名字已经被占了两次**

- **内核有行业词门禁**：`scripts/core-purity.mjs:46` 的禁词表含 `工艺`，对 `packs/industry` 之外的代码行零容忍，
  是 `npm run gate` 与 `npm run build` 的第 0 步。用同一正则实测：`工艺管线` → 报；`管线`、`孪生管线`、`管线（进 3D）` → 不报。
- **左面板里已经有两个"工艺管线"**：v2 的 `ah-pipe`（`pipe.ts:17`——方案原文把它记成"管道"，是错的）和行业包的
  `pi-line-process`（`packs/industry/pid-instrument.ts:111-112`）。再改出一个，就是三个同名。
- **宿主没有办法自己改**：`registerConfig` 对保留组（`@sys`）直接拒绝、对其余组整组覆盖，没有按图元 id 改名的接口
  （`store/left-aside.ts:43-50`）。另外内核有**两个**线条条目，`sys-line-vertical` 的标题是"自由连线-竖线"（`config.ts:91`），原文漏了。
- **处置**：K2 改为"内核给按 id 改标题的接口、显示名由 v2 决定"，与 S4 同批落地；三个"管线"的叫法已定（见本节末）。

**§8-3 版本钉子：v2 声明的内核版本里没有孪生模块**

- `package.json` 与 `package-lock.json` 钉的都是 `github:viccom/hmi-core#v0.15.0`；**v0.15.0 没有 `./twin` 子入口**、
  没有 `dist/hmi-twin.css`、没有 `twin3d`（`git ls-tree -r v0.15.0 -- src/twin` 为空）。
- 现在能跑，是因为 `node_modules` 里是一份本地 `npm pack` 的 0.16.0（`--no-save` 装的，没回写 lock）。
  v2 的 `ViewView.vue`、`classify.ts`、`kpis.ts`、`twin-demo.test.ts`、`main.ts` 全都依赖 `./twin`；
  `scene-background` / `ground-color` 两个 prop 更是只存在于内核**未提交**的工作区。
- 已提交的宿主 HEAD（`4bbfb8f`）与 v0.15.0 是一致的——所有孪生依赖都落在未提交改动里。
- **处置**：列为阶段 0（§4）。

### 漏洞（做得出来，但会返工或留隐患）

**§8-4 E2 没有写回通路**——`MtEdit` 只暴露 `setImportJson`（整份替换）和 `commitHistory`；`onSelectionChange` 只给 id 数组；
能改图元的只有「绑定」tab 插槽里的 `item`，且拖动 / 缩放会整体替换图元对象（`render-core/index.vue:172-183`）。
只读接口（`onDocChange` + `getDoc`）做得出 E3、做不出 E2。**处置**：K1 扩成三件套。

**§8-5 K1 的信号源，以及绑定不进撤销栈**

- 内核没有任何文档变化信号：无事件总线、无提交钩子、无对文档的 watch；撤销历史靠 16 处显式 `addHistory()`，
  而属性 / 事件面板的编辑与插槽直改都不提交。K1 若挂在撤销提交上会漏掉这些变化——必须 deep watch 文档。
- v2 的 `BindPanel` 改完绑定不调 `commitHistory`（全仓零调用）。撤销栈按"影子快照 vs 当前文档"求差
  （`store/cache.ts:133`），所以**下一次任何编辑的撤销会连带抹掉绑定**。内核的注释写得很明白：宿主面板改完要调它
  （`mt-edit/index.vue:413-417`）。读码结论，未在浏览器实跑——列为阶段 0 的验证项。

**§8-6 viewer 整场景重建**——`MtTwinViewer` 的 `watch(layout)` 每次都 `scene.dispose()` 后重来：新建 WebGLRenderer、
重烘 PMREM 环境、重分 4096² 阴影贴图，并清空相机 / 选中 / 点位值 / KPI（`mt-twin-viewer.vue:204-217`）。
原文"先按 200ms 节流验证"等于每秒 5 次建 / 销毁 WebGL 上下文（代码推断，未实测）。**处置**：K7 + E3 改去抖。

**§8-7 E2 的偏航上限与演示画面冲突**——原文限 ±45°，但 `twin-demo` 自己的两台泵写的是 `yawDeg: 180`
（`twin-demo.ts:206,211`，`twin-demo.test.ts:97` 锁定）。**处置**：放开到 ±180°。

**§8-8 "存量不破坏"的验收口径不够**——原文只要求"投影报告与改动前一致"。§8-1 的回归不改变报告
（设备数、管线数都没变），只改各设备的 `fields`。**处置**：基线用例逐字段比对（阶段 0.4）。

### 补充

**§8-9 左面板只渲染缩略图**——每个条目是一个 40×40 的拖拽块，标题只出现在悬停提示里
（`layout/left-aside/index.vue:17-56`）。原文"图元库 3D 语义小字……不动内核、左面板渲染"不成立。**处置**：K8（可选）或并进标题。

**§8-10 组态陷阱清单**（都已写进 T2 指引）：复制粘贴会清掉连线的锚点（`main-panel/index.vue:932-945`）；
被连线挂着的设备成组、而那条线不在选择集里，锚点会被清空（`:471-484`）；组合内图元的 2D 绑定不生效
（`data-plane/bindings.ts:197` 只遍历顶层图元，`mt-preview` 对 `children` 零处理）；子画面不进 3D；
`BindPanel` 默认猜 `fill`；布尔点位用 `= 1` 永不命中（面板把阈值 `Number()` 化、`=` 走字符串比较）。

**§8-11 阶段表的缺陷**——S5 没排进任何阶段（它依赖 K6）；E6 排在阶段 2，但"有兜底就着色"依赖阶段 3 的 K6；
K3 没有归位。已重排（§4）。

**§8-12 事实性勘误**（均已就地改正）

| 原文 | 实际 |
|---|---|
| `ah-pipe` 叫"管道" | 叫"工艺管线"（`pipe.ts:17`） |
| 内核右侧面板有「事件 / 绑定」两个 tab | 三个：配置 / 事件 / 绑定（`select-item-setting.vue:3,92,98`） |
| `./dist/*` 通配可深引 `globalStore` | 包是单文件打包，`dist/components/**` 只有 `.d.ts`，深引做不到 |
| `deriveTwinState` 在 `state.ts:14` | `state.ts:15` |
| 现存 16 张工业画面 | 28 份画面文档（仿真种子 23 份） |
| 行业包图元"只有 fill、没有 animation" | 只有 `--mt-hp-line` / `--mt-hp-static`，**没有 `fill`** |
| "模型 `w/d/h` 全部来自 2D 盒子" | 占地（`hx/hz/top`）是；模型本体有三处例外：仪表固定 1.25 m 站杆、开关柜封顶、罐与搅拌器有高度下限 |
| E1 需要一份"临时真源"的角色映射 | 直接反查 `classify.ts` 的规则表即可，不存在第二份真源 |

**§8-13 文档自身的结构缺陷**（已修）：K5 行被空行切出表外成了残表；"E2 的控件分档"整块插在 E 表中间，E3–E6 成了无表头残表；
§4bis.2 残留一行"图元补 `animation` 属性（S1）"；§1 与 §2 仍写着 3D 属性可改"尺寸"；§6 留着"S1 会改变图元注册表默认键"的过期风险。

### 核实无误的部分

下列事实逐条对过代码，**可以直接照做**：所有行号引用（`project.ts:82/214/253/264`、`models.ts:309`、`scene.ts:249`、
`mt-twin-viewer.vue:156`、`mt-edit/index.vue:72/237`、`select-item-setting.vue:92/98`、`store/types.ts:26`）；
11 个内置模型键与 `generic` 的尺寸；`./twin` 出口导出全部建模构件与 `MAT`；`buildModel` 是硬编码 `switch`、无注册表；
`twinOverrideErrors` 的 7 个字段；`makeRegistryClassify` 的参数与解析顺序；`running` 的派生规则；`twin3d` 的保存 / 装载往返；
端点吸附不受 `adsorp` 开关控制；新建画面的对话框流程已存在；S5 对 28 份存量画面零影响。

### 拍板结果（2026-12-07，用户回复"按推荐"——四项全部按推荐定案）

1. **K2 的实现**：内核提供"按 id 改标题"的接口（`leftAsideStore.setItemTitle(id, title)`），**显示名由 v2 决定**，内核保持零行业词。
   "内核直接改成中性名"的备选不采用。
2. **三个"管线"的叫法**：`sys-line` → "管线（进 3D）"、`sys-line-vertical` → "管线（竖向，进 3D）"、
   `ah-pipe` → "管线（仅 2D，带流向箭头）"；行业包的 `pi-line-process` 维持"工艺管线"（行业包资产，不动）。
3. **S1 现版认可**：运行位载体不变（`props.animation.val`），由绑定面板（E1）把角色路径列为可选项。
4. **S3 的范围**：只做 30 个 `pi-*`；112 个 `hp-*` 靠 S5 兜底。

至此方案没有未决项。**尚未开工**——阶段 0 的第一步就要提交与发版，需用户明示后再动。

---

## 9. 实施进度

> 2026-12-07 开工（用户离线授权，见会话指令）。每完成一个条目记一行：编号 / 提交哈希 / 验证证据 / 未覆盖点。

### 阶段 0（执行前置）

| # | 提交 | 验证证据 | 未覆盖点 |
|---|---|---|---|
| 0.1 内核 R49/R50 落地 LF 工作区 | `1c64f73`（feat）+ `ec68e64`（CHANGES 门禁结果） | 主克隆 `git diff` 取补丁 → `git apply` 到 `hmi-core-twin`；`git ls-files --eol` 无 `w/crlf`；`npm run purity` 绿；`npm run typecheck` exit=0；Node 22 `vitest run` **82 文件 / 817 passed / 0 failed**；`npm run build` exit=0；`npm run gate` exit=0（**79 项全绿 / 0 红**） | 主克隆工作区原本 199 个 CRLF 检出文件在 `git status` 里长期显示 M（非本次改动）；合并时因工作区脏无法 `merge --ff-only`，改用等价的 `git update-ref refs/heads/main ec68e64` + `git reset --mixed`（不改工作树、纯快进、未改写历史），随后 `git add -A`/`git reset` 刷新索引。两处未跟踪用例先备份/比对（逐字节相同）再恢复 |
| 0.2 打 tag v0.16.0 + 装进 v2 | tag `v0.16.0` → `ec68e64`；`npm pack ./hmi-core-twin` → `iotgit-hmi-core-0.16.0.tgz`（shasum `6f9bbea8…`） | v2 `npm install --no-save <tgz>` exit=0；`node_modules/@iotgit/hmi-core` 版本 0.16.0；`dist/twin/hmi-twin.js` 命中 `groundColor`/`sceneBackground` 5 处；v2 `package.json` 依赖行未动、lock 未动（正式升级待用户推送后做，应钉 `#v0.16.0`） | 未 push（本机 GitHub SSH 不通；推送由用户执行） |
| 0.3 v2 基线提交 | `4f5a559`（分支 `feat/twin-authoring-pipeline`，47 个文件） | 现有 17 个改动 + 19 个未跟踪项原样入库（含方案、原型、仿真后端、浮层图元、`twin-demo`）；只有 `demo-screen.test.ts.snap` 一并提交——它的 diff 是**真内容**（陈列室 +浮层图元、高度 4620→5130），不是跑单测的行尾噪声 | `.snap` 行尾噪声：今后每次跑 v2 单测后按记忆的处置只 `git add` 自己改的文件 |
| 0.4 存量画面投影基线 | `6e75e0f` | 新增 `src/twin/baseline.test.ts` + 快照：**28 份**构建产物，逐台设备 `id/model/fields` + 管线数 + 平台数 + 未投影清单；断言 28 份 / 未判定 0 / 未投影只有 2 条 `hidden`（与 §1 基线一致） | 基线只锁投影结果，不锁 3D 渲染像素（既有 e2e 负责观感） |
| 0.5 三条手势浏览器实测 | 探针脚本（仓外 `pwtool/probe-*.mjs`，未入库） | ① **通过**：点中 `sys-line` 描边选中（2 个端点手柄）→ 拖起点手柄 → 出现 4 个 `.adsorb-point`（tc/bc/lc/rc，距泵-a 边中点 2px）→ 悬停 `tc` → 存档 `bind_anchors.start = {type:'tc', id:'probe-pump-a'}`（PUT 200）。② **缺陷复现**：添加绑定（角标「点位 1」）→ 拖动泵 40px → 工具栏撤销 → 角标消失、面板绑定 0 条、存档 `binds = []`。③ **缺陷复现**：Ctrl+A / Ctrl+C / Ctrl+V 后存档 6 个图元，粘贴出的连线 `bind_anchors = {start:null,end:null}`，原连线锚点保留 | ① 的坐标换算：连线 svg 的 `left = -(binfo.left+offset)` 与路径 `d` 里的 `+binfo.left+offset` 相抵，实际屏幕坐标 = 画布原点 + `binfo.left + 点`（探针踩了两次）；②按 E1 ④ 修（面板改动后 `commitHistory`） |

### 阶段 1（零代码闭环）

| # | 提交 | 验证证据 | 未覆盖点 |
|---|---|---|---|
| K2 内核 `setItemTitle` | 内核 `4fb3562`（R51） | 先写 4 条用例跑红，实现后 4/4；`npm run build` exit=0；`npm run gate` exit=0（**79 项全绿**）；LF 工作区无 `w/crlf` | 未 push、未打新 tag（K 项全部做完后统一打） |
| S4 `ah-pipe` 改名 | v2 `994686c` | `pipe.title` = "管线（仅 2D，带流向箭头）"；3 份快照差异**只有 title 行**（29 处）；`left-titles.test.ts` 4/4（含"漏改竖向那条即失败"） | 已保存画面里的旧标题不变（按方案预期） |
| E1 绑定面板角色项 | v2 `bb3141e` | 纯逻辑 11/11（角色项/合并/仅 3D/默认运行位/颜色识别）；typecheck exit=0；**e2e:sim 新增 5 项全绿**：绑定运行位→拖动→撤销→角标仍在→存档 `binds=[animation]`（阶段 0.5② 缺陷已修）、颜色直写提醒、三个管线叫法（悬停提示实测） | 面板未在绑定列表里再加角色徽标（下拉与提示已足够，方案未要求） |
| T1 孪生模板 | v2 `0030eea` | `twin-template.test.ts` 4/4：4 设备/3 管线/1 区域、端点全部可解析、投影 4 设备/3 管线/1 平台/0 未投影、字段预绑；`screen-create.test.ts` 5/5（模板 PUT 的是模板不是空白）；e2e：新建对话框选模板→落库 3 条管线→画布可见；运行页 3D「4 台设备 / 3 条管线 / 没有未投影」 | 模板只含 1 张标题卡 + 2 张 KPI + 图例（不是完整 KPI 排），够"会动"即可 |
| T2 组态指引 | v2 `0030eea` | `docs/twin-authoring-guide.md`：三步 + 常见问题 + 6 条陷阱清单（复制粘贴丢锚点/成组清锚点/组合内绑定不生效/子画面不投影/颜色直写/布尔别用 `= 1`） | "3D 属性"一节等 E2 落地后按实际 UI 复核（阶段 2 更新） |
| 阶段 1 全量门禁 | — | v2 `npm run typecheck` exit=0；`npm test` **61 文件 / 949 passed**；`npm run build --script-shell=bash` exit=0；`npm run e2e:sim` **17/17** | `npm run e2e`（真后端）**未执行**：rs-iot 20000 未监听（`curl` 000）；CHROME_PATH 有系统 Chrome，失败原因是后端不可达 |

### 阶段 2（所见即所得）

| # | 提交 | 验证证据 | 未覆盖点 |
|---|---|---|---|
| K1 编辑器接口三件套 | 内核 `39a4d07`（R52，含 K7 同一批） | 先写 6 条用例跑红，实现后 `tests/editor-doc-api.test.ts` **6/6**：getDoc 副本 / getItem 副本 / patchItem 顶层合并与删键 / patch 后宿主 commitHistory 可撤销 / onDocChange 捕获"属性面板直改"（不提交历史也能收到）/ 节流窗口内只上报最后一次 | `onDocChange` 载荷是整份序列化文档（大画面有一次序列化开销）；这是设计取舍（宿主只需一份完整文档） |
| K7 viewer 不整场景重建 | 内核 `39a4d07` + 修复提交（LF 归一重建） | `tests/twin-viewer.test.ts` **21/21**：同一画面编辑 → `scene.update` 一次、不 dispose、不新建场景、选中保留；`docKey` 变 → 复用场景但清选中并 emit(null)。新增 `docKey` prop：缺省 = 旧行为（每次变化都按换画面清态） | 真实 WebGL 下相机不动只有浏览器 e2e 间接覆盖（场景单测要 WebGL，jsdom 起不来）；`TwinScene.update` 的几何/材质释放逻辑靠代码审查 + 浏览器连续拖动 1.2s 不崩 |
| E3 实时 3D 预览 | v2 `16a2a96` | `src/lib/sim-curve.ts`（7-D：演示数据独立成无依赖模块，**不把 iot-catalog 打进编辑页**）+ 3 条单测；`TwinPane.vue` 的 3D 页：`onDocChange` → EditView 去抖 500ms → 投影；e2e：打开窗格 2 设备/1 管线、演示数据出状态词、拖动 80px 后 canvas 仍只有 1 个（没重建） | 大画面（上百图元）拖动性能未压测（方案 §6 把它列为风险） |
| E2 3D 属性页 | v2 `16a2a96` | `src/lib/twin-props.ts` + 3 条单测（表单↔覆写、±1 m/±180° 量程、非法值回滚）；e2e：改铭牌 → 保存 → 文档 `twin3d.label` 持久 → 刷新回填；「清空覆写」→ 存档无 `twin3d` 键 | 朝向/平移逐项浏览器用例未单列（同一写回通路已由铭牌覆盖）；`extents`/`model` 按方案不给 UI |
| E4 编辑器投影报告 | v2 `16a2a96` | `src/twin/report.ts` + 3 条单测（统计/建议/hidden 不计阻塞）；e2e：零缺漏文案 + 角标；未接端点 + 未知图元 → 角标 2、两条建议（"端点小圆点"/"没有孪生语义"） | 运行页浮层报告未改文案（用内核原有文案） |
| T2 指引按实际 UI 复核 | v2 `16a2a96` | 指引改为「六步」，新增 3D 属性页签表格、演示数据说明、清空覆写 | — |
| 阶段 2 全量门禁 | — | v2 `npm run typecheck` exit=0；`npm test` **62 文件 / 958 passed**；`npm run build --script-shell=bash` exit=0；e2e:sim 新增 7 项（authoring 5 + twin-editor 4，共 21 项）全绿；内核 Node 22 **84 文件 / 829 passed**、`npm run gate` **79 项全绿** | `npm run e2e`（真后端）仍未执行：rs-iot 20000 未监听 |

### 阶段 3（结构与覆盖）

| # | 提交 | 验证证据 | 未覆盖点 |
|---|---|---|---|
| K6 投影提示通道 | 内核 `91dbeb3`（R53） | `TwinLayout.notes` + `TwinItem.modelSource`；`tests/twin-model-registry.test.ts` 4/4（builtin/registry/generic/failure 四路来源、`twin3d.model` 覆写参与判定）；viewer 报告面板单列"兜底 / 模型提示"（`tests/twin-viewer.test.ts` +1） | `modelSource: 'host'` 留给 scene 层的 `TwinSceneOptions.buildModel`，投影阶段不产生该值（文档已注明） |
| K4 模型注册表 | 内核 `91dbeb3`（R53） | `registerTwinModel`/`getTwinModel`/`hasTwinModel`/`isBuiltinModelKey`；`buildModel` = 注册表 → 内置 11 键 → generic；5/5 用例（注册/注销/覆盖内置/未知键落灰盒/11 键表） | 同名覆盖策略=后装胜（与 registerConfig 一致），未写多包冲突检测 |
| S5 兜底判定 | v2 `cb15681` | `classify.test.ts`：未知 tag（含 hp-*）→ `model:'generic'` 兜底、无 tag 媒体 → skip；28 份存量基线**逐字段不变**（未判定本来就是 0） | 兜底规则给 0.2/0.2/0.6 m 下限（退化盒子），与内核 box 预设略有出入 |
| S2 语义跟图元走 | v2 `cb15681` | 18 个设备图元各带 `twin` 节（用例锁）；`classifyTwin` 改 `makeRegistryClassify`（覆盖表 → 注册项 → 兜底）；`createTwinClassify(lookup)` 合成索引用例证明"新图元只写 twin 节即可投影"；覆盖表与 twin 节语义一致性用例 | **18 个 ah-\* 都仍留在覆盖表**（预设表达不了 0 尺寸兜底/站杆），注册表通路目前由合成索引用例与 S3 的 pi-\*（覆盖表里由 `twinRuleOf` 展开）承担——逐条迁出覆盖表属于后续清理 |
| S3 行业包语义 | v2 `cb15681` | 30 个 pi-*：24 设备语义 + 6 显式 skip（4 位号气泡 + 2 条 2D 线型）；hp-* 112 个全部落 S5 兜底；`classify.test.ts` 3/3（全部非 null / 24+6 分类 / hp 全 generic） | 覆盖表写在 v2（方案 §7-F 定案），未进 `packs/industry` |
| K4 v2 接线（compressor） | v2 `cb15681` | `src/twin/custom-models.ts` 用 `./twin` 的 `mesh`/`MAT` 搭形状并 `registerTwinModel('compressor')`；`pi-compressor` 语义指向该键；单测 3/3 + e2e：运行页 3 台设备、质量角标只对 hp-* 兜底计数 1 | 形状是示意螺杆机（机体+分离罐+联轴器罩），不是工程级模型 |
| E6 运行页质量角标 | v2 `cb15681` | 状态栏「3D 质量」popover：有阻塞项着色 + 数字；e2e：兜底画面角标=1 且点开见"兜底灰盒"；模板画面无数字不着色 | 只在运行页；3D 编辑器页（Scene3D）不涉及 |
| 阶段 3 全量门禁 | — | 内核 Node 22 **85 文件 / 839 passed**、typecheck exit=0、`npm run gate` **79 项全绿**；v2 typecheck exit=0、`npm test` **63 文件 / 970 passed**、build exit=0、e2e:sim **23/23** | `npm run e2e`（真后端）仍未执行：rs-iot 20000 未监听 |

### 阶段 4（装包即带 3D，K5）

| # | 提交 | 验证证据 | 未覆盖点 |
|---|---|---|---|
| K5 注册项类型放开 `twin` | 内核 `a5a831c`（R54），发版 `c7743ef` / tag **v0.17.0** | `ILeftAsideConfigItemPublic` 新增可选 `twin?: TwinRegisterMeta`（type-only）；`tests/twin-register.test.ts` **22/22**：registerConfig 原样保留 twin 节、`makeRegistryClassify` 对"只在注册项写 twin"的插件图元给出正确规则；默认出口运行时不依赖 `./twin`（dist 只变 `.d.ts`） | 插件自述语义不可校验（`validateTwinRegisterMeta` 只校形状）；报告目前靠 `model-missing` 提示兜不住"语义写错"（方案 §4ter.5 已列为风险） |
| v2 消费面（lookup 含插件包） | v2 `cb15681` 后续 + 本阶段提交 | `classify.ts` 的 lookup 先查 **leftAsideStore 注册表**（插件包/行业包条目都在这里）、再退回 `allSymbols()`；用例：注册一个"不在 allSymbols 里"的 `pack-compressor` → classify 命中 `compressor`（改动前是灰盒） | 插件包尚未真实存在，验证用注册表注入模拟（与真实 `plugin-loader` 走同一入口 `registerConfig`） |
| K4 形状随包 | 内核 R53 + v2 `custom-models.ts` | `registerTwinModel('compressor')` + `pi-compressor` 语义指向该键；运行页 3 台设备、质量角标只计 hp-* 兜底 1 项 | 同上 |
| 阶段 4 门禁 + 发版 | 内核 tag `v0.17.0`（commit `c7743ef`）；v2 依赖仍钉 `#v0.15.0`（未改，待用户推送后升级） | 内核 Node 22 **85 文件 / 841 passed**、typecheck exit=0、`npm run gate` **80 项全绿**（打上 `v0.17.0` 后 tag 与版本一致的检查生效，79 → 80）；v2 typecheck exit=0、`npm test` **63 文件 / 971 passed**、build exit=0、e2e:sim **23/23**（跑在本地 `npm pack` 的 **0.17.0** 包上） | v2 的 `package.json`/lock **故意未改**（用户要求推送后再做正式升级，最终应钉 `github:viccom/hmi-core#v0.17.0`） |

---

### 收尾：全案验收与未覆盖点

**方案 §4 的五个阶段验收逐条对照**

| 阶段 | 验收条目 | 结论 | 证据 |
|---|---|---|---|
| 0 | 干净安装可 typecheck/build；基线用例绿 | **口径调整**：不 push 就做不到"干净 clone 按声明安装"（依赖仍钉 v0.15.0）；已用本地 `npm pack` 的 0.17.0 包验证 typecheck/build/971 单测/23 e2e | 阶段 0 行、阶段 4 门禁行 |
| 1 | 只看指引、从模板出发 30 分钟做出 ≥5 设备 ≥4 管线、报告零缺漏；绑定后撤销不丢 | **机制全部就绪**：模板（4/3/1）+ 拖设备 + 连管线 + 角色绑定 + 撤销保绑定 + 三管线命名，e2e 逐项锁住；"30 分钟 / ≥5 设备 ≥4 管线"是人工体验指标，**未做真人计时** | authoring.spec 5 项 |
| 2 | 编辑器未保存可见 3D；拖动预览不卡死、相机不跳回；改铭牌/偏航即时生效；报告指出未连接/只画 2D 的管线；`twin3d` 保存刷新仍在 | 全部有 e2e：预览存活、铭牌保存往返、清空覆写、报告建议 | twin-editor.spec 4 项 |
| 3 | 新图元声明 twin 即可投影；行业包全部有判定；`registerTwinModel` 形状出现在运行页；未知图元灰盒并标注 | 全部：合成索引用例 + pi/hp 覆盖用例 + compressor e2e + 质量角标 e2e | classify.test / custom-models / twin-editor |
| 4 | 第三方包 import 后零配置出现正确形状 | **机制就绪、用注册表注入模拟**（无真实第三方包） | K5 行 |

**未执行 / 未覆盖（如实列出）**
- `npm run e2e`（真后端 72 项）：rs-iot `127.0.0.1:20000` 未监听（`curl` 返回 000），**未跑**；已跑 `e2e:sim` 23/23 作为替代。
- 内核 A–F 兼容探针（`l5-probe.mjs`）：`maotu-reverse` 不在本机，**未跑**（按用户指令记为未执行）。
- 大画面（上百图元）拖动性能压测：未做（方案 §6 风险仍在）；K7 已从结构上消除"每次推文档重建 WebGL"，但真实帧率未测。
- 真人"30 分钟零代码"计时：未做。
- 第三方图元包实物：无，K5 用注册表注入模拟。
- `npm push` / 远端 tag / v2 正式依赖升级：按用户要求留给用户（见汇报）。

---

## 10. 深度审查与修复（2026-12-07 晚）

> 全案实施完成后做了一轮代码深度审查，用户要求"再次逐一复核，确认是 BUG 则开始修复"。
> 复核方法三种，结论只认证据：**读码**（给出文件:行）、**红用例**（先写用例看它按预判失败）、**浏览器实测**（不凭推断）。
> 结论：11 条确认是缺陷并已修复；**5 条上一轮判断有误、复核后不是 bug**（如实更正）；其余为设计取舍，未动。

### 10.1 确认是 bug，已修复

| # | 问题 | 复核证据 | 修复 | 回归用例 |
|---|---|---|---|---|
| F1 | **3D 属性页写回会抹掉图元已有的 `twin3d.model` / `extents`**（模型键一丢直接掉回灰盒） | 读码：`buildOverride` 只产 UI 的 5 个键，`patchItem(id, { twin3d })` 是整对象替换；红用例 `mergeTwinOverride is not a function` | 新增 `mergeTwinOverride`：**UI 拥有的键以表单为准，其余键原样保留**；面板提示"另有本页不编辑的覆写"；「清空覆写」仍按方案删整段 | 单测 + e2e（预置 `model:'tank'` + `extents` 的图元改铭牌后两者仍在） |
| F2 | **演示数据从未启动**：勾着"演示数据"，铭牌全是「离线」 | 浏览器实测：4 块铭牌全「离线」、2.6 秒内无变化；原 e2e 的 `/运行\|停止\|离线/` 被「离线」蒙混过关 | `onMounted(startDemo)`（`watch(demo)` 不是 immediate） | e2e：喂点计数 `data-demo-ticks` 轮询 ≥2、运行 / 停止可见 |
| F3 | 关掉演示数据后铭牌继续显示"运行" | 读码：`stopDemo` 只清定时器；viewer 点值表不过期 | 关闭时对已喂字段写 `undefined`（内核语义：绑了没值 = 离线） | e2e：取消勾选后运行 / 停止为 0、离线可见 |
| F4 | **E4 承诺的"这条线只画在 2D，请改用管线（进 3D）"在生产路径不可达**（原单测用自造 classify，假绿） | 红用例：生产 `classifyTwin` 下 `ah-pipe` 是显式 skip，`rows` 里没有它 | `twinReport(…, { pipes2d: true })`：编辑器报告单独扫文档列出 `ah-pipe`；运行页不带该选项、行为不变 | 单测（生产 classify）+ e2e（角标 3、建议文案） |
| F5 | 内核 `onDocChange` 把"选中"当文档变化：每次点选都让宿主重投影、重建 3D 内容 | 内核红用例：`setSelectItems` 后收到 1 次上报 | 节流回调里对序列化结果做 JSON 指纹，**等值不发**（序列化不了则不短路，宁多勿漏） | `tests/editor-doc-api.test.ts` +1 |
| F6 | 内核 `onDocChange` 漏报画布尺寸变化：改画布大小后 3D 预览停在旧布局 | 内核红用例：`canvasCfg.width` 改后上报 0 次 | 监听面扩到 `canvasCfg` / `gridCfg` | 同上 +1（另 +1"窗口内改回原样不发"） |
| F7 | K2 只改了一半：**画线模式**画出的线 2D 标题仍是内核旧名"自由连线" | 浏览器实测：v2 里「连线编辑模式」按钮存在（库构建 `--mode lib`，非 `npm`）；红用例 `leftAsideItemTitle is not a function` | 内核新增 `leftAsideItemTitle(id)`，`onDrawLineEnd` 落文档时取左面板当前显示名 | `tests/left-aside-title.test.ts` +2；v2 e2e 实画一条线、存档标题 = 「管线（进 3D）」 |
| F8 | 3D 属性页"朝向"下拉无覆写时显示英文占位符 **"Select"** | 浏览器实测：`inputValue: ""`、`selText: "Select"` | 朝向"默认"改用非空哨兵 `inherit`（写回时丢掉） | 单测 |
| F9 | `main.ts` 静态引入宿主模型注册，把 **three 拉进入口包** | 产物对比：入口 chunk 5,214,422 → **4,487,618 字节**（−726 KB），`WebGLRenderer` 在入口 chunk ×5 → ×0，现只在懒加载的 `OrbitControls-*.js` | 注册移到 3D 的两个消费方（`ViewView.vue` / `TwinPane.vue`，都在懒加载路由里） | 构建产物测量 |
| F10 | 方案 S2 ③ 要求"宿主自己调 `validateTwinRegisterMeta` 拦下非法 twin 节"——未实现，坏语义静默退化 | 红用例：坏 twin 节的图元 `console.warn` 0 次 | 查表时校验：非法则**告警一次**（带图元 id 与原因）并当作没有（落兜底，报告里有 fallback 提示） | `classify.test.ts` +1 |
| F11 | 3D 属性页对**不生效的图元**照样给可写表单（组合本身不投影；区域 / 连线只认「在 3D 隐藏」；展示件不投影） | 读码：`project.ts` flatten 只展开子图元；`twin3d.hidden` 的判定在区域 / 连线分支之前，其余覆写只走 symbol 分支 | 按判定结果分档：组合 / 展示件给说明不给表单；区域 / 连线只放开「在 3D 隐藏」 | e2e（区域：其余字段禁用；文字图元：提示"不进 3D"） |

内核侧 F5–F7 落在 **R55**，发 **v0.17.1**（patch，无新增包出口）；v2 侧 `1b5ded2`（源码 + 单测）、`3ee7d9f`（e2e）。

### 10.2 复核后**不是 bug**（更正上一轮判断）

| 上一轮结论 | 为什么不是 | 证据 |
|---|---|---|
| 3D 属性页"绕过锁定" | 内核自己的属性面板对锁定图元也只是隐藏"可缩放 / 可旋转"，其余属性照常可改——3D 属性页与它一致 | `select-item-setting.vue:51-63` |
| 没有实际改动也会 `commitHistory`，往撤销栈塞一步 | 内核对空 diff 直接 `return`，不占撤销步 | `store/cache.ts:137-140` |
| 撤销后 3D 属性页草稿陈旧，再改别的字段会把已撤销的值写回 | 内核撤销 / 重做末尾都会 `setSelectItems([])`，页面回到"未选中"，重新选中必然重载。曾顺手加的防御性 watch 已撤掉（修一个不可达的问题） | `main-panel/index.vue:1060`；e2e 改为**行为锁定**用例：将来内核若改成撤销保留选中，它会红 |
| `TwinLayout.notes` 必填是隐式破坏 | 只有内核 `projectTwin` 构造 layout；方案原文就是 `notes: TwinNote[]` | — |
| `lookupPanel` O(N²) / 同数替换会陈旧 | 现有量级可忽略；"同数替换"在 v2 没有发生路径。做 F10 时查找逻辑本来就要改，**顺手改成无缓存直扫**——代码更短，也不再存在陈旧的可能 | `classify.ts` `lookupSymbol` |
| `twinRolesOf` 用 `OVERRIDES[tag]` 直接下标 | 只读 `.roles`，原型成员没有这个属性，结果正确、不会崩。顺手加 `hasOwnProperty`，与内核 R48 同一纪律 | `classify.ts` `twinRolesOf` |

### 10.3 未动（设计取舍，非缺陷）

`TwinModelBuilder` 在 scene / model-registry 各有一份同名同构类型；编辑器报告（宿主）与运行页浮层（内核）两套文案；「3D 质量」角标对纯 2D 画面也常驻；`patchItem` 未禁止改 `id`；宿主与 viewer 各投影一次。K7 的真实重建行为现在由 e2e 用"canvas 是同一个 DOM 节点"锁住（旧用例只数"有 1 个 canvas"，重建后也是 1 个）。

### 10.4 门禁与残余风险

- **内核**（tag `v0.17.1`，`main` 已 ff）：Node 22 **85 文件 / 846 passed**；typecheck exit=0；`npm run gate` **80 项全绿**。
- **v2**：typecheck exit=0；`npm test` **63 文件 / 975 passed**；`npm run build` exit=0（入口 chunk 4.49 MB）；`npm run e2e:sim` **26/26**。存量基线快照忽略行尾后零差异。
- **最终应钉**：`github:viccom/hmi-core#v0.17.1`（`v0.17.0` 未删，本地两个 tag 都在，推送前可自行取舍）。
- **残余**：窄视口（如 1280 宽）开着 400px 孪生窗格时，内核左右侧栏会把画布主区压到约 420px——用户窗口约 2000 宽不受影响；窗格宽度不可调（未做）。e2e 为此把该文件的视口设成 2000×1135。
- 仍未执行：真后端 `npm run e2e`（rs-iot 未监听）、内核 A–F 探针（maotu-reverse 不在本机）。

### 10.5 验收补强：把"只按指引做出一张孪生画面"自动化（2026-12-08）

上一轮门禁全绿，但 §4 的两条验收还只停留在"机制就绪"的说明上、没有被用例锁住：

| 验收条目 | 原来的覆盖 | 现在 |
|---|---|---|
| 阶段 1：只看指引、从孪生模板出发做出 ≥5 设备 / ≥4 管线、报告零缺漏，保存后运行页并排可见实时状态 | 各环节各有一条 e2e（绑定、模板、报告），但**没有一条真的从左面板拖设备、真的拖端点吸附**——阶段 0.5 的三条手势是一次性探针，没入库 | 新增 `e2e/sim/authoring-journey.spec.ts`：严格按指引六步走——列表里从模板新建 → 点卡片进编辑器 → 「阀门管件」拖球阀 → 「系统组件」拖「管线（进 3D）」→ 两端拖到设备上吸附 → 绑运行位 → 报告零缺漏（5 设备 / 4 管线）→ 保存 → 运行页并排（5 块铭牌、有实时状态）；并核对库里新管线的 `bind_anchors` 两端锚在流量计与球阀上。连跑 3 遍通过 |
| 阶段 2：改铭牌**即时生效**、相机不跳回 | 只验了保存往返与"canvas 还是同一个" | `twin-editor.spec.ts` +1：改铭牌后**不保存**切回预览，铭牌文字已是新的；E3 用例加断言"没动的设备铭牌位置不变"（相机没跳 / 没重取景） |

**按指引走一遍，顺手查出的指引错误（已改 `docs/twin-authoring-guide.md`）**：

1. 第 1 步没说"创建后要点画面卡片才进编辑器"（从列表创建后停留在列表）。
2. 第四节"列表页点画面卡片即可打开运行页"**写反了**：点卡片进的是编辑器，运行页是卡片上的 ↗ 图标。
3. "铭牌文字用图元 ID 对应的设备位号"不对：缺省是图元的类型名（`ah-pump`）。
4. 第 6 步列的「只画在 2D（skip）——展示件，正常」是错的：展示件是 skip，**不会出现在报告里**。改成报告里真实会出现的四类文案。
5. 吸附手势写的是"靠近时会浮出四个吸附点"，实际是**拖着端点进入某台设备的图元时**才浮出**这一台**的四个点（内核 `main-panel/index.vue:698-703` 的 `onItemMouseEnter`）；并补了一句"线太细点不中就用工具栏「组件树」选中"。

**连带统一**：模板 / 演示画面的连线标题从内核旧名「自由连线」改成「管线（进 3D）」（`twin-demo.ts` 的 `link()`）——否则同一根线在结构树里会有两个名字。标题不进存量基线快照（基线只锁 `id/model/fields`），忽略行尾后零差异。

**仍未自动化的**："30 分钟"这个人工体验指标——旅程用例证明的是"这六步在产品里都走得通、每一步都对应指引的一句话"，不是"一个新手能在 30 分钟内自己找到这些入口"。

**门禁**：v2 typecheck exit=0；`npm test` 63 文件 / 975 passed；`npm run build` exit=0（入口 chunk 4.49 MB）；`npm run e2e:sim` **28/28**。

### 10.6 交付纪律自审（2026-12-08）

对照开工指令里的"K 项交付纪律：实现 + 用例 + CHANGES 登记 + **`tests/exports.test.ts` 快照** + 重建 dist + 全绿"逐条再核，发现一条漏项：

| 漏项 | 实情 | 处置 |
|---|---|---|
| R53（K4/K6）给 `./twin` 新增 6 个运行时导出，当时的汇报写"exports 9/9 通过" | `tests/exports.test.ts` 的全量导出快照只覆盖默认出口与 `./packs/industry`，**从未覆盖 `./twin`**——那 6 个导出没有任何清单锁住，"通过"只说明默认出口没变 | 内核 **R56**（`63a53a4`）：新增 `TWIN_EXPORTS`，把 `./twin` 的 44 个运行时导出按模块分组登记，增删都会红；`tests/exports.test.ts` 10/10 |

内核现状：`main` = `63a53a4`（tag `v0.17.1` 在它的前一个提交 `2a494ae` 上；之后只多了这一个**纯测试**提交，运行时与 dist 未变）。Node 22 **85 文件 / 847 passed**；typecheck exit=0；`npm run gate` **79 项全绿**（HEAD 未打版本 tag，版本纪律项按设计跳过）。

**同样早于本次工作存在、未处理的缺口**：`./3d` 子入口也没有导出快照。

### 10.7 阶段 4 验收补一条整链路用例（2026-12-08）

阶段 4 的验收原文是"第三方图元包 import 后，**既不注册模型键也不改宿主语义表**，其图元就在 3D 里出现正确形状"。
原来只有两条各自独立的用例（`classify.test` 证明"注册项里的 twin 节能被查表命中"、`custom-models.test` 证明"模型键注册进了注册表"），
没有一条把它们串起来跑 `projectTwin`。补 `classify.test.ts` 两条：

| 用例 | 断言 |
|---|---|
| 包内注册模型 → 全链路 | 只往左面板注册一个带 `twin` 节的模拟插件图元 + `registerTwinModel('pack-compressor', …)`，宿主语义表里**没有**这个 tag；`projectTwin` 出 1 台设备、`model: 'pack-compressor'`、**`modelSource: 'registry'`**、运行位按包自述的 `roles` 取到点位、`notes` 与 `skipped` 都为空 |
| 包忘了注册模型键（版本漂移） | 同样只注册图元 → 仍是 1 台设备，但 `modelSource: 'generic'` 且 `notes: [{ code: 'model-missing', detail: 'pack-compressor' }]`——K6 让它可观测而不是静默变灰盒 |

**门禁**：v2 typecheck exit=0；`npm test` **63 文件 / 977 passed**；`npm run build` exit=0（入口 chunk 4.49 MB，入口 chunk 内 `WebGLRenderer` 仍为 0）；`npm run e2e:sim` **28/28**。

### 10.8 实机冒烟（2026-12-08，用户实际使用的 dev:sim / 5274）

e2e 用的是用例自己起的 5295，跑通不代表用户手上的 5274 也一样（仿真后端是内存态、dev server 有模块图缓存）。
重启 dev:sim（最新源码 + 重新 seed）后实测模板画面：

| 检查 | 结果 |
|---|---|
| 运行页 `?mode=both` | 标题「4 台设备 · 3 条管线」、4 块铭牌、状态「运行」、2D 侧并存、质量角标无数字、报告「没有未投影的图元」 |
| 编辑器右侧 3D 窗格 | 演示数据 2.3 秒内喂点 +2；报告「报告零缺漏：全部图元都已投影」、无阻塞角标；预览标题 4 设备 / 3 管线 |
| 组件树里的连线标题 | 3 条「管线（进 3D）」（模板连线标题已统一，不再是内核旧名） |
| 控制台 / 网络失败 | 仅 `500 /api/agent/status`（AI 网关 18080 未运行，与本次改动无关） |

**注**：仿真后端是内存态，改了 `screen-assets` 的种子要重启 dev:sim 才生效——本次第一次冒烟看到旧标题就是这个原因，重启后一致。

### 10.9 用户实测缺陷：运行页并排模式下"看不到 2D"（2026-12-08，已修）

**报告**：用户在 `twin-test1`（画布 800×600、**编辑器里把缩放调到了 1.8**、2 台 `pi-valve-ball` + 1 条连线）上打开
`/view/twin-test1?mode=both`，看不到 2D。

**复现与根因**（浏览器实测 + 读码，不是推断）：

- `mode=both` 确实生效（按钮 `on`）、`.fit-viewport` 存在且 1000×1067，但宿主适配算出的 `scale = 4.6095`、
  stage 平移 −1228/−780，第一个图元的实际矩形在 **y=1412**（视口 35–1102）——内容被推出视口。
- `MtPreview` 对 `.canvasArea` 施加 `transform: scale(canvasCfg.scale)`（`mt-preview/index.vue` 的 scoped 样式），
  所以屏幕坐标 = `binfo × canvasCfg.scale`；而 `contentBoxOf`（R50 的 `src/lib/fit-scale.ts`，**早于本次工作**）
  按 `binfo` 原值取景 → 画布缩放 1.8 时又乘一次，总倍率 8.3。
- 画布 scale=1 时两者恰好相等，所以模板 / 演示画面一直正常（既有 e2e 全用 scale=1，抓不到）。

**修复**：`contentBoxOf` 改为返回**渲染坐标**（`binfo × canvasCfg.scale`，缺省 / 非法按 1），空画面回退的整张画布同样乘 scale。
一处改动、`computeContentFit` 与 ViewView 都不用动。

**验证**：
- 单测 `src/lib/fit-scale.test.ts` +4（先跑红：`expected 270 to be close to 486`）：1.8 倍放大、缺省/0/负数按 1、空画面按 scale、按 1.8 倍盒适配后内容落在视口内且居中；
- 新增 `e2e/sim/twin-2d-fit.spec.ts` **2/2**：scale=1.8 的同一张画面，并排与仅 2D 两种模式下两台泵的矩形都必须落在 `.fit-viewport` 内、不能缩成 0；
- 用户原画面复测：`dataFit` 4.6095 → **2.5608**（= /1.8），图元矩形 230×230 @ (16, 453) 落在 1000×1067 视口内；
- 全量：typecheck exit=0；`npm test` **63 文件 / 981 passed**；`npm run build` exit=0；`npm run e2e:sim` **30/30**。

**同类风险（未改）**：3D 投影按设计像素（`binfo × 0.025 m/px`）计算，**不读** `canvasCfg.scale`——即画布缩放只影响 2D 的屏幕倍率，3D 布局始终按设计坐标。当前两者"比例一致、只是 2D 放大显示"，观感无冲突；若将来要求 3D 也随画布缩放，需要另行定义。

### 10.10 用户实测缺陷（二）：2D 右侧被裁、球阀末端被遮住（2026-12-08，已修）

**报告**：并排模式下 2D 显示不全，球阀右端被遮住（同一张 `twin-test1`，`canvasCfg.scale = 1.8`）。

**定位（几何测量，不是目测）**：右阀 img 矩形 230.5px 宽，但祖先 `.el-scrollbar__wrap` 的可见窗口只有 **800×600**，
与图元求交后只剩 **66.6px（28.9%）**——右端 71% 被裁。

根因：`canvasCfg.scale` 是**编辑器里的视图缩放**（被存进文档）。`MtPreview` 会照它把画布放大成 1440×1080，
但滚动容器仍按设计尺寸 `max-height = canvasCfg.height`（800×600）裁剪；宿主又把整块 MtPreview 按内容适配放大一次。
两处叠加 → 画布右侧 / 底部永远看不到。`ScreenThumb` 同一假设（外层按设计尺寸 CSS 缩小），列表缩略图同样右侧被裁。

**修复（宿主侧，按"运行态 100%"）**：
- `ViewView.mountScreen` 入口加 `at100(doc)`：运行态副本把 `canvasCfg.scale` 归一为 1（**不回写库**；3D 投影不读该字段）；
- `ScreenThumb` 传 `thumbDoc`（同样归一）；
- 上一节 `contentBoxOf` 的"渲染坐标"修复保留——它让**没有归一**的宿主（或未来消费者）也不会算错。

**验证**：
- 先写红：`twin-2d-fit.spec.ts` 加一台贴设计画布右缘（700..750）的泵，`elementFromPoint` 在其右端 95% 处必须命中它自己——修复前两条用例都红（`pump-c 的右端被裁掉了`）。
- 修复后：该 spec **2/2**；用户原画面复测右阀可见比例 **28.9% → 100%**（230.5×230.5），2D 画布 `transform: matrix(1,0,0,1,0,0)`，3D 仍「2 台设备 · 1 条管线」；列表缩略图 canvas 355×266 与卡片完全一致、滚动容器 `800/800` 无溢出。
- 全量：typecheck exit=0；`npm test` 63 文件 / **981 passed**；build exit=0；`e2e:sim` **30/30**。

**语义说明**：`canvasCfg.scale` 今后视为**编辑期视图状态**——运行页 / 缩略图一律按 100% 渲染后由宿主取景；编辑器仍按它显示缩放。

### 10.11 用户实测缺陷（三）：编辑器 3D 预览与运行页的管线"不一样"（2026-12-08，已修）

**报告**：编辑器的 3D 预览里管线是**流动的水管**，运行页是**钢管**；几秒后编辑器也变成钢管。

**根因（数值对照，不是推断）**：两个页面用了**两套不同的数据源**——
- 运行页 = 仿真后端 `mock-backend/realtime.ts` 的 `valueAt`；
- 编辑器预览 = 我自己写的 `lib/sim-curve.ts` `demoValueAt`（独立曲线）。

逐点对照（t=0/30/60/90/120/150/200/250）**没有一条相同**，布尔位连"同向"都不是：

| 点位 | 仿真后端（运行页） | 编辑器演示数据（修复前） |
|---|---|---|
| `dev_wm1.valve_status` | 0,0,0,0,0,0,0,0 | 1,0,1,1,0,1,0,1 |
| `dev_em1.load_status` | 1,1,1,1,1,1,1,1 | 0,0,1,1,0,0,1,0 |
| `dev_wm1.flow_rate` | 19.5,19.1,13.68,… | 93.7,1.7,75.5,… |

方案 §7-D 原本就写着"把 `valueAt` 抽到无依赖模块、`realtime.ts` 复用它"——E3 应当**复用**，不是另写一条。当时的实现给了"编辑器不该背设备目录"太多权重，结果造出一条平行曲线；而 `iot-catalog` 实测打包只有 **7.7 KB**，且只落进 `EditView` 懒加载 chunk（36 KB），入口 chunk 未受影响（three 仍在懒加载的 3D chunk）。

**修复**：`lib/sim-curve.ts` 改为直接转发 `valueAt`（`demoSourceOf()` 返回它本身），时间基准也照抄后端 `Date.now()/1000`（新增 `demoTick()`），于是两页**同刻同值**而不只是"同一套规律"；目录之外的字段（`__sys.*`、未知 tag）返回 `null` 并由调用方跳过，不编造。

**验证**：
- 单测：先写 5 条跑红（`demoSourceOf is not a function`），实现后 `twin-editor.test.ts` **15/15**——11 个点位 × 8 个时刻逐点与 `valueAt` 相等、未知字段返回 null、`demoPointValues` 不编造、`valueAtSource` 锁住"后端就是它"；
- 运行实测（并排 vs 编辑器窗格，同一张 `twin-demo-pump`）：7 块铭牌状态逐项一致（`BFV-102 蝶阀停止` 两边相同）、KPI 同源（两次读取相隔约 1 秒，罐液位正处快速变化段故 10.0 → 9.0）。
- 门禁：typecheck exit=0；`npm test` 63 文件 / **983 passed**；build exit=0；`e2e:sim` 30/30。

**顺带发现（未改，需产品定调）**：后端"默认投运=1"的布尔白名单是 `breaker_status / load_status / valve_open / fan_status`，
**不含 `valve_status`**，而同一行注释写的是"断路器/负荷/风机/**阀门**"。后果：`dev_wm1.valve_status` 恒为 0，
绑定它的图元（含 `twin-demo` 的蝶阀、`demo-screen` 的状态徽标、iot 工艺画面的阀门状态）运行页恒显"停止/关"。
初值语义会牵动既有 e2e（`full-flow` 的"关阀"用例依赖 `valve_open` 初值 1），故未擅自改。

### 10.12 布尔投运位初值统一：`valve_status` 默认投运=1（2026-12-08，按用户拍板 A）

**背景**：上一节末尾列出的疑点。白名单写的是 `breaker_status / load_status / valve_open / fan_status`，
同一行注释写的是"断路器/负荷/风机/**阀门**"——漏了 `valve_status`。它是**水表 / 燃气表的阀门位**
（目录里标签就叫"阀门"，与 `valve_open` 同族），恒 0 导致绑它的图元运行页恒显"停止/关"：
`twin-demo` 的蝶阀、`demo-screen` 的状态徽标、iot 工艺画面的阀门状态徽标都受影响。

**用户裁定**：按注释意图（A）——默认投运=1。

**改动**（一处）：`mock-backend/realtime.ts` 的布尔投运位判定纳入 `valve_status`；
报警 / 异常类（`leak_alarm` / `reverse_flow` / `cover_tamper` / `overload_alarm` / `fault` / `alarm`）仍默认 0。

**验证**：
- 单测：先写 2 条跑红（`dev_wm1.valve_status: expected +0 to be 1`），实现后 `realtime.test.ts` **8/8**
  （投运类 7 个点位 = 1、报警类 5 个 = 0、阀门位全程 7 个时刻恒 1）；全量 `npm test` 63 文件 / **986 passed**；
- 后端实测：`dev_wm1.valve_status = 1`、`dev_gm1.valve_status = 1`、`dev_pt1.valve_open = 1`、
  `dev_em1.load_status = 1`、`dev_wm1.leak_alarm = 0`；
- 两页一致性复测（同一张 `twin-demo-pump`）：运行页与编辑器窗格的 `BFV-102 蝶阀` 现在都显"运行"；
- 全量 `e2e:sim` **30/30**；存量画面投影基线（只锁 id/model/fields）不受影响。

**影响面（如实记录）**：这是**行为变更**——凡绑 `dev_*.valve_status` 的图元，运行页的值从"0/关"变为"1/开"，
包括 3 张 iot 工艺画面、`demo-screen` 与 `twin-demo`、2 张家庭三表画面。命令下发（`$rsiot.send`）仍可写 0 关阀，
即"默认开着、可关"；这与 `valve_open` 的既有语义一致。真实 rs-iot 后端不受影响（本改动只在仿真后端）。

### 10.13 五类阀拆成五个模型键（2026-12-08，按用户"孪生要形似"的要求）

**用户否掉的方案**：把 112 个 `hp-*` 按类别批量映射到 11 个内置键。原话："蝶阀、球阀、安全阀、电磁阀，
这些阀的 2D 图元是不一样的。映射为 3D 模型后，3D 模型都一样了？……孪生的想法就是尽可能和物理世界的实物是形似的。"
结论：**不同 2D 符号不得共用一个 3D 模型键**，键按"2D 符号的辨识特征"分。

| 图元 | 旧键 | 新键 | 3D 形状（按 2D 特征搭） |
|---|---|---|---|
| `ah-gate-valve` | `valve:gate` | **不变**（内核内置） | 手轮 + 上升阀杆 |
| `ah-butterfly-valve` | `valve:control` | `valve:butterfly` | 薄对夹阀体（wafer）+ 可转阀板 + 顶置横杆 |
| `ah-ball-valve` | `valve:control` | `valve:ball` | 球形阀体 + 顶置长扳手（开时顺管、关时横管，与 2D `--ah-hdl` 同语义） |
| `ah-safety-valve` | `valve:control` | `valve:safety` | 角式阀体（下进侧出）+ 弹簧罩（5 圈缠绕）+ 提升杠杆 |
| `ah-solenoid-valve` | `valve:control` | `valve:solenoid` | 领结阀体 + 方形线圈盒（铜条绕组）+ 动铁芯（通电吸起） |

- 新增 `src/twin/valve-models.ts`（4 个构造器 + `registerValveModels()`），由 `custom-models.ts` 的
  `registerDemoTwinModels()` 一并注册（K4 注册表；`ViewView` / `TwinPane` 都已调用，幂等）；
  尺寸仍守内核约定 `s = min(w,d)×0.85`、`pipeStub(-s/2, s/2)`、法兰 `±s×0.22`——改了就管线脱开。
- 单测 `src/twin/valve-models.test.ts`（**6/6**）：几何指纹（网格数 + 几何体计数 + 包围盒）两两不同；
  喂"运行"40 帧后姿态确实变化（球阀/蝶阀初始=关，否则"静止与运行一样"会假绿）；图元语义 ↔ 模型键两处一致。
- 演示画面 `buildValveShowcaseScreen()`（`/view/valve-showcase?mode=both`）：罐 → 闸阀 → 蝶阀 → 球阀 →
  安全阀 → 电磁阀 → 流量计，6 条 sys-line 串成一条 3D 管线；状态取真实点位（安全阀绑 `dev_pt1.fault`，
  平时关闭、剧本 240–260s 抬起，能看见开合）。单测 `valve-showcase.test.ts`（**4/4**）：5 个阀归 5 个不同键、
  每个键都有构造器（不落 generic）、每条管线两端都是本画面设备（不断头）。
- 门禁：`vue-tsc` 0 错误；`vitest` **65 文件 / 996 passed**；`build` 12.5s（入口包 4,487.66 kB 不变）；
  `e2e:sim` **30/30**。浏览器实测：7 块铭牌（安全阀"停止"、其余"运行"）、2D 27 个图元 0 被裁、13 条文字全在。

### 10.14 「3D 模型映射」清单与工具页（2026-12-08，用户定四类口径）

**问题**：用户要"准确了解当前 2D 图元是否有**唯一对应**的 3D 模型"。原代码里这个事实查不到——
语义分散在 5 处（`AH_OVERRIDES` / `PI_META` / 图元 `twin` 节 / `DISPLAY_ONLY` / `S5 兜底`），
`modelSource` 只回答单张画面，且"唯一"这个概念根本不存在（`instrument` 被 7 个图元共用、`tank` 被 8 个）。

**用户口径（四类）**：① 有唯一对应的 3D 模型；② 无唯一模型、共用通用类别模型；③ 只能落灰盒；④ 不是可映射的图元。

**落地方案**（用户选定：工具页 + 顺手统一行业包三阀）：

| 文件 | 内容 |
|---|---|
| `src/twin/model-catalog.ts`（新） | 17 个键的**类别声明**：`dedicated`（为该类物件定做）/ `family`（通用类别，可多图元共用）+ 中文名/族/备注。放宿主——行业词进内核会撞 purity 门禁 |
| `src/twin/symbol-twin-map.ts`（新） | 纯函数 `symbolTwinRows()` / `symbolTwinSummary()`：`allSymbols() ∪ packSymbols()`（202 个）逐个 `classifyTwin`，合成 tier / model / modelSource / kind / declaredBy / sharedWith / flags |
| `src/twin/classify.ts` | 新增 `twinProvenanceOf()`（语义来自覆盖表/图元 twin 节/兜底/展示件/区域/连线，与 classify 同源）；`PI_META` 的 `pi-valve-ball/butterfly/relief` 改指 `valve:ball/butterfly/safety`（原来与宿主同名图元不同形） |
| `src/views/TwinModelsView.vue`（新） | 工具页 `/twin-models`（不是 SCADA 画面，故不受"画面必须图元组态"约束）：四类统计卡（可点筛选）、搜索、按模型键归类、同键数、行明细抽屉（2D 缩略图 + 全部字段）、导出 CSV |
| 导航 | 画面列表顶部导航 +「3D 模型映射」 |

**判据**（只有三个客观事实）：classify 判定 → 模型键可解析性（内核 `BUILTIN_MODEL_KEYS` / `registeredTwinModelKeys()`，
无需改内核）→ 键的 kind 声明。**"唯一"= 键 kind=dedicated**，不是"只有它在用"：同类物件共用专属键是对的；
清单用 `sharedWith` + `dedicated-shared` / `family-single` / `uncatalogued` / `unregistered-model` 标出可疑共用。

**实测分布（2026-12-08）**：202 图元 = **①14 / ②28 / ③112 / ④48**（①+②=42 与既有"有真形状设备数"口径一致；
③ 全是 `hp-*`；④ 47 个展示件 + 1 个区域框）。键分布：`tank` 8、`instrument` 7、`valve:check` 4、
`pump`/`motor`/`valve:control` 各 3、`valve:gate`/`fan`/`valve:ball`/`valve:butterfly`/`valve:safety` 各 2、
`valve:solenoid`/`flow-meter`/`agitator`/`compressor` 各 1；未被使用的键：`switch`（内核保留）。

**清单当场暴露并修掉的不一致**：`pi-valve-ball/butterfly/relief` 原指 `valve:control`（与宿主拆键后的
`valve:ball/butterfly/safety` 不同形）——已统一；仍留一处**待用户判断**：`pi-strainer-y`（Y 型过滤器）与
`pi-flange`（法兰）落在 `valve:check` 上，形状不合理，属 S3 时期的近似映射。

**验证**：`symbol-twin-map.test.ts` **14/14**（分布 14/28/112/48、键全登记、同键合计 42、行业包↔宿主同键、
语义来源与 classify 同源、错配可见）；e2e `twin-models.spec.ts`（四类计数 → 筛选行数 → 搜索 → 同键 → 抽屉）；
`vue-tsc` 0；`vitest` **66 文件 / 1010 passed**；`build` 12.4s；`e2e:sim` **31/31**；
浏览器实测：导航入口 1、计数 14/28/112/48、202 行、16 个键、① 筛选 14 行、搜 "ball" 2 行、抽屉字段齐全。

### 10.15 工具页重做 + 抽屉 3D 预览（2026-12-08，用户反馈"布局与主题要和前端整体一致"）

**诉求**：① 抽屉里除了 2D 图元，也要能看 **3D 模型**；② 页面视觉按前端整体规范重做。

**做法**：
- **顶栏复用**：改用 `src/styles/screen-list.css` 的 `.topbar/.brand/.topnav/.topbar-stats` + `ThemeToggle`，
  与画面列表/3D 列表同一套品牌、导航、激活下划线；右上是唯一主动作（导出 CSV，`type=primary`，与列表页主按钮同级）。
- **抽屉 3D**：用内核 `MtTwinViewer` 渲染**单图元合成文档**——尺寸取图元自身宽高 ×2、`tag = 图元 id`，
  于是 `classifyTwin` 给出的模型键与清单完全一致（**不是另画一个近似物**）；角色挂假字段 `demo.*`，
  挂载后连喂 6 帧（run=1 / level=55 / value=82.3），模型呈"开/运行"而不是离线灰。
  ④ 类不出 canvas，只给"不进 3D"说明；抽屉里隐藏内核的标题卡/视图按钮/图例/KPI/报告/铭牌，只留模型。
- **取景**：内核相机距离有 12 m 下限（厂区总览用），单个小设备会显得很远；预览窗内对 canvas 做
  `transform: scale(1.9)`（纯展示、不参与交互）等价推近镜头，不改内核取景公式。
- **主题**：3D 孪生视图的场景背景 `#10151b`、地面 `#1a2230`（与运行页同色系）；2D 缩略图卡改用浅底
  （图元 SVG 是深色描边，深底上会"黑底黑图"）；表格行缩略图同样加浅底 chip。
- **工程化细节**：搜索框移入表格卡头（消除页头右侧 800px 空档）；右侧模型键面板下半部补「四类口径」图例；
  抽屉加 `modal-class` + 非 scoped 规则给面板投影/左边框，头部补关闭按钮；浅色主题下 success 绿压深到
  `#136b39`（原 `--el-color-success` 在白底 4.05:1，未过 AA）。
- **e2e 增补**：抽屉里断言 2D `<img>`、3D `canvas` 可见；④ 类（`ah-panel-title`）断言无 canvas 且有"不进 3D"。
- 视觉审查：用图像理解子代理按"与画面列表一致性/布局问题/抽屉比例/浅色对比度"逐项复核，按意见修了两轮
  （黑底黑图、亮灰 3D 底、顶部空档、按钮规范、抽屉边界、绿色对比度）。

**验证**：`vue-tsc` 0；`vitest` **66 文件 / 1010 passed**；`build` 12.4s；`e2e:sim` **31/31**；
浏览器实测：顶栏 4 项导航（激活「3D 模型映射」）、`202 图元 · 42 有形状`、202 行且 202 个行缩略图、
抽屉 canvas 存在（球阀/安全阀/泵/灰盒四类都出图）、④ 类无 canvas、深/浅主题 `html.dark` 正确切换。
