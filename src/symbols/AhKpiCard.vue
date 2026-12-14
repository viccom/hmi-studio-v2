<!-- KPI 读数卡（工业功能件）：与 3D 孪生面板右上 KPI 卡同款——深色半透明卡 + 小标签 + 大数值 + 单位。
     数值绑 props.value.val（BindPanel 拖点位直写）；prio>0 转告警色，quality 非 0 降透明度。 -->
<script setup lang="ts">
import { computed } from 'vue'
import { prioColor } from './hp-hmi'

const props = defineProps<{
  fill?: string
  label?: string
  value?: number | string
  unit?: string
  precision?: number | string
  prio?: number | string
  quality?: number | string
}>()

const num = (v: unknown, fb = 0): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : fb
}
const precision = computed(() => Math.max(0, Math.min(6, Math.round(num(props.precision, 1)))))
const text = computed(() => {
  const n = Number(props.value)
  return Number.isFinite(n) ? n.toFixed(precision.value) : '----'
})
const prio = computed(() => {
  const n = Math.round(num(props.prio))
  return n >= 1 && n <= 4 ? n : 0
})
const stale = computed(() => Math.round(num(props.quality)) !== 0)
const valueColor = computed(() => (prio.value > 0 ? prioColor(prio.value) : (props.fill ?? '#e8edf2')))
</script>

<template>
  <div class="ah-kpi" data-testid="ah-kpi-card">
    <div class="ah-kpi-label">{{ props.label }}</div>
    <div class="ah-kpi-value" :class="{ stale }" :style="{ color: valueColor }">
      {{ text }}<small v-if="props.unit"> {{ props.unit }}</small>
    </div>
  </div>
</template>

<style scoped>
.ah-kpi {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 6px 9px;
  border-radius: 6px;
  background: rgba(13, 15, 18, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.08);
  color: #e8edf2;
  font-family: Inter, 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 3px;
  overflow: hidden;
}
.ah-kpi-label {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #8b95a1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ah-kpi-value {
  font-family: 'JetBrains Mono', Consolas, monospace;
  font-size: 20px;
  font-weight: 700;
  white-space: nowrap;
}
.ah-kpi-value.stale { opacity: 0.5; }
.ah-kpi-value small { font-size: 13px; font-weight: 500; color: #8b95a1; }
</style>
