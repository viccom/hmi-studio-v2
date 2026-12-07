/**
 * K2 + S4 的回归锁：三个"管线"叫法各归其位（方案 §8 拍板结果第 2 条）。
 *
 * 为什么必须用用例锁：`setItemTitle` 是内核按 id 查找的软接口——内核若改系统组件 id，
 * 宿主不会编译失败，只会静默退回"自由连线/自由连线-竖线"，组态人员就又分不清哪个进 3D。
 */
import { describe, it, expect } from 'vitest'
import { leftAsideStore } from '@iotgit/hmi-core'
import { applyTwinLeftTitles } from './left-titles'
import { pipe } from '../symbols/pipe'
import { allSymbols } from '../symbols/registry'

function sysTitle(id: string): string | undefined {
  const sys = leftAsideStore.config.get('@sys')
  return sys?.find((it) => it.id === id)?.title
}

describe('左面板"管线"叫法（K2 + S4）', () => {
  it('系统组两条连线都命中并被改名（漏掉竖向那条即失败）', () => {
    expect(applyTwinLeftTitles()).toEqual([])
    expect(sysTitle('sys-line')).toBe('管线（进 3D）')
    expect(sysTitle('sys-line-vertical')).toBe('管线（竖向，进 3D）')
  })

  it('重复调用幂等（设置面板重挂载 / 热更后不会漂移）', () => {
    applyTwinLeftTitles()
    expect(applyTwinLeftTitles()).toEqual([])
    expect(sysTitle('sys-line')).toBe('管线（进 3D）')
  })

  it('ah-pipe 的注册标题是"管线（仅 2D，带流向箭头）"，且不再是"工艺管线"', () => {
    expect(pipe.title).toBe('管线（仅 2D，带流向箭头）')
    expect(pipe.title).not.toBe('工艺管线')
  })

  it('宿主自有图元里没有第二个"工艺管线"（行业包 pi-line-process 是另一回事，不在此断言）', () => {
    const named = allSymbols().filter((s) => s.title === '工艺管线' && s.id.startsWith('ah-'))
    expect(named).toEqual([])
  })
})
