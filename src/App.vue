<script setup lang="ts">
// 应用外壳：路由接管一切；AI 助手经全局 host 挂载（悬浮入口 + 右侧抽屉，
// 不占各页顶栏——v2 无全局 header，与 hmi-studio 的做法一致）。
import AiDrawerHost from './components/chat/AiDrawerHost.vue'
</script>

<template>
  <router-view />
  <AiDrawerHost />
</template>

<style>
/* 全局底色随主题（element-plus css-vars：html.dark 切深色盘；T16） */
html { background: var(--el-bg-color); color: var(--el-text-color-primary); }
html.dark { color-scheme: dark; }
</style>
