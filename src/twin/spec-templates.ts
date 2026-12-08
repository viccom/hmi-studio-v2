/**
 * 三个起步模板（2026-12-08 方案 §4.2 / P4）：用 spec 手写，让用户"改一个开始"。
 *
 * 每个模板都是一个**合法 spec**（单测跑 validateSpec + 指纹唯一），
 * `orientation` 覆盖三种：elevation（支架）/ inline（闸阀）/ elevation（立式罐）。
 * 模板本身不落库：用户点「新建 ▾ 模板」时生成新 id 再保存。
 */
import type { TwinModelSpec } from './spec-types'

export interface SpecTemplate {
  key: string
  name: string
  hint: string
  make: () => TwinModelSpec
}

export const SPEC_TEMPLATES: SpecTemplate[] = [
  {
    key: 'bracket',
    name: '安装支架',
    hint: '底板 + 两立柱 + 顶板（立视）',
    make: () => ({
      version: 1,
      id: 'template-bracket',
      name: '安装支架',
      orientation: 'elevation',
      ref: { w: 0.8, h: 0.4, d: 0.4 },
      parts: [
        { id: 'base', shape: 'box', size: [0.8, 0.06, 0.4], pos: [0, 0.03, 0], mat: 'steel' },
        { id: 'post-l', shape: 'box', size: [0.06, 0.3, 0.06], pos: [-0.32, 0.21, 0], mat: 'steelDark' },
        { id: 'post-r', shape: 'box', size: [0.06, 0.3, 0.06], pos: [0.32, 0.21, 0], mat: 'steelDark' },
        { id: 'plate', shape: 'box', size: [0.5, 0.05, 0.3], pos: [0, 0.365, 0], mat: 'paint' },
        { id: 'boss', shape: 'cylinder', size: { r: 0.09, h: 0.04 }, pos: [0, 0.4, 0], mat: 'copper' },
      ],
    }),
  },
  {
    key: 'gate-valve',
    name: '闸阀',
    hint: '阀体 + 阀盖 + 阀杆 + 手轮，闸板随运行升起（inline）',
    make: () => ({
      version: 1,
      id: 'template-gate-valve',
      name: '闸阀',
      orientation: 'inline',
      ref: { w: 0.5, h: 0.5, d: 0.5 },
      anchor: { inline: { lengthFactor: 0.85, flangeAt: 0.22 } },
      parts: [
        { id: 'body', shape: 'box', size: [0.34, 0.2, 0.24], pos: [0, 0, 0], mat: 'paint' },
        { id: 'bonnet', shape: 'cylinder', size: { r: 0.1, h: 0.1 }, pos: [0, 0.14, 0], mat: 'paintDark' },
        { id: 'stem', shape: 'cylinder', size: { r: 0.02, h: 0.2 }, pos: [0, 0.29, 0], mat: 'steel' },
        { id: 'wheel', shape: 'torus', size: { R: 0.11, r: 0.015 }, pos: [0, 0.4, 0], rot: [Math.PI / 2, 0, 0], mat: 'yellow' },
        { id: 'gate', shape: 'box', size: [0.02, 0.14, 0.18], pos: [0, 0, 0], mat: 'steelDark' },
        { id: 'lamp', shape: 'sphere', size: { r: 0.025 }, pos: [0.14, 0.12, 0], mat: 'steel' },
      ],
      behaviors: [
        { part: 'gate', type: 'state-slide', axis: 'y', closed: -0.01, open: 0.07, ease: 0.15 },
        { part: 'lamp', type: 'lamp', colorOn: '#34c47a', colorOff: '#9aa3ad' },
      ],
    }),
  },
  {
    key: 'vessel',
    name: '立式罐',
    hint: '筒体 + 锥顶 + 液位（立视）',
    make: () => ({
      version: 1,
      id: 'template-vessel',
      name: '立式罐',
      orientation: 'elevation',
      ref: { w: 0.55, h: 1.02, d: 0.55 },
      parts: [
        { id: 'shell', shape: 'cylinder', size: { r: 0.26, h: 0.84 }, pos: [0, 0.47, 0], mat: 'paint' },
        { id: 'roof', shape: 'cone', size: { r0: 0.26, r1: 0.04, h: 0.12 }, pos: [0, 0.95, 0], mat: 'paintDark' },
        { id: 'liquid', shape: 'cylinder', size: { r: 0.22, h: 0.78 }, pos: [0, 0.44, 0], mat: 'shell' },
      ],
      behaviors: [
        { part: 'liquid', type: 'level-fill', range: [0, 100] },
      ],
    }),
  },
]

/** 由模板生成一份新 spec（id 由调用方给） */
export function specFromTemplate(template: SpecTemplate, id: string, name = template.name): TwinModelSpec {
  const spec = JSON.parse(JSON.stringify(template.make())) as TwinModelSpec
  spec.id = id
  spec.name = name
  return spec
}
