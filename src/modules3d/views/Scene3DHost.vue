<script setup lang="ts">
/**
 * `/view3d/:id` 的运行页分派器。
 *
 * v1（`scene3d/1` 语义节点 `nodes/links`）与 v2（上游 `objects` 节点图）**并存不转换**
 * （方案 §4.1）——两版渲染路径完全不同（程序化几何 vs 上游 SceneManager），
 * 转换会丢信息。此处只做形态判别后挂对应组件，自身不含渲染逻辑。
 */
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import type { SceneDoc } from '@iotgit/hmi-core/3d'
import { sceneStore } from '../store'
import Scene3DView from './Scene3DView.vue'
import Scene3DRunView from './Scene3DRunView.vue'

const route = useRoute()
const kind = ref<'v1' | 'v2' | null>(null)
const loadError = ref('')
const sceneId = computed(() => String(route.params.id ?? ''))
/** 分派时已取回的文档（交给 v2 运行页，避免运行页再 GET 一次） */
const loadedDoc = shallowRef<SceneDoc | null>(null)

let loadSeq = 0
async function detectKind(id: string): Promise<void> {
  const seq = ++loadSeq
  kind.value = null
  loadedDoc.value = null
  loadError.value = ''
  try {
    const { doc } = await sceneStore().get(id)
    if (seq !== loadSeq) return
    // v2 = 有 objects 数组（编辑器产出）；否则按 v1 处理
    const isV2 = Array.isArray(doc.objects)
    kind.value = isV2 ? 'v2' : 'v1'
    if (isV2) loadedDoc.value = doc
  } catch (e) {
    if (seq !== loadSeq) return
    // 审查 A8（2026-12-02）：读失败显式报错，不再静默落到 v1 视图触发二次失败请求
    loadError.value = `场景加载失败：${(e as Error)?.message ?? String(e)}`
  }
}

onMounted(() => { void detectKind(sceneId.value) })
watch(sceneId, (id, prev) => { if (id && id !== prev) void detectKind(id) })
</script>

<template>
  <Scene3DRunView v-if="kind === 'v2'" :key="sceneId" :initial-doc="loadedDoc" />
  <Scene3DView v-else-if="kind === 'v1'" :key="sceneId" />
  <div v-else-if="loadError" class="scene3d-host-error">
    <p>{{ loadError }}</p>
    <router-link to="/screens3d">返回 3D 场景列表</router-link>
  </div>
</template>

<style scoped>
.scene3d-host-error {
  height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--el-text-color-primary);
  background: var(--el-bg-color);
}
</style>
