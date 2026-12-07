<!-- 面板标题卡（工业功能件）：与 3D 孪生面板左上标题卡同款——深色半透明 + 细边框 + 圆角。
     内容全部来自 props（画布内组态），不依赖宿主 DOM。 -->
<script setup lang="ts">
const props = defineProps<{
  fill?: string
  title?: string
  subtitle?: string
  show_dot?: boolean | string | number
  dot_color?: string
}>()
const showDot = (): boolean => {
  const v = props.show_dot
  return v === undefined ? true : v === true || v === 'true' || v === 1 || v === '1'
}
</script>

<template>
  <div class="ah-pt" data-testid="ah-panel-title">
    <div class="ah-pt-name" :style="{ color: props.fill ?? '#e8edf2' }">{{ props.title }}</div>
    <div v-if="props.subtitle" class="ah-pt-sub">
      <i v-if="showDot()" class="ah-pt-dot" :style="{ background: props.dot_color ?? '#34c47a' }" />{{ props.subtitle }}
    </div>
  </div>
</template>

<style scoped>
.ah-pt {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 8px 12px;
  border-radius: 6px;
  background: rgba(13, 15, 18, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.08);
  color: #e8edf2;
  font-family: Inter, 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
  display: flex;
  flex-direction: column;
  justify-content: center;
  overflow: hidden;
}
.ah-pt-name { font-size: 16px; font-weight: 700; line-height: 1.2; }
.ah-pt-sub { margin-top: 3px; display: flex; align-items: center; gap: 6px; font-size: 11px; color: #8b95a1; }
.ah-pt-dot { width: 7px; height: 7px; border-radius: 4px; flex: 0 0 auto; }
</style>
