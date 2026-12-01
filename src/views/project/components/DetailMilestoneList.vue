/**
 * src/views/project/components/DetailMilestoneList.vue
 * 详情里程碑表：与任务表同款筛选 + el-table 布局，状态由子任务汇总，延期标记用统一逾期徽标。
 */
<script setup>
import { computed, ref } from 'vue'
import { Flag } from '@element-plus/icons-vue'
import { TASK_STATUS_LABEL } from '@/constants/status'
import DueBadge from '@/components/DueBadge.vue'
import { deriveMilestoneStatus, milestoneDelayDetails } from '@/domain/milestone'

const props = defineProps({
  milestones: { type: Array, default: () => [] },
  tasks: { type: Array, default: () => [] },
  memberName: { type: Function, required: true },
  today: { type: String, default: '' }
})
const emit = defineEmits(['open-board'])

const statusFilter = ref('all')
const onlyOverdue = ref(false)
const statusOptions = [
  { value: 'todo', label: '待办' },
  { value: 'doing', label: '进行中' },
  { value: 'done', label: '待验收' },
  { value: 'accepted', label: '已验收' },
  { value: 'canceled', label: '已取消' }
]

const rows = computed(() => props.milestones.map((m) => {
  const children = props.tasks.filter((t) => t.milestoneId === m.id && !t.deletedAt)
  const status = deriveMilestoneStatus(m, props.tasks)
  const done = children.filter((t) => t.status === 'accepted').length
  const committed = m.commitment?.dueDate || m.dueDate
  const hadDelay = milestoneDelayDetails(m, props.tasks, props.today ? new Date(props.today + 'T00:00:00') : new Date()).length > 0
  const actual = m.dueDate || committed
  const overdue = !!committed && (status === 'accepted' ? actual > committed : hadDelay)
  return { ...m, derivedStatus: status, total: children.length, done, committed, overdue }
}))

const filteredRows = computed(() => rows.value.filter((m) => {
  if (statusFilter.value !== 'all' && m.derivedStatus !== statusFilter.value) return false
  if (onlyOverdue.value && !m.overdue) return false
  return true
}))

const rowClassName = ({ row }) => (row.overdue ? 'ms-row is-overdue' : 'ms-row')
const statusText = (s) => TASK_STATUS_LABEL[s] || s
</script>

<template>
  <div class="milestone-list">
    <div class="task-toolbar">
      <el-select v-model="statusFilter" size="small" style="width: 140px">
        <el-option label="全部状态" value="all" />
        <el-option v-for="s in statusOptions" :key="s.value" :label="s.label" :value="s.value" />
      </el-select>
      <el-checkbox v-model="onlyOverdue" size="small">仅看逾期</el-checkbox>
      <span class="toolbar-count">共 {{ filteredRows.length }} 条</span>
      <el-button class="toolbar-board" type="primary" plain :icon="Flag" @click="emit('open-board')">里程碑看板</el-button>
    </div>

    <el-table :data="filteredRows" stripe style="width: 100%" empty-text="暂无里程碑" :row-class-name="rowClassName">
      <el-table-column label="里程碑" min-width="240">
        <template #default="{ row }">
          <div class="ms-title-cell">
            <span class="ms-code">{{ row.code || 'M' }}</span>
            <span class="ms-name">{{ row.title }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="负责人" width="120">
        <template #default="{ row }">
          <span v-if="row.owner">{{ memberName(row.owner) }}</span>
          <span v-else class="muted">—</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="110">
        <template #default="{ row }">
          <span class="status-text" :class="`st-${row.derivedStatus}`">
            {{ statusText(row.derivedStatus) }}
          </span>
        </template>
      </el-table-column>
      <el-table-column label="子任务" width="110">
        <template #default="{ row }">
          <span :class="{ 'ms-done': row.total && row.done === row.total }">{{ row.done }}/{{ row.total }}</span>
        </template>
      </el-table-column>
      <el-table-column label="计划" width="150">
        <template #default="{ row }">
          <span v-if="row.startDate">{{ row.startDate }} · {{ row.duration || 1 }} 天</span>
          <span v-else class="muted">—</span>
        </template>
      </el-table-column>
      <el-table-column label="承诺截止" width="150">
        <template #default="{ row }">
          <span v-if="row.committed" class="due-cell">
            {{ row.committed }}
            <DueBadge :due-date="row.committed" :status="row.derivedStatus" />
          </span>
          <span v-else class="muted">—</span>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<style scoped lang="scss">
.task-toolbar {
  display: flex; align-items: center; gap: 10px; margin-bottom: 12px; flex-wrap: wrap;
  .toolbar-count { font-size: 12px; color: #9ca3af; }
  .toolbar-board { margin-left: auto; }
}
:deep(.ms-row.is-overdue) {
  background: #fff7f7;
  td { color: #b91c1c; }
  .ms-name { color: #b91c1c; }
}
.ms-title-cell { display: flex; align-items: center; gap: 8px; }
.ms-code { flex: none; padding: 2px 8px; font-size: 11px; font-weight: 700; color: #6366f1; background: #eef2ff; border-radius: 6px; }
.ms-name { font-weight: 500; color: #1f2430; }
.status-text { font-size: 12px;
  &.st-todo { color: #909399; }
  &.st-doing { color: #409eff; }
  &.st-done { color: #e6a23c; }
  &.st-accepted { color: #67c23a; }
  &.st-canceled { color: #9ca3af; }
}
.ms-done { color: #67c23a; font-weight: 600; }
.due-cell { display: inline-flex; align-items: center; gap: 6px; }
.muted { color: #9ca3af; font-style: italic; }
</style>
