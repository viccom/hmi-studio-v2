/**
 * 系统组两条连线的显示名（K2 + S4，方案 2026-12-07-twin-authoring-pipeline 阶段 1）。
 *
 * 内核左面板只渲染缩略图、标题在悬停提示里；`registerConfig` 对保留组（@sys）直接拒绝，
 * 所以宿主只能经内核 0.16 新增的 `leftAsideStore.setItemTitle(id, title)` 起名。
 * 三个"管线"的定案（方案 §8 拍板结果第 2 条）：
 *   sys-line          → 管线（进 3D）          ← 本文件
 *   sys-line-vertical → 管线（竖向，进 3D）    ← 本文件（漏了它两个入口就不一致，§8-2）
 *   ah-pipe           → 管线（仅 2D，带流向箭头）  ← src/symbols/pipe.ts 的注册标题（S4）
 * 行业包的 `pi-line-process` 维持"工艺管线"（行业包资产，不动）。
 */
import { leftAsideStore } from '@iotgit/hmi-core'

interface TitlePair {
  id: string
  title: string
}

/** 两条系统线都要起名——只改 sys-line 会留下"自由连线-竖线"，新人分不清哪个进 3D */
const LEFT_TITLES: TitlePair[] = [
  { id: 'sys-line', title: '管线（进 3D）' },
  { id: 'sys-line-vertical', title: '管线（竖向，进 3D）' },
]

/**
 * 应用系统线显示名。返回**没找到**的图元 id（空数组 = 全部命中）——
 * 供启动自检与用例断言：内核改了系统组件 id 时这里会暴露，而不是静默失效。
 */
export function applyTwinLeftTitles(): string[] {
  const missed: string[] = []
  for (const pair of LEFT_TITLES) {
    if (!leftAsideStore.setItemTitle(pair.id, pair.title)) missed.push(pair.id)
  }
  return missed
}
