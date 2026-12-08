# 孪生作者工作台：编辑器三态布局 + 参数化模型设计器（B1）

> 状态：**方案（2026-12-08 深度审查后修订版，待实施）**。
> 关联：`docs/plans/2026-12-08-twin-model-authoring.md`（模型作者能力总纲，§5/§6 由本文细化）、
> `docs/twin-authoring-guide.md`（组态人员指引）、`docs/twin-glossary.md`（术语：模型 spec / 构造器 / 实例）。
> 审查记录见 §11（每条发现 → 处置）。行号会漂移，以符号名为准。
> 目标读者：维护 hmi-studio-v2 的开发；最终用户是**不写代码的组态人员**。

---

## 1. 现状（实测，不是推测）

| 事实 | 证据 |
|---|---|
| 编辑器右侧孪生窗格是**固定 400px**，只能"开/关"，没有 2D-only / 3D-only / 可拖分栏 | `TwinPane.vue` `.twin-pane { width: 400px; flex-shrink: 0 }`；`EditView.vue` `.edit-main { display:flex }` |
| 窗格用 `v-if` 挂载，开关会**重建** 3D 场景；首帧文档靠 toggle 时 `getDoc()` 取 | `EditView.vue` `<TwinPane v-if="twinPane && liveDoc" …>` |
| 入口是顶栏一个纯文字按钮「3D 预览」，开合整个窗格 | `EditView.vue` `data-testid="twin-pane-btn"` → `toggleTwinPane()` |
| 窗格内三个页签：3D 预览 / 3D 属性 / 投影报告 | `TwinPane.vue` `.tp-tabs` |
| 运行页已有 并排 / 2D / 3D 三态（`?mode=` 查询参数），顺序是 `并排 · 2D · 3D` | `ViewView.vue` `.view-modes` / `setViewMode` |
| **3D 里点铭牌不会改编辑器的选中**：EditView 没监听 TwinPane 的 `select`；`selId` 只读编辑器选中 | `grep '@select' EditView.vue` 零命中；MtEdit 只暴露 `setImportJson/commitHistory/getDoc/getItem/patchItem` |
| **模型只在文档变化时重建**：viewer 只在 `watch(layout)` 时 `scene.update`，`refresh()` 只重算实时状态 | `mt-twin-viewer.vue` `watch(layout…)` / `defineExpose({ setPoint, refresh, layout, select })` |
| `v-show` 隐藏期间 `ResizeObserver` 量到 0，切回要显式重算——运行页已踩过 | `ViewView.vue` 注释"display:none 期间 contentRect=0，切回 2D/并排后显式重算一次" |
| 3D 属性页已能**选模型键**与**导入 GLB**，但"造新形状"仍只能写 `registerTwinModel` 代码 | `ad03d06`；`glb-assets.ts`；`model-key-options.ts` |
| 模型键下拉浮层曾翻到左侧压画布，已用 `fit-input-width` 修正 | `99aab5a`（浮层 x=1365… vs 面板 x=1599…） |

**问题**：做孪生画面时 2D 画布与 3D 预览永远各占一部分（画布被挤），只看 3D 时又关不掉 2D；
造形状完全没有页面入口（② 构造器仍是代码层）。

---

## 2. 目标与非目标

**目标**

1. 编辑器支持**三态布局**：`2D 组态` / `并排` / `3D 预览`，并排时分栏可拖、宽度可记忆。
2. 孪生窗格页签新增**平级入口「模型设计」**：页面内用参数拼装简单 3D 模型（spec），保存后成为模型键。
3. 把 ② 构造器从"只能写代码"变成"可写数据"：`spec（JSON）→ 编译器 → 同一 builder`，**内核零改动**。

**非目标**（避免做成第二个建模软件）

