# 模型作者能力：2D↔3D 映射关联 + 几何拼装 + GLB 导入

> 状态：**需求已立项，未开工**（2026-12-08 由用户确认"作为完善的产品确实需要"）。
> 前置阅读：`docs/plans/2026-12-07-twin-authoring-pipeline.md`（下称"主方案"）§2/§4ter/§5。
> 本文只回答一件事：**不写代码，怎么让 2D 图元拥有 3D 模型**。
> **术语**：模型键 / 模型构造器 / 模型实例 / 模型 spec / 模型资产、覆盖表 vs 实例覆写 vs 图元级映射，见 [`docs/twin-glossary.md`](../twin-glossary.md)。

---

## 1. 现状（2026-12-08 实测，不是推测）

| 事实 | 证据 |
|---|---|
| 全库 202 图元 = ①专属 14 / ②族共用 28 / ③灰盒 112 / ④不进 3D 48 | `src/twin/symbol-twin-map.test.ts`（14 条）+ `/twin-models` 页面 |
| 3D 模型是**代码函数**，不是资产 | 内核 `src/twin/models.ts`（11 个键，49 处 `Box/Cylinder/Sphere/Torus` 构造）；宿主 `src/twin/valve-models.ts`（4 阀）+ `custom-models.ts`（压缩机），经 `registerTwinModel(key, builder)` 注册 |
| 模型构造器只拿得到实例参数 | `TwinModel = { group, update?, spinners, lamps, liquids }`（`hmi-core/src/twin/models.ts` 的 `TwinModel`）；`hmi-core/src/twin/scene.ts` 的 `frame()` 每帧只调 `model.update(dt,t,live)`——**parts 数组是元数据，内核不自动驱动** |
| 没有模型资源 | 仿真后端只有 `screens / scenes / symbols` 三族（`mock-backend/server.ts` 的资源族路由正则、`store.ts` 的 `ResourceStore` 三族）；`symbols` 是"用户符号模板"（`lib/symbols-api.ts` 的 `combin_json`），**不能挪用** |
| `/twin-models` 只能"看" | 2026-12-08 已上线四类清单 + 抽屉 3D 预览；无编辑/保存 |
| 主方案对"模型作者"的覆盖 | §2 的"全程不写代码"范围是**画面组态**（拖图元/连管线/绑点位）；§4ter.2 的分档表明确"模型键 `model` 覆写**第二阶段不给**（单实例）"；K4/K5 只解决"**插件包用代码**带形状" |

结论：**缺三样东西**——可持久化的模型数据格式、模型资源接口、作者 UI。

---

## 2. 需求（用户 2026-12-08 定）

作为完整产品，需要两组能力：

- **R1 2D↔3D 映射关联**：在页面上给某个图元指定/更换模型键，实时看效果，可恢复默认。
- **R2 造新形状**（当已有键都不像时）：
  - **R2a 拼几何体**：用基本体（方/柱/球/锥/环/管段/法兰）拼一个形状，声明哪些件随状态动。
  - **R2b 导入 GLB**：用外部建模软件做好、导入进来。

**非目标**（明确不做）：不做"任意画面一键转高质量 3D"；不改 2D 图元的绘制；不为 112 个 `hp-*` 逐一写代码；
不在内核里塞行业词表（内核只负责"怎么读"，形状与语义都由宿主提供）。

---

## 3. 三条路线对比

| | **A 映射关联（R1）** | **B1 几何拼装（R2a）** | **B2 GLB 导入（R2b）** |
|---|---|---|---|
| 用户做什么 | 从已有键里挑，看 3D 预览 | 基本体 + 材质 + 位姿 + 行为 | 上传 `.glb` + 对齐锚点 |
| 需要什么技能 | 只需判断"像不像" | 摆积木（无需写码） | 会用 Blender/SketchUp |
| 解决什么 | 112 个灰盒里"其实有相近形状"的那批 | "没有相近形状"的新物件 | 照片级还原 |
| 成本（估计） | **1–2 天** | **约 5 天**（编辑器 UI 是大头） | **3–5 天 + 资产制作** |
| 依赖 | 新增资源族 + 分类合成 | A 的数据层 + spec interpreter | B1 的资产/预览链路 + GLB 加载 |
| 主要风险 | 全局影响面 | **行为绑定 + inline 尺寸锚点** | 资产对齐/授权/体积 |

推荐顺序：**A → B1 → B2**。A 做完能立刻救回一批灰盒，同时为 B1/B2 打出"预览即验收"的地基。

---

## 4. 数据与生效链（三条路线共用）

