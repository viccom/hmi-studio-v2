# 孪生术语表（单一事实源）

> 2026-12-08 定。**写代码、写文档、对话一律用本表的词**；同义词只允许出现在"别用"一列。
> 起因：同一个"模型"曾被用来指键、指函数、指场景里的对象、指 GLB 文件；同一个"3D"曾被用来指
> 两条互不相通的产品线。术语不固化，讨论 5 分钟就会跑偏。
>
> 相关文档：`docs/twin-render-pipeline.md`（渲染链路：源 → 屏，带行号）、`docs/plans/2026-12-07-twin-authoring-pipeline.md`（主方案）、
> `docs/plans/2026-12-08-twin-model-authoring.md`（模型作者能力，未开工）、`docs/twin-authoring-guide.md`（用户指引）。

---

## 0. 先分清两条 3D 线（最高频的误解）

| 术语 | 指什么 | 入口 / 代码 | 数据从哪来 |
|---|---|---|---|
| **3D 场景** | 独立的 3D 厂区/场景文档（`SceneDoc`），可放 GLB 资产、自由摆放 | `/screens3d`、`/edit3d/:id`、`/view3d/:id`；`src/modules3d/**`；内核 `./3d`（`MtSceneEditor`） | 3D 文档 + `public/models/*.glb` |
| **3D 孪生**（简称**孪生**） | 把一张 **2D 画面**按投影契约自动转成 3D（不是自由建模） | 运行页 `/view/:id?mode=2d\|3d\|both`、工具页 `/twin-models`；内核 `./twin`（`MtTwinViewer`） | 2D 画面文档 + 图元孪生语义 + 模型构造器 |

**两条线互不相通**：孪生不读 GLB 资产（现状），3D 场景不读 2D 图元。讨论任何"3D"问题前先说清是哪条。
"3D 场景"四个字**只**指上表第一行；2D 投影出来的那个视图叫 **3D 孪生视图**。

---

## 1. 2D 侧（输入）

| 术语 | 定义 | 代码标识 | 别用 |
|---|---|---|---|
| **图元** | 左面板里可拖的图形定义（宿主 60 个 + 行业包 142 个） | `HmiSymbol` / `packs/industry`；`src/symbols/*` | 符号（"符号模板"除外，见下） |
| **图元实例** | 画面文档 `json[]` 里的一项（id / tag / binfo / props / binds / twin3d） | `IExportDoneJson` / `IDoneJson` | 图元（单说"图元"时指定义） |
| **符号模板** | 用户把若干图元存成的组合图形（`/api/v1/symbols` 资源） | `lib/symbols-api.ts` 的 `combin_json` | 不要简写成"符号" |
| **图元孪生语义** | 图元声明"我在 3D 里是什么"：模型键 / 朝向 / 绑定 / 角色 / 阈值 / 占地预设 | `TwinRegisterMeta`（可序列化）→ `TwinSymbolRule`（展开后） | 符号规则、孪生配置 |
| **分类器** | 把图元实例判成 symbol / area / link / skip 的函数 | `classifyTwin`（宿主）、`makeRegistryClassify`（内核） | 投影器 |
| **覆盖表** | 宿主按 `tag` 写的**出厂默认**语义（按 tag 查表，先于图元自带语义） | `AH_OVERRIDES`、`PI_META`（`src/twin/classify.ts`） | 映射表、配置表 |
| **投影** | 2D 画面 → 地面布局（像素转米、占地、折线、模型键） | `projectTwin` → `TwinLayout` | 渲染、转换 |
| **自动投影** | 分类器给出的判定（含兜底），不是"自动识别形状" | — | AI 识别 |

## 2. 3D 侧（孪生的输出）

