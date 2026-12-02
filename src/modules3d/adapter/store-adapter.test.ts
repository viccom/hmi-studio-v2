import { describe, it, expect, vi } from 'vitest'
import { RsIotSceneAdapter } from './store-adapter'

/** 审查 A9（2026-12-02）：rollback 撞 409 时必须解析 body.current_version，不写死 0 */
describe('RsIotSceneAdapter.rollback（审查 A9）', () => {
  it('409 冲突时返回服务端 current_version', async () => {
    const err = Object.assign(new Error('conflict'), { status: 409, body: { current_version: 7 } })
    const client = {
      get: vi.fn(),
      put: vi.fn(),
      list: vi.fn(),
      versions: vi.fn(),
      rollback: vi.fn().mockRejectedValue(err),
      del: vi.fn(),
    } as unknown as ConstructorParameters<typeof RsIotSceneAdapter>[0]

    const adapter = new RsIotSceneAdapter(client)
    const r = await adapter.rollback('s1', 3, 5)
    expect(r).toEqual({ ok: false, reason: 'conflict', currentVersion: 7 })
  })
})