### 4.1 存在哪

**新开资源族 `twin-models`**（与 screens/scenes/symbols 同构：list/get/put/del/versions/rollback）：

- 仿真后端：`ResourceStore` 加第四族 + 路由正则放行（`mock-backend/server.ts` 的路由正则、`store.ts` 的 `MockDb` 四族门面）。
- **真后端必须补同构端点**（`/api/v1/twin-models…`）——这是实施前置，不是本仓能单方面决定的。
- 不复用 `symbols`（会混进用户符号模板列表）、不复用 `screens`（会出现在画面列表）。

文档形态（两类）：

```jsonc
// 1) 图元映射表（symbol-map，单文档）
PUT /api/v1/twin-models/symbol-map
{
  "version": 1,
  "overrides": {
    "hp-pumpjet": { "model": "pump", "orientation": "elevation", "binding": "state",
                    "roles": { "run": "props.animation.val" }, "threshold": 0.5,
                    "extentsPreset": "box" }
  }
}
// 字段复用内核 TwinRegisterMeta（已有 validateTwinRegisterMeta 校验）

// 2) 模型 spec（一键一文档，B1；B2 用 asset 字段）
PUT /api/v1/twin-models/valve:needle
{ "kind": "dedicated", "title": "针阀", "spec": { /* 见 §6 */ } }
```

**持久化警告**：仿真后端是内存态，重启回 seed。演示期要么把 spec seed 进 `seed.ts`，要么接受"重启即丢"；
**真后端落地前，不能让用户把它当生产功能用**。

### 4.2 生效链（回答主方案 §4ter.2 的"两处真源"）

```
实例覆写 twin3d.model                 （最高，单实例特例，报告标注）
  > 图元级用户映射（新，持久化）        （全局语义的唯一来源）
    > 覆盖表默认值 AH_OVERRIDES / PI_META（代码里的出厂值）
      > 图元自带 twin 节
        > tag
          > generic
```

- 实现：启动/保存后把"默认覆盖表 ∪ 用户映射"**合成一张表**交给 `makeRegistryClassify`（`src/twin/classify.ts` 的 `createTwinClassify`），
  不在运行期做两处判断——这就是"单一事实源"。
- 与 §4ter.2 的差别：那条拒绝的是**单实例**改 `model`（会让"图元语义"出现两处真源）；
  图元级映射是**全局语义本身的编辑**，仍然只有一处。`twin3d.model` 作为既有特例保留（可报告标注"此实例有模型覆写"）。
- 恢复默认 = 从覆盖表删掉该 tag，tier 自动回到 ③。

### 4.2bis 落地状态：单实例覆写已给 UI（2026-12-08，用户要求）

本文 §4.2 把"图元级映射"写成规划项；用户 2026-12-08 明确要求"让人类用户在 2D 编辑器里自建 3D 模型"，
于是**先落地了最可逆的一档**：

- `twin3d.model`（单实例覆写）从编辑器「3D 属性」页开放：下拉 = 内置 11 键 + 注册表键 + 本机 `glb:` 资产；
- `glb:` 键 = 本机导入的 GLB（localStorage 资产库 + 宿主 `registerGlbModel`），落在**画面文档**里，
  字节存本机；运行页/工具页/编辑器三处都已登记；
- 与 §4.2 的关系不变：这仍是**实例级**覆盖，不是"图元级用户映射"；正式资源族（`twin-models`）
  与团队共享资产仍未做（需要真后端端点）。

> **B1 的细化方案已另立**：[`2026-12-08-twin-authoring-studio.md`](2026-12-08-twin-authoring-studio.md)
> （编辑器三态布局 2D/并排/3D + 可拖分栏 + 平级入口「模型设计」+ spec DSL v1 + 存储与分阶段验收）。
> 本文 §5/§6 保留为总纲，实施细节以那份为准。

### 4.3 尺寸与锚点契约（B1/B2 必须遵守）

- 模型只拿 `item.w / d / top`（2D 框，米）与 `rotY`；**尺寸永远来自 2D 框**，模型侧不另开一套。
- `inline` 管件：`s = min(w,d) × 0.85` 是阀体沿管轴长度，`pipeStub(-s/2, s/2)` 是穿管，法兰在 `±s × 0.22`，
  管高 `PIPE_Y = 0.55`、管径 `PIPE_R = 0.11`（`blocks.ts` / `materials.ts`）。
  **改了这些，3D 管线端点就与阀体法兰脱开**（2026-12-07 实测踩过）。
