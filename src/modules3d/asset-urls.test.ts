import { describe, expect, it } from 'vitest'
import { remappedModelUrl, remapLegacyAssetUrls } from './asset-urls'

/**
 * 3D 模型资产 URL 重映射（2026-12-03）：v1 制作期把 GLTF 写成 3002 资产服务器的
 * 绝对 URL（该服务器已不在线，机器人恢复失败）；文件入库 public/models/ 后，
 * 数据入口统一重写到同源 BASE_URL。白名单 origin 之外的 URL 一律不动。
 */
describe('remappedModelUrl', () => {
  it('遗留 origin 的 /uploads/models/** → BASE_URL/models/<文件名>', () => {
    expect(remappedModelUrl('http://10.83.40.196:3002/uploads/models/1795687691431-814757986.glb', '/'))
      .toBe('/models/1795687691431-814757986.glb')
    expect(remappedModelUrl('http://localhost:3002/uploads/models/a.glb', '/hmi/'))
      .toBe('/hmi/models/a.glb')
    expect(remappedModelUrl('https://10.83.40.196:3002/uploads/models/a.glb', '/hmi'))
      .toBe('/hmi/models/a.glb') // baseUrl 不带尾斜杠也要拼对
  })

  it('非遗留 origin / 非 models 路径 / 坏字符串 → 原样返回', () => {
    expect(remappedModelUrl('https://cdn.example.com/robot.glb', '/')).toBe('https://cdn.example.com/robot.glb')
    expect(remappedModelUrl('http://10.83.40.196:3002/uploads/other/a.glb', '/')).toBe('http://10.83.40.196:3002/uploads/other/a.glb')
    expect(remappedModelUrl('不是URL', '/')).toBe('不是URL')
  })
})

describe('remapLegacyAssetUrls（场景文档入口）', () => {
  it('只改 objects[].url，其余字段原样保留', () => {
    const doc = {
      $schema: 'agent-hmi.scene3d/1',
      objects: [
        { bid: 'a', type: 'GLTFModel', url: 'http://10.83.40.196:3002/uploads/models/1795687691431-814757986.glb' },
        { bid: 'b', type: 'BoxGeometry' },
        { bid: 'c', type: 'GLTFModel', url: 'https://cdn.example.com/keep.glb' },
      ],
    }
    const out = remapLegacyAssetUrls(doc)
    expect(out.objects[0]).toMatchObject({ bid: 'a', url: '/models/1795687691431-814757986.glb' })
    expect(out.objects[1]).toEqual({ bid: 'b', type: 'BoxGeometry' }) // 无 url 不动
    expect(out.objects[2].url).toBe('https://cdn.example.com/keep.glb') // 非遗留 origin 不动
    expect(out.$schema).toBe('agent-hmi.scene3d/1')
  })

  it('无 objects 的文档原样返回', () => {
    expect(remapLegacyAssetUrls({})).toEqual({})
  })
})
