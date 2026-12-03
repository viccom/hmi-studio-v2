<script setup lang="ts">
/**
 * `/edit3d/:id` 页面壳（里程碑 B3）：挂内核 `MtSceneEditor`。
 *
 * 宿主职责（本文件）：rs-iot 存储适配器、行业资产库、设备树提供者；
 * 编辑器本体（视口/树/面板/保存流）全部来自 `@iotgit/hmi-core/3d`。
 * vendor 唯一副本在内核——本仓不再复制 vendor（两份漂移防线）。
 */
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { MtSceneEditor } from '@iotgit/hmi-core/3d'
import type { SceneStoreAdapter, SceneAssetLibrary } from '@iotgit/hmi-core/3d'
import { RsIotSceneAdapter } from '../modules3d/adapter/store-adapter'
import { INDUSTRIAL_PARTS, type IndustrialPart } from '../modules3d/adapter/industrial-parts'
import { fetchDeviceTreeRich } from '../lib/device-tree'
import type { RichDeviceNode } from '@iotgit/hmi-core/3d'
import { onBeforeUnmount, onMounted } from 'vue'
import { setAgentPageScreenInfo, setAgentPageSelection } from '../lib/agent-context'

const route = useRoute()
const router = useRouter()
const sceneId = computed(() => String(route.params.id ?? ''))

const storeAdapter = new RsIotSceneAdapter() as SceneStoreAdapter

/** 行业资产 → 内核 AssetLibrary 契约（category 直接用可读文案） */
const assetLibrary: SceneAssetLibrary = {
  list(): SceneAssetLibrary['list'] extends () => infer R ? R : never[] {
    return (INDUSTRIAL_PARTS as IndustrialPart[]).map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      specs: p.specs,
    }))
  },
  byId(id: string) {
    const p = (INDUSTRIAL_PARTS as IndustrialPart[]).find((x) => x.id === id)
    return p ? { id: p.id, name: p.name, category: p.category, specs: p.specs } : undefined
  },
}

const deviceTree = async (): Promise<RichDeviceNode[]> => {
  // v2 lib 的形状（无索引签名）与内核契约结构兼容——按结构收窄
  const tree = await fetchDeviceTreeRich()
  return tree as RichDeviceNode[]
}

/** 返回 3D 列表页（vendor 组件没有返回按钮——壳层导航属宿主，由 Esc/浏览器承担， */
function back(): void {
  void router.push('/screens3d')
}
// AI 页面上下文：场景级（名称/分组）+ 选中对象（内核 v0.15.0 的 onSelectionChange）
onMounted(() => setAgentPageScreenInfo({ name: sceneId.value, group: '3D 空间（编辑）' }))
onBeforeUnmount(() => {
  setAgentPageScreenInfo(undefined)
  setAgentPageSelection(undefined)
})
function onSceneSelectionChange(bid: string): void {
  setAgentPageSelection(bid ? { selectedWidgetId: bid } : undefined)
}
</script>

<template>
  <div class="edit3d-host">
    <header class="edit3d-hostbar">
      <el-button size="small" text @click="back">← 3D 场景</el-button>
      <span class="scene-slug">{{ sceneId }}</span>
    </header>
    <div class="edit3d-hostbody">
      <MtSceneEditor
        :key="sceneId"
        :scene-id="sceneId"
        :store-adapter="storeAdapter"
        :asset-library="assetLibrary"
        :device-tree="deviceTree"
        :auto-save-ms="15000"
        @on-selection-change="onSceneSelectionChange"
      />
    </div>
  </div>
</template>

<style scoped>
.edit3d-host { height: 100vh; display: flex; flex-direction: column; background: var(--el-bg-color); }
.edit3d-hostbar {
  height: 45px; flex: 0 0 45px; display: flex; align-items: center; gap: 10px; padding: 0 16px;
  border-bottom: 1px solid var(--hmi-border, var(--el-border-color-light));
}
.scene-slug { font-size: 12px; font-family: monospace; color: var(--hmi-text-3, var(--el-text-color-secondary)); }
.edit3d-hostbody { flex: 1; min-height: 0; }
.edit3d-hostbody :deep(.mt-scene-editor) { height: 100%; }
</style>