- B1 编辑器要把这些量作为"锚点"暴露（管口位置/法兰位置），而不是让用户自由摆放管段。
- 新建键时必须选 `kind`（`dedicated` / `family`）并写进 `model-catalog` 的持久化扩展，
  否则 `/twin-models` 的四类口径失真（`symbol-twin-map.ts` 的 tier 判据）。

---

## 5. 阶段 A：映射关联（最小可用）

**范围**：只做"给已有图元指定已有键"，不造几何。

### 5.1 UI（`/twin-models`）

行操作「改映射」→ 抽屉里：

1. 模型键下拉：16 个已注册键，带中文名 + kind（`MODEL_CATALOG`）；
2. 右侧 3D 预览**实时换成所选键**（复用现有单图元合成文档，`TwinModelsView.vue` 的 `previewDoc`）；
3. 「保存」前展示**影响面**：该图元被哪些画面用到（扫 `screens` 资源里 `tag` 命中），提示"改的是全局映射"；
4. 「恢复默认」→ 删除覆盖项；
5. 保存后：该行 tier / 同键 / 报告与质量角标自动重算。

### 5.2 验收

- `hp-pumpjet` 从 ③ 改为 ②（`pump`）→ `/twin-models` 计数 ③ −1、② +1；
- 打开一张用到它的画面：3D 出现泵形、投影报告无 `fallback`；
- 恢复默认 → 回灰盒、计数复原；
- 版本回滚 → 回到上一版映射；
- 单测：覆盖合并（用户映射压过默认）、恢复默认、非法 meta 被 `validateTwinRegisterMeta` 拦下；
- e2e：改映射 → 预览 → 保存 → 运行页 3D 有形状 → 恢复默认。

### 5.3 风险

- **全局影响**：一个映射改动影响所有用到该图元的画面 → 影响面提示 + 版本回滚是硬要求；
- **误配**（形状明显不像）：预览就是验收口，另外 tier 仍标 ①/②，不做"像不像"的自动判断。

---

## 6. 阶段 B1：几何拼装（基本体 DSL）

### 6.1 spec 结构（草案）

```ts
interface TwinModelSpec {
  key: string
  title: string
  kind: 'dedicated' | 'family'
  family?: string
  orientation: 'elevation' | 'plan' | 'inline'   // 与 TwinRegisterMeta 对齐
  parts: Array<{
    id: string
    shape: 'box' | 'cylinder' | 'sphere' | 'cone' | 'torus' | 'pipe' | 'flange'
    size: [number, number, number] | { r?: number; rTop?: number; h?: number }
    pos: [number, number, number]
    rot?: [number, number, number]
    mat: 'paint' | 'paintDark' | 'steel' | 'steelDark' | 'concreteLight' | 'yellow' | 'copper'
    parent?: string                                // 组成子装配（如扳手挂在阀杆上）
  }>
  behaviors: Array<
    | { part: string; type: 'state-rotate'; axis: 'x'|'y'|'z'; closed: number; open: number; ease?: number }
    | { part: string; type: 'state-slide';  axis: 'x'|'y'|'z'; closed: number; open: number }
    | { part: string; type: 'lamp'; colorOn: string; colorOff?: string; intensityOn?: number }
    | { part: string; type: 'level-fill'; axis: 'y'; range: [number, number] }
  >
}
```

- 覆盖的正是现有手写模型里的四类动作：开合转（球阀扳手/蝶阀阀板）、吸合平移（电磁阀铁芯）、状态灯、
  液位面（罐）——**不做骨骼/粒子/贴图动画**，复杂的仍写代码 `registerTwinModel`。
- interpreter 放**宿主**：`specToBuilder(spec) => TwinModelBuilder`，用内核导出的 `mesh / MAT / pipeStub / flange /
  lamp` 拼装，并生成一个通用 `update` 解释 behaviors；**内核零改动**（`registerTwinModel` 已够用）。
- 同形判定：沿用 `valve-models.test.ts` 的几何指纹法（网格数 + 几何体计数 + 包围盒），
  新建的键不得与已有键指纹相同（防"又造了一个同形物"）。

### 6.2 编辑器（表单式，不做 3D 拖拽）

左：部件树（增删/分组）；中：实时 3D（复用 `MtTwinViewer` 单图元预览）；右：选中部件的尺寸/位姿/材质 +
行为列表。保存前校验：`parts` 非空、尺寸 > 0、behavior 的 `part` 必须存在、`kind` 必填、
网格总数 ≤ 60（性能上限）、`inline` 时必须给管口锚点。

