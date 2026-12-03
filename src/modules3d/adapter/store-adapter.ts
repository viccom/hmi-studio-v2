/**
 * rs-iot `scenes` 资源族 → 内核 `SceneStoreAdapter` 契约（里程碑 B3）。
 *
 * 文档装配（`docToUpstream`/`mergeSceneDoc`）与上游 DBManager 桥全部在内核
 * `@iotgit/hmi-core/3d`——本文件只保留宿主的 rs-iot 存储实现（此前此处有一份约 170 行的
 * `ScenesDbManager`/`ConflictError`/`upstreamToDoc` 遗留副本，审查 B 类 P1 清除）。
 *
 * 乐观锁：put/rollback 带 `if_version`；409 → 返回 `{ok:false, reason:'conflict', currentVersion}`
 * （**不写入**，契约要求）。
 */
import type {
  SceneDoc,
  SceneLoadResult,
  SceneSaveResult,
  SceneStoreAdapter,
  SceneVersionMeta,
} from '@iotgit/hmi-core/3d'
import { sceneStore } from '../store'
import { remapLegacyAssetUrls } from '../asset-urls'

export class RsIotSceneAdapter implements SceneStoreAdapter {
  constructor(private client: ReturnType<typeof sceneStore> = sceneStore()) {}

  async load(id: string): Promise<SceneLoadResult | null> {
    try {
      const r = await this.client.get(id)
      return { doc: remapLegacyAssetUrls(r.doc), version: r.version }
    } catch (e) {
      // 契约（SceneStoreAdapter.load）：不存在返回 null（404），其它错误照常抛
      if ((e as { status?: number }).status === 404) return null
      throw e
    }
  }

  async save(id: string, doc: SceneDoc, expectedVersion?: number): Promise<SceneSaveResult> {
    try {
      const r = await this.client.put(id, doc, expectedVersion)
      return { ok: true, version: r.version }
    } catch (e) {
      const status = (e as { status?: number }).status
      const cur = Number((e as { body?: { current_version?: number } }).body?.current_version ?? 0)
      if (status === 409) return { ok: false, reason: 'conflict', currentVersion: cur }
      return { ok: false, reason: 'invalid', message: (e as Error).message ?? String(e) }
    }
  }

  async list(): Promise<string[]> {
    return this.client.list()
  }

  async versions(id: string): Promise<SceneVersionMeta[]> {
    const vs = await this.client.versions(id)
    return vs.map((v) => ({
      seq: Number(v.seq),
      time: String((v as { created_at?: string }).created_at ?? ''),
      author: (v as { user_id?: string }).user_id,
    }))
  }

  async rollback(id: string, toVersion: number, expectedVersion?: number): Promise<SceneSaveResult> {
    try {
      const r = await this.client.rollback(id, toVersion, expectedVersion)
      return { ok: true, version: r.version }
    } catch (e) {
      const status = (e as { status?: number }).status
      const cur = Number((e as { body?: { current_version?: number } }).body?.current_version ?? 0)
      if (status === 409) return { ok: false, reason: 'conflict', currentVersion: cur }
      return { ok: false, reason: 'invalid', message: (e as Error).message ?? String(e) }
    }
  }

  async remove(id: string): Promise<void> {
    await this.client.del(id)
  }
}
