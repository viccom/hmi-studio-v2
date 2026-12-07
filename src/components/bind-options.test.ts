/**
 * E1 的纯逻辑层（`src/components/bind-options.ts`）：属性下拉 = 图元已有属性 ∪ 孪生语义里的角色路径。
 *
 * 为什么单独成模块：面板里最深的一处坑是"运行位载体 `props.animation.val` 对 7 个设备图元
 * 不是它们的属性，面板只列已有属性 → 选不到"，这不只是 UI 问题，判定规则要能单测。
 * 方案 §3.3 E1：① 角色路径即使图元没有该属性也要列出（标"仅 3D"）；② 默认选中改为运行位载体；
 * ③ 选了颜色属性要能识别（提醒它会直写原值）。
 */
import { describe, it, expect } from 'vitest'
import type { IDoneJson } from '@iotgit/hmi-core'
import { bindOptionsFor, guessBindPath, isColorWrite } from './bind-options'

/** 最小图元：props 是保存态的 {title,type,val} 描述符表（编辑器的运行时形状） */
function item(tag: string, props: Record<string, { title: string; type: string; val: unknown }>): IDoneJson {
  return { id: 'x1', type: 'svg', tag, props } as unknown as IDoneJson
}

const pump = item('ah-pump', {
  fill: { title: '主体色', type: 'color', val: '#8c8c8c' },
  animation: { title: '旋转动画', type: 'switch', val: false },
})
const gateValve = item('ah-gate-valve', {
  fill: { title: '阀体色', type: 'color', val: '#8c8c8c' },
})
const tank = item('ah-tank', {
  h: { title: '液位', type: 'number', val: 0 },
  text: { title: '位号', type: 'input', val: '' },
})
const gauge = item('ah-gauge-pressure', {
  value: { title: '读数', type: 'number', val: 0 },
})
const textVue = item('text-vue', {
  text: { title: '文字', type: 'textArea', val: '--' },
  fill: { title: '文字颜色', type: 'color', val: '#ffffff' },
})

describe('bindOptionsFor（E1 角色项）', () => {
  it('泵：已有属性（fill/animation）原样保留，且不重复出现运行位路径', () => {
    const opts = bindOptionsFor(pump)
    const paths = opts.map((o) => o.path)
    expect(paths).toContain('props.fill.val')
    expect(paths).toContain('props.animation.val')
    // animation 既是已有属性又是运行位载体 → 合并成一条（标角色，不重复列）
    expect(paths.filter((p) => p === 'props.animation.val')).toHaveLength(1)
    const anim = opts.find((o) => o.path === 'props.animation.val')!
    expect(anim.role).toBe('run')
    expect(anim.roleTitle).toBe('3D 运行位')
    expect(anim.only3d).toBe(false)
  })

  it('阀：图元没有 animation 属性，运行位路径仍然列出并标「仅 3D」', () => {
    const opts = bindOptionsFor(gateValve)
    const run = opts.find((o) => o.role === 'run')
    expect(run, '缺角色项 = 组态人员选不到运行位').toBeTruthy()
    expect(run!.path).toBe('props.animation.val')
    expect(run!.only3d).toBe(true)
    expect(opts.map((o) => o.path)).toEqual(['props.fill.val', 'props.animation.val'])
  })

  it('罐：液位角色与已有 h 属性合并（不重复）', () => {
    const opts = bindOptionsFor(tank)
    const level = opts.filter((o) => o.role === 'level')
    expect(level).toHaveLength(1)
    expect(level[0].path).toBe('props.h.val')
    expect(level[0].only3d).toBe(false)
  })

  it('仪表：读数是 text 载体且图元没有 text 属性 → 仅 3D 的读数项', () => {
    const opts = bindOptionsFor(gauge)
    const value = opts.find((o) => o.role === 'value')!
    expect(value.path).toBe('props.text.val')
    expect(value.only3d).toBe(true)
    expect(value.roleTitle).toBe('3D 读数')
  })

  it('非设备图元（text-vue）：没有角色项，选项就是已有属性', () => {
    const opts = bindOptionsFor(textVue)
    expect(opts.some((o) => o.role)).toBe(false)
    expect(opts.map((o) => o.path)).toEqual(['props.text.val', 'props.fill.val'])
  })

  it('未知 tag：不抛错、无角色项（S5 兜底前也不影响面板）', () => {
    expect(bindOptionsFor(item('ah-no-such', { fill: { title: 'c', type: 'color', val: '#000' } })).some((o) => o.role)).toBe(false)
  })
})

describe('guessBindPath（E1 默认选中）', () => {
  it('设备图元默认选运行位载体，而不是 fill（避免一点"添加绑定"就把主体写成 true/变黑）', () => {
    expect(guessBindPath(pump)).toBe('props.animation.val')
    expect(guessBindPath(gateValve)).toBe('props.animation.val')
  })

  it('罐默认选液位、仪表默认选读数', () => {
    expect(guessBindPath(tank)).toBe('props.h.val')
    expect(guessBindPath(gauge)).toBe('props.text.val')
  })

  it('非设备图元保持旧行为：先 fill 再 text 再首个', () => {
    expect(guessBindPath(textVue)).toBe('props.fill.val')
  })
})

describe('isColorWrite（E1 颜色警告）', () => {
  it('颜色属性 = true；数值/开关 = false', () => {
    expect(isColorWrite(pump, 'props.fill.val')).toBe(true)
    expect(isColorWrite(pump, 'props.animation.val')).toBe(false)
    expect(isColorWrite(tank, 'props.h.val')).toBe(false)
  })

  it('图元没有该属性（角色路径）→ false', () => {
    expect(isColorWrite(gateValve, 'props.animation.val')).toBe(false)
  })
})
