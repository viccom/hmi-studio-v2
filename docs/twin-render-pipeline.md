# 3D 孪生渲染链路（源 → 屏，带行号）

> 2026-12-08 立。回答"浏览器里那个 3D 立体物是怎么来的"。
> **本文只讲 3D 孪生**（2D 画面 → 投影）；`SceneDoc` 那条 3D 场景线不在此列（术语见 [`twin-glossary.md`](twin-glossary.md) §0）。
> 行号基准：v2 `4ce852a`（2026-12-08）、内核 `hmi-core` `63a53a4`。**行号会漂**，以"函数名/符号名"为准；
> 改动本文引用的函数时，请顺手更新对应行号（见 §7 维护规则）。

---

## 1. 一图流

```mermaid
sequenceDiagram
  autonumber
  participant DOC as 2D 画面文档
  participant HOST as 宿主 ViewView
  participant CLS as 宿主 classifyTwin
  participant PRJ as 内核 projectTwin
  participant SCN as 内核 TwinScene
  participant BLD as 模型构造器
  participant STG as 内核 TwinStage (three.js)
  participant PTS as 点位源 (SSE)

  DOC->>HOST: GET /api/v1/screens/:id（ViewView.vue:134）
  HOST->>HOST: registerDemoTwinModels()（ViewView.vue:264 → custom-models.ts:41）
  HOST->>PRJ: twinLayout = projectTwin(doc, {classify})（ViewView.vue:260）
  PRJ->>CLS: 逐图元判定 classifyTwin(item)（classify.ts:275）
  CLS-->>PRJ: TwinSymbolRule{model, orientation, roles, extents}（classify.ts:90/125/160/196）
  PRJ->>PRJ: 像素→米 toX/toZ（project.ts:161-162）；w/h/d（217-219）；extents（222）
  PRJ->>PRJ: 模型键链 twin3d.model→rule.model→tag→generic（254）；modelSource（256）
  PRJ-->>HOST: TwinLayout{items, links, areas, notes}（157）
  HOST->>SCN: 挂载 MtTwinViewer（:doc / :classify / :points，ViewView.vue:746/749/750）
  SCN->>STG: new TwinScene(host, layout)（scene.ts:83）
  SCN->>BLD: buildModel(item)（scene.ts:205 → models.ts:302）
  BLD-->>SCN: TwinModel{group, update}（models.ts:7）
  Note over BLD: 注册表优先（model-registry.ts:37/44）→ 内置 11 键（models.ts:308）→ generic
  SCN->>STG: 加 group / 地面 / 灯光 / 环境 / 阴影（scene.ts:83 → stage.ts:63-108）
  STG->>STG: ACES + PCF 阴影 + PMREM 环境（stage.ts:68/67/97）
  PTS->>HOST: SSE 点位进 PointStore
  HOST->>SCN: points.snapshot()（viewer refresh 每 100ms）
  SCN->>SCN: deriveTwinLive / flowingTwinLinks（state.ts:67/41）
  SCN->>BLD: 每帧 model.update(dt,t,live)（scene.ts:314）
  SCN->>SCN: stage.onFrame → refresh(t×1000) + placePlates()（viewer:208-211）
  SCN->>SCN: 管线流动贴图滚动（links.ts:64-88）
  STG->>STG: renderer.render(scene, camera)（stage.ts:241）
```

若所在环境不渲染 Mermaid，等价的文本链：

```
ScreenDoc →(host) classifyTwin → projectTwin → TwinLayout
          →(viewer) TwinScene → buildModel → TwinModel(group+update)
          →(stage) renderer(ACES/PCF/PMREM) → canvas
          ↗ 每帧：points→deriveTwinLive→update；links.update；placePlates
```

---

## 2. 七个阶段（职责 / 产物 / 行号）

