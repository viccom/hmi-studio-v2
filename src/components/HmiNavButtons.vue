<script setup lang="ts">
import { useRouter } from 'vue-router'
import { goBackOrHome } from '../lib/navigation'

const props = defineProps<{ backFallback?: string; backHandler?: () => void }>()
const router = useRouter()

function back(): void {
  if (props.backHandler) {
    props.backHandler()
    return
  }
  goBackOrHome(router, props.backFallback ?? '/')
}

function home(): void {
  void router.push('/')
}
</script>

<template>
  <span class="hmi-nav-buttons" role="group" aria-label="HMI 页面导航">
    <el-button
      size="small"
      text
      class="hmi-nav-btn"
      data-testid="hmi-nav-back"
      title="返回上一页"
      @click="back"
    >← 返回</el-button>
    <el-button
      size="small"
      text
      class="hmi-nav-btn"
      data-testid="hmi-nav-home"
      title="回到 HMI 首页"
      @click="home"
    >HMI 首页</el-button>
  </span>
</template>

<style scoped>
.hmi-nav-buttons { display: inline-flex; align-items: center; gap: 2px; margin-right: 6px; }
.hmi-nav-buttons :deep(.el-button) { padding: 2px 6px; font-size: 12px; }
</style>