- 不做布尔运算（挖孔/合并）、倒角曲面、贴图、骨骼动画、自由节点图；
- 不替代 GLB：复杂件仍走「导入 GLB」或 Forma/img2threejs 产 GLB；
- 不做"把内置模型反编译成 spec"（内置是代码，没有可逆的数据形态）；
- 不改内核 `TwinModel` 契约、不动 `projectTwin`；**确需内核改动的点单独立项**（见 §9-1、§9-2），不在本方案里偷偷 patch。

---

## 3. 方案 A：编辑器三态布局

### 3.1 导航与模式

顶栏把单个「3D 预览」按钮换成**分段导航**：

```
[画面名]                     [ 2D 组态 | 并排 | 3D 预览 ]    版本  退出
```

| 模式 | 布局 | 说明 |
|---|---|---|
| `2d` | MtEdit 独占整宽 | 只组态；孪生窗格隐藏（**仍挂载**） |
| `both`（默认） | MtEdit ＋ 6px 分隔条 ＋ TwinPane | 可拖 |
| `3d` | TwinPane 独占整宽（内部页签不变） | 只看/调 3D |

```
2d:    ┌──────────────────────────────┐
       │            MtEdit            │
       └──────────────────────────────┘
both:  ┌──────────────────┬─┬─────────┐
       │      MtEdit      │▮│TwinPane │
       └──────────────────┴─┴─────────┘
3d:    ┌──────────────────────────────┐
       │           TwinPane           │
       └──────────────────────────────┘
```

**与运行页的词序差异（有意为之，写进口径）**：运行页是 `并排 · 2D · 3D`（看结果，并排优先）；
编辑器是 `2D 组态 · 并排 · 3D 预览`（做东西，2D 优先）。两处都叫「并排」「3D 预览」，
不再出现「3D 孪生」这个第三种叫法——同一个东西只有一个名字。

### 3.2 实现要点（都是坑，先写死口径）

1. **挂载与首帧**：TwinPane 由 `v-if` 改 `v-show`，**编辑器挂载即挂窗格**（不再等 toggle），
   首帧文档在挂载时 `getDoc()` 一次，之后走 `onDocChange`。MtEdit 的撤销栈、TwinScene 的相机/点位状态
   都不能因切模式丢。
   **打开落点（用户拍板 2026-12-08）**：单选一台设备时点入口 → 落「3D 属性」；**若窗格已开且当前页是
   「3D 预览」**，单选设备后自动切到「3D 属性」（组态人员点选设备的意图就是改它）。
   **边界（实施时补，2026-12-08）**：① 拖动图元选中**不切**（"预览 + 拖图元看 3D 跟随"是既有工作流 E3，
   按下即切会把 3D 藏掉）——按 pointerdown→pointerup 位移 <5px 判为单击；② 3D 独占下点铭牌由 TwinPane
   自己切页签（3D 选中不回写编辑器 selection，EditView 监听不到）。
2. **TwinPane 去掉固定 400px**：改 `flex: 0 0 <ratio>`，3D 独占时 `flex: 1`。
3. **切模式后两个画布都要重算尺寸**（运行页同款坑，`ViewView.vue` 注释有先例）：
   - 3D 侧：`TwinStage` 有 `ResizeObserver`，`display:none` 期间 contentRect=0；实测切回后 RO 自动重算
     （并排 760px 窗格 → canvas 背板 760×1065，无需额外 `nextTick` 触发）；
   - 2D 侧（maotu/MtEdit）：**P0 spike 已实测（2026-12-08）**：容器 2000→1240 后 `#mtCanvasArea` 仍是
     1280×800、图元屏幕位置不变（固定设计尺寸 + `transform: scale`）；外层 `overflow-hidden` 会裁但滚轮绑定
     平移（`canvasCfg.drag_offset`）、ctrl+滚轮缩放，内容始终可达 → **不响应容器是设计如此，无需 resize 派发，
     也无需内核改动**；
   验收必须包含"2D→3D→2D 后画布尺寸正确、图元位置不漂、滚动容器不截"。
