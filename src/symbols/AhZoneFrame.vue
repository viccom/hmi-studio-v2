<!-- 区域框（工业功能件）：透明底 + 1.5px 虚线边框 + 左上角区域名。
     只圈地不挡视线——背景透明；层叠顺序由生成器保证（区域框排在设备之前）。
     框色 props.fill（默认 HP.line #8A939D），标题 props.title（默认「区域」）。 -->
<script setup lang="ts">
import { HP } from './hp-hmi'

const props = defineProps<{
  fill?: string
  title?: string
}>()
</script>

<template>
  <div
    class="ah-zf"
    data-testid="ah-zone-frame"
    :style="{ borderColor: props.fill ?? HP.line }"
  >
    <span class="ah-zf-title" :style="{ color: props.fill ?? HP.line }">{{ props.title }}</span>
  </div>
</template>

<style scoped>
.ah-zf {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  position: relative;
  background: transparent;
  border: 1.5px dashed #8a939d;
  border-radius: 4px;
  overflow: hidden;
  font-family: system-ui, 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
}
.ah-zf-title {
  position: absolute;
  left: 10px;
  top: 5px;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
}
</style>
