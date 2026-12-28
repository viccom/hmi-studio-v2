/**
 * 画面分组常量（2026-12-28）。
 *
 * `doc.group` 是画面列表分组的唯一事实源（`lib/screen-list.ts` 的 `groupSections` 按它分块）。
 * 这里集中放"演示画面"用的分组名，避免各生成器各写一份字面量而漂移。
 *
 * - `DEMO_GROUP`「行业场景演示」= 移植/自研的**行业工艺场景演示**（voltrus 对标移植的 8 张：
 *   solar-pv / genset / energy-meters / pump-vsd / packaging-line / wtp-overview /
 *   wtp-filtration / wtp-highlift，加自研的 plant-demo）。这批屏的共同特征：各有因果模型、
 *   纯 2D 组态自动投影 3D、多数带操作按钮——与 `iot-*`（通用工位采集演示）分开成组。
 */
export const DEMO_GROUP = '行业场景演示'
