# DEMO 快速运行（零后端）

> **适用场景**：在另一台电脑上第一次 `git clone`，用内置仿真后端快速查看 2D 画面的 DEMO、3D 孪生投影和因果模型。
>
> 本文不是生产部署指南。真实 rs-iot 对接、打包部署和开发门禁见 [`README.md`](../README.md) 与 [`AGENTS.md`](../AGENTS.md)。

## 1. 最快路径

前置条件：

- Git
- Node.js 22.14+ 或 24 LTS（建议使用较新的 LTS；本仓库开发机以 26.13.0 验证）
- npm（随 Node.js 安装）
- 可访问 GitHub：首次安装会下载 `@iotgit/hmi-core` 的公开 v0.19.0 tag tarball
- Chrome / Edge 等支持 WebGL 的现代浏览器

在终端执行：

```bash
git clone https://github.com/viccom/hmi-studio-v2.git
cd hmi-studio-v2
npm ci
npm run dev:sim
```

打开 <http://127.0.0.1:5274>，登录：

- 用户名：`admin`
- 密码：任意非空口令，例如 `admin`

`npm run dev:sim` 会在同一个进程里启动：

- Vite 页面：`http://127.0.0.1:5274`
- 内置仿真后端：`http://127.0.0.1:21000`

这条路径**不需要 rs-iot、不需要 Docker、不需要数据库，也不需要兄弟目录 `../hmi-core`**。`hmi-core` 的 `dist/` 随 tag tarball 提供，首次 `npm ci` 后直接可用。

> `npm run dev` 是接真实 rs-iot 的开发模式，不是演示模式。演示请使用 `npm run dev:sim`。

## 2. 五分钟演示路线

登录后从画面卡片进入，或直接打开下面的 URL。所有运行页默认进入 **2D**，顶部可切换 `并排 / 2D / 3D`。

| 顺序 | 画面 | URL | 看什么 |
|---|---|---|---|
| 1 | 净水工艺（因果模型） | `http://127.0.0.1:5274/view/plant-demo` | 6 个设备图元、5 条工艺管线（读写统一落 `plant_demo.*`）；启泵、反洗、加药、压力设定分别驱动泵/原水池、滤池、余氯和供水读数 |
| 2 | 光伏电站（因果模型） | `http://127.0.0.1:5274/view/solar-pv?mode=both` | 8 台逆变器、61 kWh 储能、并网链；同一份 2D 文档自动投影成 24 台设备 / 11 条电力线 |
| 3 | 取水泵房孪生 | `http://127.0.0.1:5274/view/twin-demo-pump?mode=both` | 2D / 并排 / 3D；泵、阀、流量计与管线一一对应，点图元或 3D 铭牌打开操作面板 |
| 4 | 五类阀门对照 | `http://127.0.0.1:5274/view/valve-showcase?mode=both` | 闸阀、蝶阀、球阀、安全阀、电磁阀在同一管线上的 2D 与 3D 形状差异 |
| 5 | 取水泵房（M3） | `http://127.0.0.1:5274/view/water-demo-m3?mode=3d` | 切到 3D 后点击电气柜：柜门是 Sculta 产的铰链件，会绕柜体左侧铰链摆开 |
| 6 | 工业历史分析大屏 | `http://127.0.0.1:5274/view/iot-bi-station` | 历史曲线、批次与 BI 分区；该画面刻意保留深色底 |

如果只想看 3D：

```text
http://127.0.0.1:5274/view/plant-demo?mode=3d
http://127.0.0.1:5274/view/solar-pv?mode=3d
http://127.0.0.1:5274/view/twin-demo-pump?mode=3d
```

如果只想看 2D，使用默认 URL 或显式加 `?mode=2d`。

## 3. 两个因果模型 DEMO 怎么理解

这里的“因果模型”不是 AI 推理，也不是提前录好的动画。它是 `src/mock-backend/physics.ts` 里的**有状态物理仿真**：命令先改变设备状态，状态再按物理关系积分，最后才成为画面上的点位值。

### 3.1 净水工艺 `plant-demo`

工艺链：

```text
TK-101 原水池 → P-101 进水泵 → FIL-101 滤池 → TK-102 清水池 → P-102 供水泵
                                      ↑
                              DOS-101 计量泵
```

可以按顺序试：

