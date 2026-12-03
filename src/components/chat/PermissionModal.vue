<!-- AI 助手 · 权限审批弹窗（v2 版：el-dialog 壳 + EP 按钮，对齐 v2 既有弹窗惯例）。
  写操作触发 approval_request 时弹出，用户决策 approve/deny。
  行为保持与 hmi-studio 一致：不可遮罩关闭、不可 Esc（agent 在等待决策）、无右上关闭按钮。
-->
<script setup lang="ts">
defineProps<{
  /** 待审批载荷（agent store approval）。 */
  approval: { id: string; tool: string; subject?: string; reason?: string }
}>()
const emit = defineEmits<{
  /** 用户决策：true 放行 / false 拒绝。父组件转发给 agent.approve。 */
  (e: 'approve', decision: boolean): void
}>()
</script>

<template>
  <el-dialog
    :model-value="true"
    title="权限请求"
    width="440px"
    align-center
    :show-close="false"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    class="agent-dialog"
  >
    <div class="info">
      <p class="tool-name">{{ approval.tool }}</p>
      <p v-if="approval.subject" class="subject">{{ approval.subject }}</p>
      <p v-if="approval.reason" class="reason">{{ approval.reason }}</p>
    </div>
    <p class="hint">Agent 正在等待你的决定。</p>
    <template #footer>
      <el-button @click="emit('approve', false)">拒绝</el-button>
      <el-button type="primary" @click="emit('approve', true)">批准</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.info {
  max-height: 200px; overflow-y: auto;
  padding: 10px 12px;
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-border-radius-base);
  font-size: 13px;
}
.tool-name { margin: 0; font-weight: 600; word-break: break-all; color: var(--el-text-color-primary); }
.subject { margin: 4px 0 0; word-break: break-word; color: var(--el-text-color-regular); }
.reason { margin: 4px 0 0; word-break: break-word; font-size: 12px; color: var(--el-text-color-secondary); }
.hint { margin: 12px 0 0; font-size: 12px; color: var(--el-text-color-secondary); }
</style>