4. **分隔条**：6px 宽，`role="separator"` + `aria-orientation="vertical"` + `aria-valuenow`；
   鼠标拖、双击复位、键盘 ←/→ 每次 ±20px（Shift ±80px）；clamp `[360, 容器宽-480]`。
   **拖动期间**：`setPointerCapture` + 给 MtEdit 盖一层 `pointer-events:none` 蒙层（否则拖分栏会触发框选/拖图元）。
5. **记忆**：`localStorage` 键 `webhmi_editor_layout` = `{ mode, ratio }`；**不写 URL**（`/edit/:id` 保持稳定，
   避免撤销/浏览器历史噪声；运行页仍用 `?mode=`，指引里一句话说明）。记忆的是**比例**，恢复时先 clamp 再写回。
   并排默认比例 **62/38**（用户拍板 2026-12-08）。
6. **窄视口降级**：容器宽 <1200px 时强制 `2d` 并提示"窗口太窄，已收起到 2D；拉宽后恢复上次模式"。
7. **3D 独占下要能换图元**（审查 P0-1）：MtEdit 没有 setSelection 出口（`defineExpose` 只有
   `setImportJson/commitHistory/getDoc/getItem/patchItem`）。v1 走**宿主回退**：
   TwinPane 记 `last3dSelected`，`selId = 编辑器单选 ? 编辑器选中 : last3dSelected`——
   `patchItem` 按 id 写，不依赖编辑器选中；但编辑器里的高亮不会跟着亮（这是 v1 的已知限制）。
   把"内核 MtEdit 暴露 `setSelection(ids)`"列为后续 K 项（`global.ts` 已有 `setSelectItems`，只差 expose）。
8. **testid 迁移**（审查 P0-3）：`twin-pane-btn` 被 `authoring-journey.spec`（1 处）+ `twin-editor.spec`（13 处）引用。
   新增 `edit-mode-2d / edit-mode-both / edit-mode-3d`，14 处引用全部改掉，不留旧 testid。
9. **视觉基线**：顶栏改分段按钮属视觉改动，按 AGENTS「视觉相关改动」出双主题截图 + 像素采样
   （`docs/plans/assets/baseline-*`）。

### 3.3 已拍板（2026-12-08，原待定项清零）

- 并排默认比例 **62/38**（进 §3.2-5）。
- 「单选一台设备时打开即落 3D 属性页；3D 预览页已开时单选设备自动切到 3D 属性」（进 §3.2-1）。
  实现：EditView 监听选中变化，`selIds.length===1 && tab==='preview'` 时把页签切到「3D 属性」；
  拖动选中不切（§3.2-1 边界①），3D 独占下点铭牌由 TwinPane 切（边界②）。

---

## 4. 方案 B：模型设计器（平级入口）

### 4.1 入口

`TwinPane` 头部页签由 3 个变 4 个，**平级**：

```
[ 3D 预览 | 3D 属性 | 模型设计 | 投影报告 ]
```

**实施修订（2026-12-08，用户实测）**：原设计是模态抽屉 `size="min(900px, 92vw)"`，实测体验不好——
抽屉盖住整页、切页签的心智模型被破坏。改为**页签内的容器**（`tp-design`，`v-show` 常挂载）：
380px 窗格与 3D 独占满宽都能自适应。
**块的划分（用户 2026-12-08 二次指点）**：左**一个**区块装「部件树 + 选中部件参数」（上下排，共用一个滚动区），
右**一个**区块是实时预览，占剩余全部宽度——此前把参数单独放第三列会把控件挤成一条缝（"材质"被切成"质"）。
预览实测 **440×776**（并排 760px 窗格下）。窗格 <560px 时两块摞起来（预览在上）。
预览 viewer 用 `v-if="active"`（内核 viewer 根固定打 `data-testid="twin-view"`，常挂载会多出一个隐藏同名节点撞 e2e strict mode）。

### 4.2 容器布局（实施后）