**推荐起点**：把 16 个内置模型导出成 spec 当模板（"另存为副本再改"），比空白起步可用得多。
这需要一次性把内置构造器翻译成 spec（只做常用的 6–8 个即可）。

### 6.3 验收

- 新建 `valve:needle`（6 个基本体 + 2 个 behavior）→ `/twin-models` 出现该键（① 若 dedicated）；
- 把某图元映射过去 → 运行页可见、开合/灯有效；
- 刷新/重启（真后端）后仍在；
- 新建键的指纹与全部已有键不同；
- e2e：新建 spec → 保存 → 映射 → 运行页出形状。

---

## 7. 阶段 B2：GLB 导入

### 7.1 资产与加载

- 上传 `.glb`（限制：单文件 ≤ 8 MB、三角形 ≤ 5 万、无骨骼）→ 存资产服务（仿真后端可静态托管；
  真后端需要资产端点）。**参考现有先例**：`src/modules3d` 的 `GLTFModel` 与 `asset-urls.ts`（3D 厂区场景那条线，
  机制可复用，语义不同）。
- 加载放宿主：builder 返回空 `group`，`GLTFLoader` 异步加载完成后 `group.add(scene)`，
  遍历设置 `castShadow/receiveShadow`；失败 → 落灰盒 + 报告提示（新 reason，如 `asset-missing`）。
  `three/examples/jsm/loaders/GLTFLoader.js` 已在依赖里，**内核无需改动**。

### 7.2 约定（必须写死并校验，否则每个资产都要手调）

| 约定 | 值 |
|---|---|
| 单位 | 米（1 unit = 1 m） |
| 上方向 | +Y |
| 原点 | 设备中心的地面投影点（elevation/plan）；`inline` 时落在管轴中心、沿 +X 为流向 |
| 缩放到实例 | 按 `item.w/d/top` 最大边归一（可选"固定比例"，供不规则件） |
| 状态节点命名 | `lamp_*`（灯）、`spin_*`（随运行转）、`liquid`（液位面，按 scaleY 驱动） |

- 校验：导入时检查包围盒（空/异常比例拒绝）、节点命名（无灯则渲染仍可用，只是没有状态反馈）。

### 7.3 验收

- 导入一个 >1 MB 的 GLB → 预览可见、方位正确；映射后运行页可见；
- 关闭抽屉后 WebGL 资源释放（沿用现有"8 个图元逐个开合、canvas 归零"的探测法）；
- 真后端刷新后仍在；失败资产落灰盒并有报告提示。

---

## 8. 与主方案的关系

- 主方案 §4ter.2 的分档表只拒绝**单实例** `model` 覆写；本文的**图元级映射**不在其列。实施时在该行补一句交叉引用。
- K4（模型注册表）是 B1/B2 的落地机制，**不需要升级**：spec interpreter 与 GLB builder 都是宿主注册的构造器。
- K5（包自带 `twin` 节 + 包内 `registerTwinModel`）仍是"插件作者写代码"的路径；三条路径并存：
  代码构造器 / spec / GLB。

---

## 9. 实施顺序与门禁

| 阶段 | 内容 | 估计 | 门禁 |
|---|---|---|---|
| A | 资源族 + 映射合成 + 改映射 UI + 影响面/回滚 | 1–2 天 | typecheck / vitest（合并、恢复默认、校验）/ build / e2e:sim（改映射→运行页） |
| B1 | spec 结构 + interpreter + 表单编辑器 + 内置模板导出 | 约 5 天 | 上述 + 指纹唯一性 + spec 校验用例 |
| B2 | 资产上传/托管 + GLTF 加载 + 命名约定 + 校验 | 3–5 天 + 资产 | 上述 + 资源释放探测 + 失败降级 |

每阶段先写用例再实现；`/twin-models` 的四类计数与 `symbol-twin-map.test.ts` 的分布断言要随新键同步更新
（新增键会改变 ①/② 的计数，测试里锁定的是"1+2=有形状设备数"与"3 全是 hp-*"这两条不变量）。

---

## 10. 未决问题（需要用户拍板）

1. **映射粒度**：全局（本文默认）还是"仅当前画面"？前者省事、后者安全；可两者并存（画面级优先，存画面文档）。
2. **真后端资源端点**：`/api/v1/twin-models` 由谁提供？没有它，A 阶段只能用于演示（仿真内存态）。
3. **B1 是否需要"从内置模型另存为起点"**（本文建议要，否则空白起步几乎做不出可用形状）。
4. **GLB 资产的授权与托管**：用谁家的资产、放哪、是否允许用户上传。