| 术语 | 定义 | 代码标识 | 别用 |
|---|---|---|---|
| **模型键** | 字符串，如 `valve:ball`、`tank`；图元语义里写的就是它 | `model` 字段；`TwinItem.model` | 模型名、模型 ID |
| **模型构造器** | 把模型键变成形状的**函数**：`(item) => TwinModel` | `TwinModelBuilder`；`registerTwinModel(key, builder)` | 构建器、生成器、模型类 |
| **模型实例** | 构造器在场景里产出的一份运行时对象（几何 + 行为闭包） | `TwinModel { group, update?, spinners, lamps, liquids }` | 模型（单说"模型"时按需限定，见 §6） |
| **内置键** | 内核自带构造器的 11 个键：`pump/fan/motor/agitator/tank/instrument/valve:gate/valve:control/valve:check/flow-meter/switch` | `BUILTIN_MODEL_KEYS`（`models.ts` 的 `switch`） | 系统模型 |
| **注册表键** | 宿主/插件用 `registerTwinModel` 注册的键（如 `valve:ball`、`compressor`） | `registeredTwinModelKeys()` | 自定义模型（太泛） |
| **模型来源** | 某个模型键最终由谁提供 | `modelSource`：`builtin` / `registry` / `host` / `generic` | 来源类型 |
| **灰盒** | 键认不出或没语义时渲染的通用盒子（仍是一台设备，有铭牌） | `buildModel` 的 `generic(item)`；`model: 'generic'` | 占位符、空模型 |
| **兜底判定** | 分类时"有 tag 但没规则"的降级（S5），结果是灰盒 | `FALLBACK`（`classify.ts`） | 灰盒（两者是因果，不是同义词） |
| **模型目录** | 键的类别声明：专属 / 族 + 中文名 | `MODEL_CATALOG`（`src/twin/model-catalog.ts`） | 模型注册表（那是运行期的 Map） |

## 3. 覆盖 / 覆写（最容易混的一组）

| 术语 | 作用域 | 存在哪 | 别用 |
|---|---|---|---|
| **覆盖表** | 全局（按图元 tag），出厂默认 | 代码：`AH_OVERRIDES` / `PI_META` | 用户映射、覆写 |
| **实例覆写** | 单个图元实例 | 画面文档的 `twin3d` 字段（label / orientation / yawDeg / offset / hidden / model） | 覆盖、覆盖表 |
| **注册覆盖** | 同键后注册者胜 | `registerTwinModel` / `registerConfig` | 覆写 |
| **图元级映射**（规划） | 全局，用户可编辑、可恢复默认 | 资源族 `twin-models` 的 `symbol-map` 文档（`docs/plans/2026-12-08-twin-model-authoring.md`） | **不要叫"覆盖表"** |

生效优先级（当前 + 规划）：

```
实例覆写 twin3d.model  >  图元级映射（规划）  >  覆盖表  >  图元自带 twin 节  >  tag  >  generic
```

## 4. 清单四类（`/twin-models` 的口径）

| 术语 | 判据 | 当前数量（2026-12-08） |
|---|---|---|
| **① 专属模型**（`dedicated`） | 键的 `kind=dedicated`（为这类物件定做） | 14 个图元 |
| **② 族共用**（`family`） | 键的 `kind=family`（通用类别形状，多图元共用） | 28 |
| **③ 灰盒** | 判成设备但 `model=generic` 或键未注册 | 112（全是 `hp-*`） |
| **④ 不进 3D** | 分类器判 `skip` / `area`（展示件、区域框） | 48 |

合计 202；不变量：①+② = 有真形状的设备数（42）、③ 全是 `hp-*`（`src/twin/symbol-twin-map.test.ts` 锁住）。
**"共用专属键"不是错**：同类物件（宿主球阀 + 行业包球阀）共用 `valve:ball` 是对的；不同类挤在一个键上才是错配。

## 5. 规划中才有的形态（现在还不存在）

| 术语 | 定义 | 阶段 |
|---|---|---|
| **模型 spec** | 可序列化的几何 + 行为描述（基本体拼装），由宿主编译成模型构造器；方案见 `plans/2026-12-08-twin-authoring-studio.md` | B1（方案已落盘，未开工） |
| **模型资产** | `.glb` 文件 + 对齐约定（单位/朝向/原点/节点命名），宿主异步加载后塞进模型实例 | B2（未开工） |

在这两个阶段落地前，说"模型"**一律**指 §2 里的"模型键 / 构造器 / 实例"三者之一，不许含糊带过。

## 6. 替换表（写的时候直接查）

| 别写 | 改成 |
|---|---|
| 符号 / 2D 符号 | **图元** |
| 符号规则 | **图元孪生语义**（或 `TwinSymbolRule`） |
| 模型（单说，指代不明） | **模型键** / **模型构造器** / **模型实例** / **模型 spec** / **模型资产** |
| 构建器 / 生成器 | **模型构造器** |
| 3D 场景（指 2D 投影出来的视图时） | **3D 孪生视图** |
| 覆盖表（指用户的映射时） | **图元级映射**（`symbol-map`） |
| 覆写（指出厂默认时） | **覆盖表** |
| 兜底灰盒 | 说清是**兜底判定**（原因）还是**灰盒**（结果） |