```
┌─ 模型设计 ───────────────────────────────────────────────────────────┐
│ 模型设计  造参数化 3D 模型；保存后自动挂到选中的设备   [导入] [+新建▾] │
│ ● 保存后挂到：dev_em1                                                 │
│ 我的模型  本机 · 2   [支架 ▸ 重命名/复制/谁在用/导出/删除] …           │
│ 模型名 [新建模型]  朝向 [立视 elevation ▾]  参考尺寸 [w][h][d] (w·h·d) │
├──────────────────────────────┬──────────────────────────────────────┤
│ 部件树 5 件                   │   实时预览                            │
│ +方块/圆柱/球/圆锥/圆环/管段/法兰│  （按当前图元尺寸，占剩余全部宽度；  │
│ ▸ body                        │   演示数据驱动 转/滑/灯/液位）        │
│   ▸ handle                    │                                      │
│ 部件「handle」                │                                      │
│ id / 材质 / 父件 / 尺寸/位置/旋转│                                      │
│ 行为：开合转… + 加行为         │                                      │
├──────────────────────────────┴──────────────────────────────────────┤
│ ✓ 校验通过（有警告，可保存）              [保存并挂到当前图元 / 未选设备…] │
└─────────────────────────────────────────────────────────────────────┘
```

- 未选设备时目标条变黄并明说"**不会挂到任何图元**"，按钮文案也变（`保存（未选设备，只存模型）`）——
  回答用户的问题 3：允许造"暂不关联"的模型是**有意**的（可先造好再挂 / 只做资产管理），但必须显式可见，
  不再是一句一闪而过的提示。
- 保存后：`spec:<id>` 注册 → 下拉「我创建的模型」组出现 → **自动挂到当前图元**（等同路径①）。
- 三个**起步模板**（安装支架 / 闸阀 / 立式罐）用 spec 手写，用于"改一个开始"。
- 不提供"内置模型另存为"（内置是代码，见 §2）。

### 4.3 「我的模型」管理面（审查 P2-11）

列表至少支持：重命名、复制（新 id）、删除（列出"谁在用"：扫当前画面文档里 `twin3d.model === 键` 的图元；
跨画面不扫，写明）、导出/导入（§7）。下拉只负责"选"，管理在设计器里。

### 4.4 保存后要让既有场景刷新（审查 P0-2）

模型只在文档变化时重建（§1）。spec 改了、文档没变 → 已挂该键的图元不会变。机制：
**注册表版本号 `modelsRev`**（宿主模块级 ref，`registerSavedSpecs`/保存/删除时 +1）→
TwinPane 与运行页把 `modelsRev` 作为 `MtTwinViewer` 的 `:key` 一部分 → 强制重挂。
代价是相机复位（与"换画面"同款），可接受；文档写明。

### 4.5 与「3D 属性」的分工

| 页签 | 管什么 | 不动什么 |
|---|---|---|
| 3D 属性 | 实例微调（铭牌/朝向/偏航/平移/隐藏）+ 选模型键 | 不造形状、不动 2D |
| 模型设计 | 造/改一个 spec（形状 + 4 类行为）+ 管理我的模型 | 不动 2D 画布、不改别的图元 |

撤销边界：spec 编辑**不进编辑器撤销栈**（它是资产，不是画面文档）；多标签页同时编辑同一 id = **后写覆盖**，界面提示。

---

## 5. spec 数据结构（v1）

### 5.1 示例