1. 点 `启泵`：P-101 流量先爬坡，原水池液位和泵能耗随进出水关系变化。滤池压差由堵塞/反洗控制，清水池由滤池出水与 P-102 供水共同积分——它们是并存的独立支路，不是“启泵直接推动滤池/清水池”。
2. 点 `加药 70%`：加药量进入清水池的 CSTR/停留时间模型，余氯读数逐步变化。
3. 点 `反洗`：滤池进入反洗，过滤支路断流，压差回落；点 `停止反洗` 恢复。
4. 点 `压力 3.5`：供水设定值回到自动控制，P-102 的速度和压力随之调整。
5. 右上读数区的“过滤压差”超过阈值时，画面会出现“过滤压差高，请反洗”的告警提示。

对应源码：

- 画面：`src/screen-assets/plant-demo.ts`
- 物理模型：`src/mock-backend/physics.ts`
- 接点与仿真设备：`src/mock-backend/realtime.ts`、`src/screen-assets/iot-catalog.ts`
- 单设备因果投影：六个位号保留作图元 / 3D 投影 id，读值与命令统一映射到 `plant_demo.*`；simulator-v2 演示包用 `examples/scripts/plant_demo.lua` 实现同一因果链。

### 3.2 光伏电站 `solar-pv`

模型链路：

```text
本地当日时刻 → 辐照度 / 环境温度 → 组件温度修正
             → 8 台组串逆变器 DC → AC（115 kW 削顶）
             → 交流母线 / 开关柜 / 电网表 / 变压器
             → 储能充电或放电 → 并网交换
```

画面上的所有值都来自 `pv_model.*`，不是逐台手写曲线。切换 3D 后可以直接看到：

- 8 组“光伏阵列 → 逆变器”设备与电力线
- 母线、开关柜、电网表、变压器组成的并网链
- 储能 SOC、电池状态和三相输出
- 逆变器运行位与 3D 设备灯状态联动

当前模型使用**运行电脑的本地墙钟**：

- 日照窗口固定为 `06:00–18:00`，正午约 1000 W/m²
- 辐照低于 50 W/m² 时逆变器不出力，显示 0 kW 属于正常停机
- 夜间 8 台逆变器停止，储能以约 4 kW 放电顶厂用电；SOC 到下限后才从电网购电
- 模型没有 12 月季节性修正；夜间停止不是安装错误

因此白天运行会看到发电，晚上运行会看到逆变器停机和电池放电。此行为由 `physics.ts` 的昼夜钟形曲线决定。

## 4. 全部 seed 画面

仿真启动时会从 `src/mock-backend/seed.ts` 重建 **27 张画面 + 1 个手工 3D 场景**。所有 2D 画面都走：

```text
http://127.0.0.1:5274/view/<slug>
```

| 分组 | 画面 slug |
|---|---|
| 因果模型 / 孪生重点 | `plant-demo`、`solar-pv`、`twin-demo-pump`、`twin-template`、`valve-showcase` |
| 水处理传统演示 | `water-demo-m3`、`water-demo-m3-b`、`catalog-demo` |
| 工业 SCADA L1/L2 | `iot-plant-overview`、`iot-unit-water`、`iot-unit-power`、`iot-unit-gas`、`iot-unit-env` |
| 工业 SCADA L3 面板 | `iot-faceplate-wm1`、`iot-faceplate-wm2`、`iot-faceplate-wm3`、`iot-faceplate-em1`、`iot-faceplate-em2`、`iot-faceplate-em3`、`iot-faceplate-gm1`、`iot-faceplate-gm2`、`iot-faceplate-pt1`、`iot-faceplate-env1` |
| 历史分析 | `iot-bi-station` |
| 家庭三表 | `home-meter-power`、`home-meter-water`、`home-meter-gas` |

手工 3D 场景是另一条线，不与 2D 孪生投影混用：

- 场景列表：`http://127.0.0.1:5274/screens3d`
- seed 场景：`sim-scene-plant`
- 直接查看：`http://127.0.0.1:5274/view3d/sim-scene-plant`

## 5. 运行页操作

- 顶部 `并排 / 2D / 3D`：切换运行视图。
- URL 深链：`?mode=2d`、`?mode=3d`、`?mode=both`。
- 2D 缩放：`适应 / 100% / 125% / 150%`。放大后视口可滚动，切回“适应”会复位并居中。
- 1080P 显示器：建议 2D 模式先选 `125%`；并排模式半宽时可先选 `100%` 或 `125%` 后滚动查看。
- 点 2D 图元或 3D 铭牌：弹出同一套设备面板，显示角色点位和实时值；有可写位的设备会出现“开 / 关”等命令。
- 3D 选中带铰链柜门的电气柜：柜门会自动摆开；取消选中后收回。当前柜门样例在 `water-demo-m3`。

