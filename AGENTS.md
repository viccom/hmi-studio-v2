# AGENTS.md —— hmi-studio-v2 工作区约定

用自研 [`@iotgit/hmi-core`](../hmi-core) 复刻 hmi-studio 的 **2D** 组态编辑/浏览。
代码主体复制自 hmi-studio（MIT），唯一改写是组态内核 import 源。

---

## 1. 不可协商的底线

1. **不改 hmi-studio**：它是只读参考源；任何改进都落在本仓或 hmi-core。
2. **不碰长期资产**：rs-iot 上的 27 个 protected 画面（`water-demo-m3` / `iot-*` / `bi-station` 等）
   只读不写；e2e 只用 `e2e-v2-*` 命名空间并自行清理。
3. **后端地址**：rs-iot = `127.0.0.1:20000`（**不是 8790**，那是 safebot-agentd）。
4. **不谎报**：门禁没跑不说通过；跳过/失败/不可达要说明。

---

## 2. 唯一改写面

源码与 hmi-studio 的差异只允许出现在：

| 位置 | 改动 |
|---|---|
| `package.json` | 依赖 `maotu@0.6.5` → `@iotgit/hmi-core`（`github:viccom/hmi-core#v0.9.3`） |
| `.npmrc` | `allow-git=root`（npm 12 默认 `none`，本仓唯一 git 依赖是私有 hmi-core）。**升级 tag 的坑**：`package-lock.json` 里旧 tag 解析成 `git+ssh://…#<commit>`，直接改 `package.json` 再 `npm install` 会报 `EALLOWGIT: non-root packages`——需一次性 `npm_config_allow_git=all npm install` 刷新 lock（仅本次、不改全局），之后 `allow-git=root` 恢复可用（2026-12-02 升 v0.8.3 实测） |
| 全仓 import | `from 'maotu'` → `from '@iotgit/hmi-core'`；`import('maotu')` 同理 |
| `src/main.ts` | `maotu/dist/style.css` → `@iotgit/hmi-core/dist/style.css`；删 pinia |
| `src/App.vue` | 删 `AiDrawerHost` |
| `src/router.ts` | 删 `optionalRoutes` 与 `/dev/*` |
| `src/views/ScreenListView.vue` | 删 `optionalNav` |
| `vite.config.ts` | 端口 5274；proxy → 20000；`optimizeDeps.exclude: ['@iotgit/hmi-core']` |

**`optimizeDeps.exclude` 不可删**：否则 vite 预打包副本与 dist 原件形成双 leftAsideStore
（注册表不共享 → 左面板只剩内置图元）。

---

## 3. 门禁

```bash
cd ../hmi-studio-v2
npm install                         # 自动拉 github:viccom/hmi-core#v0.9.3（dist 随仓入库，无需先构建）
npm run typecheck                   # 0 错误
npm test                            # 823（49 文件，含 6 个生成器快照）
npm run build
npm run e2e                         # 34 项（需 rs-iot 存活）
git -C ../hmi-studio status --porcelain   # 必须为空
```

---

## 4. 与 hmi-studio 的能力差异（已知边界）

不支持：事件流执行器（`eventFlow`）、页级 `eventList`、group 子图元事件、`bind_mapping` 值映射、`model` 图元。
理由：hmi-studio 现有 16 张工业画面 + 7 生成器均不消费这些能力；hmi-core 的 P1 待补。

---

## 5. 复制自 hmi-studio 的部分

`src/lib` / `src/symbols` / `src/screen-assets` / 4 个 views / 6 个 components / 2 个 CSS
—— 全部原样复制（改 import 除外）。hmi-studio 自有代码为 MIT，本仓沿用；
`screen-assets/protected.ts` 的 slug 清单是长期资产保护表，不得删减。