```jsonc
{
  "version": 1,
  "id": "my-bracket-ab12cd34",          // 模型键 = spec:<id>
  "name": "安装支架",
  "orientation": "elevation",           // elevation | plan | inline
  "ref": { "w": 0.8, "h": 0.4, "d": 0.4 },  // 参考尺寸（米）：spec 是按这个尺寸搭的，编译时整体缩放
  "parts": [
    { "id": "body",   "shape": "box", "size": [0.8, 0.08, 0.4], "pos": [0, 0.04, 0], "rot": [0, 0, 0], "mat": "steel" },
    { "id": "stem",   "shape": "cylinder", "size": { "r": 0.03, "h": 0.22 }, "pos": [0, 0.19, 0], "mat": "steel" },
    { "id": "handle", "shape": "box", "size": [0.4, 0.05, 0.06], "pos": [0, 0.3, 0], "mat": "yellow", "parent": "stem" },
    { "id": "lamp",   "shape": "sphere", "size": { "r": 0.04 }, "pos": [0.3, 0.35, 0], "mat": "steelDark" }
  ],
  "behaviors": [
    { "part": "handle", "type": "state-rotate", "axis": "y", "closed": -1.5708, "open": 0, "ease": 0.15 },
    { "part": "lamp",   "type": "lamp", "colorOn": "#34c47a", "colorOff": "#9aa3ad" }
  ],
  "anchor": { "inline": { "lengthFactor": 0.85, "flangeAt": 0.22 } } // 仅 orientation=inline 必填
}
```

### 5.2 基本体与参数（`size` 按 shape 取形态）

| shape | size | 说明 |
|---|---|---|
| `box` | `[sx, sy, sz]` | 三维 > 0 |
| `cylinder` | `{ r, h, segs?=32, axis?='y' }` | 立柱/筒 |
| `sphere` | `{ r }` | 轮毂/灯 |
| `cone` | `{ r0, r1, h }` | 锥台 |
| `torus` | `{ R, r }` | 手轮/弹簧圈 |
| `pipe` | `{ ro, ri, h }`（v1 简化为 `{ r, h }` 实心） | 管段 |
| `flange` | `{ r }`（厚度取内核 `flange()` 约定） | 法兰盘 |

### 5.3 材质枚举（对齐内核 `MAT`，不自造颜色）

`steel · steelDark · paint · paintDark · motor · concrete · concreteLight · rubber · yellow · copper · shell`。
**灯不是材质，是行为**（`lamp` 行为会把该件材质换成自发光）；液位同理（`level-fill`）。

### 5.4 行为（4 类，解释器统一生成 `update`）

| type | 参数 | 驱动 |
|---|---|---|
| `state-rotate` | `axis, closed, open, ease?` | `live.running` → 目标角 open，否则 closed |
| `state-slide` | `axis, closed, open, ease?` | 同上，位移两档 |
| `lamp` | `colorOn, colorOff?, intensityOn?` | 运行绿 / 故障红 / 停机灰（复用 `STATE_COLOR`） |
| `level-fill` | `range?: [0,100]` | `live.level` → `scaleY` |

行为在**该件父节点的局部空间**里生效（`axis` 是父空间轴）；`parent` 的旋转会带着子件走。

### 5.5 校验（保存前；分"错误"与"警告"）

| 规则 | 级别 | 理由 |
|---|---|---|
| `size` 每一维 > 0；`pos/rot` 有限数 | 错误 | 退化几何渲染成破面 |
| `parts` 非空、`parts.length ≤ 60`、`parts.id` 唯一 | 错误 | 单模型网格预算（1000 台场景实测 17 网格/台为基准） |
| `behaviors[].part` 必须存在；`type` 限 4 种；`axis` ∈ x/y/z | 错误 | 行为引用悬空 = 静默不动 |
| `parent` 必须存在且不成环 | 错误 | 场景图成环直接崩 |
| `orientation=inline` 必须给锚点 | 错误 | 见 §5.6，否则管线脱开（2026-12-07 踩过） |
| `id` 是 slug、名称非空、`ref` 三维 > 0 | 错误 | 注册键（`spec:<id>`）与整体缩放的前置条件 |
| 新键与已有键**几何指纹相同** | **警告**（不拦） | 同形仅行为不同是合法变体；指纹 = 网格数 + 几何体计数 + 包围盒（`valve-models.test.ts` 的方法） |
| `ref` 与实际包围盒偏差 > 10% | 警告 | 提示"参考尺寸没更新"，避免缩放失真 |