视觉约定：

- 2D 画布是浅色底 `#F0F0F0`，黑色描边图元在浅底上可见。
- 3D 舞台是深色底 `#10151b`。
- `iot-bi-station` 是刻意保留的深色 BI 分析大屏，不属于 2D 组态浅底迁移范围。

## 6. 数据是内存态：重启即回 seed

仿真后端的数据全部在内存里：

- 启动时 seed 27 张画面 + 1 个 3D 场景
- 编辑画面、拖图元、改绑定后，进程重启会回到 seed
- 演示时修改内置画面不会写回真实 rs-iot
- 想验证“编辑后再运行”，请在当前进程内完成；不要期待重启后保留

需要持久化数据或接真实点位时，改用真实 rs-iot 路径：

```bash
npm ci
npm run dev
```

该路径要求 rs-iot 在 `127.0.0.1:20000`，gateway/AI 相关服务在 `127.0.0.1:18080`。它不属于零后端 DEMO 路径。

## 7. 常见问题

### 端口 5274 或 21000 被占用

`npm run dev:sim` 当前固定使用页面端口 5274、仿真后端端口 21000。先确认并停止旧的演示进程，再重新启动：

```powershell
Get-NetTCPConnection -LocalPort 5274,21000 -State Listen |
  Select-Object LocalAddress,LocalPort,OwningProcess
```

Linux/macOS 可用：

```bash
lsof -i :5274
lsof -i :21000
```

只停止自己启动的旧进程，不要关闭不认识的系统服务。

### `npm ci` 下载失败

首次安装需要访问：

```text
https://github.com/viccom/hmi-core/archive/refs/tags/v0.19.0.tar.gz
```

这是公开 tarball，不需要 GitHub SSH key 或登录凭据。若公司网络拦截 GitHub，请先配置 npm/系统代理，再重试 `npm ci`。

不要用 `npm install` 代替 `npm ci`：`npm ci` 按 `package-lock.json` 精确安装，能避免 lock 被改写或装到旧缓存。`npm ci` 失败时先把完整错误贴出来，不要直接反复 `npm install`。

### 登录失败

仿真后端只要求用户名和密码都非空，不校验固定密码。先填 `admin`，密码填 `admin` 或其他非空字符串。

### 3D 区域黑屏或没有模型

- 确认使用 Chrome / Edge，并开启浏览器硬件加速和 WebGL。
- 先切到 `2D` 确认画面本身有数据，再切 `3D`。
- 打开开发者工具的 Console，检查是否有 `WebGL` 或 GLB 加载错误。

### 控制台出现 `/api/agent/status` 失败

零后端仿真不模拟 AI 网关（`:18080`）。运行页和 AI 面板会降级，这类错误不影响 2D、3D 和因果模型演示。

### 夜间光伏画面全是 0

这是模型的正常夜间行为。日照窗口是本地时间 `06:00–18:00`，低于 50 W/m² 时逆变器停机；不是 12 月季节或安装问题。若当前是晚上，先看储能放电和并网读数，白天再看发电。

## 8. 可选：开发质量门禁

只看 DEMO 不需要执行以下命令。修改代码后可运行：

```bash
npm run typecheck
npm test
npx playwright test --config=playwright.sim.config.ts e2e/sim/plant-demo.spec.ts
```

Playwright 仿真配置会使用独立的 e2e 端口，不会占用 5274 的日常 dev:sim。首次运行如果找不到 Chrome/Chromium，按 Playwright 报错提示安装浏览器。

## 9. 继续阅读

- [`README.md`](../README.md)：项目能力与真实后端开发运行
- [`AGENTS.md`](../AGENTS.md)：仓库门禁、数据隔离和架构边界
- [`docs/twin-authoring-guide.md`](twin-authoring-guide.md)：自己制作 2D → 3D 孪生画面
- [`docs/twin-render-pipeline.md`](twin-render-pipeline.md)：2D 文档到 3D 视图的渲染链路
- [`docs/twin-glossary.md`](twin-glossary.md)：图元、模型键、灰盒等术语
- [`docs/plans/2026-12-07-sim-backend.md`](plans/2026-12-07-sim-backend.md)：仿真后端设计
