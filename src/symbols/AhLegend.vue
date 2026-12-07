<!-- 图例卡（工业功能件）：与 3D 孪生面板左下角图例同款——深色横条 + 三档计数色块。
     计数绑 props.run/stop/fault（可接宿主合成点位）；色块色语义同 3D 图例。 -->
<script setup lang="ts">
const props = defineProps<{
  fill?: string
  run?: number | string
  stop?: number | string
  fault?: number | string
}>()
const n = (v: unknown): number => {
  const x = Math.round(Number(v))
  return Number.isFinite(x) && x > 0 ? x : 0
}
</script>

<template>
  <div class="ah-lg" data-testid="ah-legend" :style="{ color: props.fill ?? '#c4ccd4' }">
    <span class="ah-lg-i"><i class="ah-lg-sw" style="background: #34c47a" />运行 {{ n(props.run) }}</span>
    <span class="ah-lg-i"><i class="ah-lg-sw" style="background: #7d8792" />停止 {{ n(props.stop) }}</span>
    <span class="ah-lg-i"><i class="ah-lg-sw" style="background: #f04646" />故障 {{ n(props.fault) }}</span>
  </div>
</template>

<style scoped>
.ah-lg {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 8px 12px;
  border-radius: 6px;
  background: rgba(13, 15, 18, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  gap: 12px;
  align-items: center;
  font-family: Inter, 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
  font-size: 11px;
  overflow: hidden;
}
.ah-lg-i { display: inline-flex; align-items: center; white-space: nowrap; }
.ah-lg-sw { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 5px; }
</style>