### 5.6 尺寸缩放与朝向（审查 P1-5 / P1-6）

- **缩放**：spec 按 `ref` 搭；编译时 `k = min(item.top / ref.h, item.w / ref.w, item.d / ref.d)`，整体均匀缩放
  （三轴同比，不拉伸）。`orientation=inline` 时长度由 `s = min(w,d) × 0.85` 驱动，锚点按 §6 契约。
- **朝向冲突**：实例的占地/朝向来自**图元规则**，`twin3d.model` 只换键。挂载时若
  `spec.orientation ≠ 有效 orientation`（例如把 inline 的阀 spec 挂到 elevation 的泵图元上）→
  界面提示并**自动写 `twin3d.orientation`**（可撤销）；不自动拒绝。
- **`spec:` 前缀是硬要求**：注册表优先于内置键（`models.ts` 的 `buildModel` 先查注册表），
  无前缀的 `pump` 会**遮蔽**内置泵；`spec:` 同时避免与 `glb:`、内置键撞名。

---

## 6. 编译器、注册与启动登记

- 位置：宿主 `src/twin/spec-models.ts`（与 `valve-models.ts` / `glb-models.ts` 同级），
  `specToBuilder(spec): TwinModelBuilder`，用内核导出的 `mesh / MAT / pipeStub / flange / lamp` 拼装；
- 行为解释器：一个通用 `update(dt, t, live)`（§5.4）；
- inline 管件守内核约定：`s = min(w,d) × 0.85`、`pipeStub(-s/2, s/2)`、法兰 `±s × 0.22`、`PIPE_Y=0.55`、`PIPE_R=0.11`；
- **启动登记**（与 GLB 资产同款，三处都要）：`registerSavedSpecs()` 在 `ViewView` / `TwinPane` / `TwinModelsView`
  调用，读 `localStorage` → 逐个 `registerTwinModel('spec:'+id, specToBuilder(spec))`；并递增 `modelsRev`（§4.4）；
- 未注册的 `spec:` 键（换机器/清缓存）→ 内核落 generic + `model-missing` 提示（可观测，不静默）；
- `model-key-options.ts` 加「我创建的模型」组（键 `spec:`，标签 `name`，hint = 部件数）。

---

## 7. 存储与迁移

| 层 | v1 做法 | 后续 |
|---|---|---|
| spec 本体 | `localStorage` 键 `webhmi_twin_specs`（`{ [id]: spec }`），模型键 `spec:<id>` | 资源族 `twin-models`（真后端加端点 → 团队共享 + 版本回滚） |
| 画面引用 | 只存键（`twin3d.model`），随画面保存/版本/回滚 | 不变 |
| 迁移 | 导出/导入：`{ "version": 1, "specs": [ … ] }`（单件即数组长度 1） | 资源族落地后批量导入 |

与 GLB 资产库同款边界（本机浏览器、与 GLB 共用 ~5 MB 配额），界面与指引都写明。
多标签页：同 id 后写覆盖（§4.5）。

---

## 8. 分阶段实施与验收