| # | 阶段 | 谁做 | 关键调用（行号） | 产物 |
|---|---|---|---|---|
| 1 | **取源** | 宿主 | `ViewView.vue:134` `sApi.get(slug)` | 一份 2D 画面文档（**唯一事实源**，3D 无独立数据） |
| 2 | **语义** | 宿主 | `classifyTwin`（`classify.ts:275`）→ 覆盖表 `AH_OVERRIDES:90` / `PI_META:125` / 合并 `OVERRIDES:160` / 展示件 `DISPLAY_ONLY:166` / 兜底 `FALLBACK:196` | 每个图元一条 `TwinSymbolRule`（模型键、朝向、绑定角色、阈值、占地公式）或 `skip/area/link` |
| 3 | **投影** | 内核（纯函数） | `projectTwin`（`project.ts:157`）：`toX/toZ:161-162`、`w/h/d:217-219`（inline 时 `d=w*0.5`）、`extents:222`、模型键 `254`、`modelSource:256`、`rotY:274` | `TwinLayout { items[x,z,w,d,h,hx,hz,top,rotY,model,fields], links, areas, notes }`——**到这一步仍无三角形** |
| 4 | **建形状** | 内核 + 注册表 | `scene.ts:205` → `buildModel`（`models.ts:302`）：`buildModel` 先查注册表（`model-registry.ts:44`），再走内置 `switch`（`models.ts:308`），否则 `generic` | `TwinModel { group: THREE.Group, update?(dt,t,live) }`（`models.ts:7`）；宿主注册的阀/压缩机在 `valve-models.ts:45/242`、`custom-models.ts:41` |
| 5 | **搭舞台** | 内核 | `TwinScene` 构造（`scene.ts:83`）→ `TwinStage`：`WebGLRenderer`（`stage.ts:63`）、DPR≤2（64）、PCF 阴影（65-67）、**ACES Filmic**（68）、雾（73）、半球光 0.55（77）、方向光 2.4 + 4096² 阴影（78-92）、**PMREM 摄影棚环境**（97）、地面 6× + `receiveShadow`（104-108）、OrbitControls（110-116） | 有光照、阴影、反射与纵深的三维场景 |
| 6 | **每帧驱动** | 内核 | `scene.ts:312 frame`：`model.update`（314）、`links.update`（322）；`stage.ts:235 tick` → `frames` → `renderer.render`（241）；数据侧 `deriveTwinLive`（`state.ts:67`）、`flowingTwinLinks`（`state.ts:41`）；`stage.onFrame → refresh(t×1000)`（`mt-twin-viewer.vue:208-209`）、刷新节流 100 ms（`76`）、铭牌投影（`105 placePlates`） | 开合/转动/灯色/液位/流动/铭牌位置 |
| 7 | **光栅化** | GPU | `renderer.render`（`stage.ts:241`） | 浏览器里的像素 |

---

## 3. 一条真实追踪：球阀 BV-103（`/view/valve-showcase?mode=both`）

| 步 | 值 / 调用 |
|---|---|
| 文档 | `binfo { left:570, top:336, width:96, height:84 }`，`tag: 'ah-ball-valve'` |
| 语义 | `classifyTwin` → `{ model:'valve:ball', orientation:'inline', binding:'state', roles:{run}, threshold:0.5, extents: fitting }` |
| 投影 | `toX/toZ` × `scale 0.025` → 世界中心 `(15.84, 0, 10.8)`；`w=2.4 m`、`d=1.2 m`（inline 取 `w*0.5`）、`h=2.1 m`；`hx/hz/top` 由 fitting 预设给出 |
| 建形状 | `buildModel` 查注册表命中 `valve:ball` → `buildBallValveModel`（`valve-models.ts:45`）→ **12 个网格**（球体 `SphereGeometry(r≈0.225)`、两阀座、阀杆、填料函、长扳手、灯罩） |
| 舞台 | 放进 0.025 m/px 的厂区（1280×800 → 32×20 m），4096 阴影 + PMREM 环境照亮，`PIPE_Y=0.55` 骑在管线上 |
| 每帧 | `dev_wm1.valve_status > 0.5` → `TwinLive.state='running'` → 扳手 `rotation.y` 趋向 0°、灯罩换运行绿；管线因起点/终点在运行而流动 |
| 屏 | 右侧 3D 面板里的黄色手柄球阀 |

