import { describe, expect, it } from 'vitest'
import { applyTransformDelta, buildOverride, draftOf, mergeTwinOverride, OFFSET_LIMIT_M, YAW_LIMIT_DEG } from './twin-props'

/**
 * R57：3D 拖拽写回的纯逻辑（`twin-props.ts` 此前只有 e2e 覆盖，本文件从拖拽这条链开始补）。
 *
 * 关键行为：**加**到当前覆写上（不是赋值）——设备绝对位置 = 2D 盒子投影 + 覆写，
 * 内核只给增量，连续两次拖拽必须能累加；其次是量程限幅、归零删键、非位姿键原样保留。
 */
describe('applyTransformDelta（3D 拖拽写回）', () => {
  it('从空覆写开始：增量直接成为 offset', () => {
    expect(applyTransformDelta(undefined, { offsetX: 0.5, offsetZ: -0.25, yawDeg: 0 })).toEqual({
      offset: { x: 0.5, z: -0.25 },
    })
  })

  it('连续两次拖拽累加（第二次不能抹掉第一次）', () => {
    const once = applyTransformDelta(undefined, { offsetX: 0.3, offsetZ: 0, yawDeg: 15 })
    const twice = applyTransformDelta(once, { offsetX: 0.2, offsetZ: 0.1, yawDeg: 15 })
    expect(twice).toEqual({ offset: { x: 0.5, z: 0.1 }, yawDeg: 30 })
  })

  it('拖回原位：分量归零即删键，全部抵消返回 undefined（不留空覆写）', () => {
    const once = applyTransformDelta(undefined, { offsetX: 0.4, offsetZ: 0, yawDeg: 15 })
    const back = applyTransformDelta(once, { offsetX: -0.4, offsetZ: 0, yawDeg: -15 })
    expect(back).toBeUndefined()
  })

  it('单分量归零只删那个分量（另一个仍是要保留的覆写）', () => {
    const once = applyTransformDelta(undefined, { offsetX: 0.4, offsetZ: 0.2, yawDeg: 0 })
    const half = applyTransformDelta(once, { offsetX: -0.4, offsetZ: 0, yawDeg: 0 })
    expect(half).toEqual({ offset: { z: 0.2 } })
  })

  it('超出量程按边界截断（±1 m / ±180°），文档回推后设备停在边界上', () => {
    expect(applyTransformDelta(undefined, { offsetX: 9, offsetZ: -9, yawDeg: 0 })!.offset)
      .toEqual({ x: OFFSET_LIMIT_M, z: -OFFSET_LIMIT_M })
    const near = applyTransformDelta(undefined, { offsetX: 0, offsetZ: 0, yawDeg: 170 })
    expect(applyTransformDelta(near, { offsetX: 0, offsetZ: 0, yawDeg: 40 })!.yawDeg).toBe(YAW_LIMIT_DEG)
  })

  it('浮点噪音按毫米取整（0.1 + 0.2 不写成 0.30000000000000004）', () => {
    const once = applyTransformDelta(undefined, { offsetX: 0.1, offsetZ: 0, yawDeg: 0 })
    const twice = applyTransformDelta(once, { offsetX: 0.2, offsetZ: 0, yawDeg: 0 })
    expect(twice!.offset).toEqual({ x: 0.3 })
  })

  it('非位姿键原样保留：拖拽只改位姿，不动 model / extents / label / hidden', () => {
    const prev = { model: 'valve:ball', extents: { hx: 1, hz: 0.5, top: 2 }, label: 'P-101', hidden: true, orientation: 'inline' as const }
    const next = applyTransformDelta(prev, { offsetX: 0.5, offsetZ: 0, yawDeg: 15 })
    expect(next).toEqual({ ...prev, offset: { x: 0.5 }, yawDeg: 15 })
  })

  it('坏数据入参不炸：非对象 prev、非有限数增量一律当 0', () => {
    expect(applyTransformDelta('nope', { offsetX: 0, offsetZ: 0, yawDeg: 0 })).toBeUndefined()
    expect(applyTransformDelta([], { offsetX: 0, offsetZ: 0, yawDeg: 0 })).toBeUndefined()
    expect(applyTransformDelta(undefined, { offsetX: NaN, offsetZ: Infinity, yawDeg: NaN })).toBeUndefined()
    // prev 上的脏值（手改文档）不会污染结果
    expect(applyTransformDelta({ offset: { x: '3' as unknown as number } }, { offsetX: 0.1, offsetZ: 0, yawDeg: 0 }))
      .toEqual({ offset: { x: 0.1 } })
  })

  it('与表单写回共存：3D 属性页保存不会吃掉拖拽产生的 offset（mergeTwinOverride 保留非 UI 键…）', () => {
    const dragged = applyTransformDelta(undefined, { offsetX: 0.5, offsetZ: 0, yawDeg: 15 })!
    // 用户在 3D 属性页只改铭牌：offset / yawDeg 属于 UI 拥有的键，草稿初值必须从文档读回来
    const draft = draftOf(dragged)
    expect(draft.offsetX).toBe(0.5)
    expect(draft.yawDeg).toBe(15)
    draft.label = 'TK-101'
    const saved = mergeTwinOverride(dragged, draft)
    expect(saved).toEqual({ offset: { x: 0.5 }, yawDeg: 15, label: 'TK-101' })
  })

  it('buildOverride 的零值省略口径与拖拽一致（0 不写键）', () => {
    expect(buildOverride({ ...draftOf(undefined), offsetX: 0, yawDeg: 0 })).toBeUndefined()
  })
})