| 阶段 | 内容 | 验收（可执行） |
|---|---|---|
| **P0 spike（半天）** | 只验证一件事：编辑器 2D 画布在容器尺寸变化（并排⇄2D、拖分栏）时是否正确重测量；不行则试 `dispatchEvent('resize')` | 2000 宽下切三次模式 + 拖分栏到 480px：图元位置不漂、滚动容器不截；结论写回 §3.2-3 与 §9-1 |
| **P1 布局** | 分段导航（`edit-mode-*`）+ `v-show` 常挂载 + TwinPane 去 400px + 分隔条（指针捕获/蒙层/键盘）+ 记忆 + 窄屏降级 + 3D 选中宿主回退 + 打开落点（单选→3D 属性；预览页开时单选自动切）+ 14 处 testid 迁移 + 视觉基线 | e2e：三态切换后 2D/3D 尺寸正确；拖分栏后比例变化、刷新后记忆、<1200 强制 2D 有提示；三次切换 canvas 仍是同一 DOM 节点；3D 独占下点铭牌→3D 属性页切到该图元；单选设备打开窗格→直接落「3D 属性」；3D 预览页开时单选→自动切「3D 属性」 |
| **P2 spec 数据层** | 类型 + 校验（错误/警告分级）+ `specToBuilder` + `registerSavedSpecs` + `modelsRev` + 下拉分组 | 单测：7 条错误规则各自拒绝、2 条警告各自放行；编译确定性（同 spec 两次指纹相同）；四类行为 40 帧后姿态变化；缩放 `k` 三向取 min；inline 锚点与 `s/法兰` 契约逐位一致；启动登记幂等 |
| **P3 设计器 UI** | 页签内容器（我的模型 / 部件树 / 预览 / 参数 / 行为 / 校验提示）+ 保存并挂图元 + 保存后 `modelsRev` 触发重建 + 朝向冲突提示与自动写 + 未选设备显式提示 | e2e：造 3 件 spec→保存→下拉出现→自动挂图元→保存画面→运行页 3D 渲染（无 fallback/model-missing）；再改 spec→预览里形状随之变化；未选设备→提示"不会挂到任何图元"，画面里无 `spec:` 引用 |
| **P4 模板与文档** | 3 个起步模板 + 导出/导入 + 指引新增一节（含与运行页词序差异、本机边界） | 模板各一条单测（编译通过、指纹唯一）；按指引能改出一个模板件 |

依赖：P0 → P1；P2 可与 P1 并行；P3 依赖 P1（入口页签）与 P2；每阶段结束跑全量门禁并同步 AGENTS 计数。

### 实施状态（2026-12-08，P0–P4 全部落地）

| 阶段 | 提交 | 与本文的偏差（都已在正文注明） |
|---|---|---|
| P0 + P1 | `8917912` | 3D 侧 resize 实测 ResizeObserver 已够（无需 nextTick 显式触发）；拖动选中不自动切属性页（保住 E3），3D 点铭牌由 TwinPane 自己切 |
| P2 | `6514744` | 校验实际 7 组错误 + 2 条警告；指纹用于"模型之间同形"警告（不比内置键） |
| P3 | `d2f2d25` | 预览直接给 viewer 的 `modelBuilder` 喂草稿（不靠注册表时序）；inline 预览的"示意管线"由编译器的底管+法兰承担，不再另加 2D 管线 |
| P4 | 见下一个提交 | 刚体导入同 id 自动换新 id（不覆盖本机已有） |

门禁：typecheck / vitest / build / e2e:sim 全绿（计数见当时提交信息与 AGENTS）。

---

## 9. 风险与未决

1. **切模式后的 2D 画布 resize**（P0 spike 定论）：若 `dispatchEvent('resize')` 也无效，需要内核 `MtEdit` 暴露重测量入口——**另立 K 项**，不在本方案 patch。
2. **3D 独占下的选中同步**：v1 宿主回退（编辑器高亮不跟）；彻底解决要内核暴露 `setSelection(ids)`（`global.ts` 已有 `setSelectItems`）——后续 K 项。
3. **`v-show` 下 3D 持续渲染**：rAF 在 2D 模式仍跑；v1 接受并**测量**（P1 验收加一条 CPU/GPU 占用记录），若超标再立项 `pause/resume`。
4. **`modelsRev` 强制重挂的代价**：相机复位；与"换画面"同款，可接受，界面可提示。
5. **spec 表达力边界**：布尔挖孔/曲面/贴图做不到；复杂件引导去 GLB，不做"半吊子建模"。
6. **本机存储配额**：spec 与 GLB 共用 ~5 MB；超限时提示删除而不是静默失败。