---

## 4. 必须守住的不变量（改任何一环都别破）

| 不变量 | 值 / 规则 | 破了会怎样 |
|---|---|---|
| 像素→米 | 缺省 `scale = 0.025`（1 px = 2.5 cm） | 整场景比例失真；2D/3D 对不上 |
| inline 管件 | `s = min(w,d) × 0.85`；`pipeStub(-s/2, s/2)`；法兰 `±s×0.22`；`PIPE_Y=0.55`、`PIPE_R=0.11`（`materials.ts`） | **管线端点与阀体法兰脱开**（2026-12-07 实测踩过） |
| 尺寸来源 | 只读 `item.w/d/top`（2D 框）；模型侧不另开尺寸 | 同键模型在不同画面里大小不一致 |
| 模型分派 | 宿主 `buildModel` → 注册表 → 内置 11 键 → `generic` | 顺序变了会静默覆盖别人的形状 |
| 投影纯函数 | `projectTwin` 不 import three | 报告/清单/单测都要跑 WebGL |
| 帧内状态 | 只经 `model.update(dt,t,live)` 驱动 | 模型自己读全局会绕过点位质量/节流 |

---

## 5. 想改什么，改哪里

| 想改 | 改这里 | 备注 |
|---|---|---|
| 某类设备长什么样 | `hmi-core/src/twin/models.ts`（内置）或宿主 `src/twin/valve-models.ts` / `custom-models.ts`（注册） | 改完跑几何指纹用例（`valve-models.test.ts`）防同形 |
| 某图元用哪个模型 | 图元 `twin.model` / 宿主覆盖表 `classify.ts` | 两处必须一致（有单测锁） |
| 材质（颜色/金属度/粗糙度） | `hmi-core/src/twin/materials.ts:13` 的 `MAT` | 全局共享，改前想清楚影响面 |
| 灯光/阴影/色调映射/雾 | `hmi-core/src/twin/stage.ts:63-108` | 改完并排模式要做背景色差像素断言（阈值 ≤16） |
| 相机取景 | `hmi-core/src/twin/framing.ts`（`TWIN_FOV`、`OVERVIEW_DIR`、`fitOverview`） | 单个小设备最近 12 m，见其注释 |
| 管线外观/流动 | `hmi-core/src/twin/links.ts:56-88` | 流动判定在 `state.ts:41` |
| 部件随状态怎么动 | 构造器里返回的 `update` | 由 `TwinLive{state,running,level,value}` 驱动 |

---

## 6. 怎么验证这条链没坏

| 层级 | 手段 | 看什么 |
|---|---|---|
| 语义 | `src/twin/classify.test.ts`、`symbol-twin-map.test.ts` | 键链、tier 分布、行业包↔宿主同键 |
| 形状 | `src/twin/valve-models.test.ts`（指纹） | 不同键不同形、开合 40 帧姿态变化 |
| 投影 | `src/twin/baseline.test.ts`（28 份存量画面） | 只锁 `id/model/fields`，改形状不应动它 |
| 页面 | `e2e/sim/twin.spec.ts`、`twin-2d-fit.spec.ts`、`twin-models.spec.ts` | 运行页三模式、2D 取景、工具页抽屉 3D |
| 实机 | `/view/valve-showcase?mode=both` | 7 铭牌、5 个阀不同形、安全阀平时"停止" |

---

## 7. 维护规则

- 本文的**行号**只是导航，不是契约；改 §2 表里列到的函数时，同步更新该行行号。
- 新增阶段/通道（例如将来 B1 的 spec 编译、B2 的 GLB 加载）时，在 §1 图与 §2 表各加一行，
  并在 §3 补一条真实追踪；**不要另写一份平行说明**（单一事实源）。
- 术语一律按 [`twin-glossary.md`](twin-glossary.md)：模型键 / 模型构造器 / 模型实例 / 覆盖表 / 实例覆写。
