<!-- AI 助手 · 结构化提问弹窗（v2 版：el-dialog 壳 + EP 按钮）。
  ask_request 事件：AI 主动向用户提问（权限闸门/方向决策），回答前 turn 挂起——
  此前前端未接 ask 事件，AI 卡"思考中"且用户无决策入口（现场卡死 bug）。
  回答走 POST /api/agent/answer（body {id, answers:[{question_id, selected}]}）。
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import type { AskQuestion } from './types'

const props = defineProps<{
  /** 待回答的提问载荷（agent store ask）。 */
  ask: { id: string; questions: AskQuestion[] }
}>()
const emit = defineEmits<{
  /** 提交回答（父组件调 store.answer）。 */
  (e: 'answer', answers: { question_id: string; selected: string[] }[]): void
  /** 关闭（不回答，turn 保持挂起——AI 仍在等，用户可稍后再答）。 */
  (e: 'close'): void
}>()

/** 每题当前选中 label 列表（单选存 1 项，多选可多项）。 */
const selected = ref<Record<string, string[]>>({})

/** 每题是否已选（提交按钮使能条件：全部问题至少 1 项）。 */
const allAnswered = computed(() =>
  props.ask.questions.every(q => (selected.value[q.id]?.length ?? 0) > 0),
)

/** 切换单选：替换整组。 */
function pickSingle(qid: string, label: string) {
  selected.value[qid] = [label]
}
/** 切换多选：toggle 项。 */
function toggleMulti(qid: string, label: string, multi: boolean) {
  if (!multi) {
    pickSingle(qid, label)
    return
  }
  const cur = selected.value[qid] ?? []
  selected.value[qid] = cur.includes(label) ? cur.filter(l => l !== label) : [...cur, label]
}

/** 提交。 */
function submit() {
  const answers = props.ask.questions
    .filter(q => (selected.value[q.id]?.length ?? 0) > 0)
    .map(q => ({ question_id: q.id, selected: selected.value[q.id] }))
  if (!answers.length) return
  emit('answer', answers)
}
</script>

<template>
  <el-dialog
    :model-value="true"
    title="AI 需要你的决策"
    width="580px"
    align-center
    :show-close="false"
    :close-on-click-modal="false"
    class="agent-dialog"
  >
    <p class="subtitle">回答前任务保持挂起。</p>

    <div class="questions">
      <section v-for="q in ask.questions" :key="q.id" class="question">
        <p v-if="q.header" class="q-header">{{ q.header }}</p>
        <p class="q-prompt">{{ q.prompt }}</p>
        <div class="options">
          <button
            v-for="opt in q.options"
            :key="opt.label"
            class="option"
            :class="{ selected: (selected[q.id] ?? []).includes(opt.label) }"
            @click="toggleMulti(q.id, opt.label, !!q.multi)"
          >
            <span class="mark">{{ q.multi ? '☐' : '○' }}</span>
            <span class="opt-copy">
              <strong>{{ opt.label }}</strong>
              <em v-if="opt.description">{{ opt.description }}</em>
            </span>
          </button>
        </div>
      </section>
    </div>

    <template #footer>
      <el-button @click="emit('close')">稍后再说</el-button>
      <el-button type="primary" :disabled="!allAnswered" @click="submit">提交回答</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.subtitle { margin: 0 0 12px; font-size: 12px; color: var(--el-text-color-secondary); }

.questions { display: flex; flex-direction: column; gap: 14px; }
.question {
  padding: 12px;
  border-radius: var(--el-border-radius-base);
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
}
.q-header { margin: 0 0 4px; font-size: 13px; font-weight: 600; color: var(--el-text-color-primary); }
.q-prompt { margin: 0 0 10px; font-size: 13px; color: var(--el-text-color-regular); line-height: 1.6; }

.options { display: flex; flex-direction: column; gap: 6px; }
.option {
  display: flex; gap: 10px; align-items: flex-start;
  padding: 10px 12px; border-radius: var(--el-border-radius-base); cursor: pointer; text-align: left;
  border: 1px solid var(--el-border-color-lighter); background: var(--el-bg-color);
  transition: border-color 0.12s, background-color 0.12s;
}
.option:hover { border-color: var(--el-border-color); }
.option.selected {
  border-color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 8%, var(--el-bg-color));
}
.mark { color: var(--el-text-color-secondary); line-height: 1.5; }
.option.selected .mark { color: var(--el-color-primary); }
.opt-copy { display: flex; flex-direction: column; gap: 2px; }
.opt-copy strong { font-size: 13px; font-weight: 500; color: var(--el-text-color-primary); }
.opt-copy em { font-size: 12px; font-style: normal; color: var(--el-text-color-secondary); line-height: 1.5; }
</style>