---

## 10. 与既有计划的关系

- `2026-12-08-twin-model-authoring.md` §5（A 映射）已部分落地（选键/导入 GLB）；本文是其 **B1 的细化**；
- 本文落地后，② 构造器这一层对"简单件"变成数据；③ 实例层不变；④ 资产层多一类 spec；
- 术语沿用 `docs/twin-glossary.md`：**模型 spec**（数据）、**模型构造器**（函数）、**模型实例**（场景里的 Group）、
  **模型键**（`spec:<id>` / `glb:<id>` / 内置键）。

---

## 11. 深度审查结论（2026-12-08，逐条对照代码）

| # | 发现 | 证据 | 处置 |
|---|---|---|---|
| P0-1 | 3D 独占下 3D 属性换不了图元（3D 选中不回传） | EditView 无 `@select`；MtEdit `defineExpose` 无 setSelection | **已修订**：§3.2-7 宿主回退 + §9-2 后续 K 项 |
| P0-2 | spec 保存后既有场景不刷新 | viewer 仅 `watch(layout)` 重建，`refresh()` 只重算 live | **已修订**：§4.4 `modelsRev` + §6 |
| P0-3 | `twin-pane-btn` 14 处 e2e 引用未迁移 | `authoring-journey` 1 + `twin-editor` 13 | **已修订**：§3.2-8、P1 验收 |
| P1-4 | "同一套词与顺序"与运行页不符 | 运行页 `并排·2D·3D` | **已修订**：§3.1 明示有意差异，去掉「3D 孪生」第三种叫法 |
| P1-5 | 缩放口径自相矛盾、只按 top | 原 §6 | **已修订**：`ref` + `k=min(top/h, w/w, d/d)`，§5.6 |
| P1-6 | orientation 冲突未处理 | 实例朝向来自图元规则 | **已修订**：提示 + 自动写 `twin3d.orientation` |
| P1-7 | schema 欠定义（基本体参数/材质/灯混材质/有限数/唯一 id/轴向语义） | 原 §5 | **已修订**：§5.2–5.5 |
| P1-8 | 指纹唯一作硬校验误伤 | — | **已修订**：降为警告，§5.5 |
| P2-9 | v-show resize 陷阱有先例 | `ViewView.vue` 注释 | **已修订**：P0 spike + §3.2-3 |
| P2-10 | 拖分栏指针穿透 | — | **已修订**：§3.2-4 |
| P2-11 | 我的模型管理面/导出格式缺失 | — | **已修订**：§4.3、§7 |
| P2-12 | 启动登记三处未写 | `registerSavedGlbAssets` 先例 | **已修订**：§6 |
| P2-13 | inline 预览无示意管线 | — | **已修订**：§4.2 |
| P2-14 | 撤销/多标签页边界未写 | — | **已修订**：§4.5 |
| P2-15 | 视觉基线门禁未列 | AGENTS | **已修订**：§3.2-9 |
| P2-16 | 抽屉尺寸写死 | — | **已修订**：先定 `min(900px, 92vw)`，实测体验差 → 改为页签内容器（见 §4.1 实施修订） |
| P2-17 | "单选即落 3D 属性"未经确认 | 上一版实现被中断 | **已修订**：移入 §3.3 待定 |
| P3-18 | 浮层 x=1366/1365 不一致 | — | **已修订**：§1 |
| P3-19 | 比例记忆 vs 像素 clamp | — | **已修订**：§3.2-5 |
| P3-20 | `spec:` 前缀理由不足 | `buildModel` 先查注册表 | **已修订**：§5.6（遮蔽内置键是硬理由） |
| P3-21 | v-show 后首帧文档来源未写 | — | **已修订**：§3.2-1 |

**待拍板项已清零（2026-12-08）**：并排默认 62/38；单选设备即落「3D 属性」页（3D 预览页已开时自动切换）。
