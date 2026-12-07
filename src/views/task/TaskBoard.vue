<script setup>
// src/views/task/TaskBoard.vue
// 任务看板总控：四泳道、筛选、动作、抽屉与弹窗，状态和动作由 useTaskBoard 提供。
import TaskDrawer from './components/TaskDrawer.vue'
import AssignTaskDialog from './components/AssignTaskDialog.vue'
import TaskBoardToolbar from './components/TaskBoardToolbar.vue'
import TaskBoardColumn from './components/TaskBoardColumn.vue'
import CanceledTaskSection from './components/CanceledTaskSection.vue'
import TaskFormDialog from './components/TaskFormDialog.vue'
import { useTaskBoard } from './composables/useTaskBoard'

const {
    memberStore,
    projectStore,
    loading,
    currentProjectId,
    currentProject,
    currentTasks,
    projectMilestones,
    membersOfCurrentProject,
    canCreateTask,
    canReviewCurrentProject,
    onlyBlocked,
    taskKeyword,
    assigneeFilter,
    grouped,
    canceledTasks,
    canceledOpen,
    highlightId,
    drawerVisible,
    drawerTaskId,
    openTask,
    canClaimThisProject,
    canOperateTask,
    canCancelTask,
    depsInfoOf,
    canAssignTask,
    assignVisible,
    assigningTask,
    openAssign,
    confirmAssign,
    claimTask,
    advanceTask,
    rejectTask,
    reopenTask,
    blockHandler,
    unblockHandler,
    cancelHandler,
    restoreHandler,
    removeTask,
    canEditTaskOf,
    canDeleteTaskOf,
    dialogVisible,
    editingTask,
    openCreate,
    openEdit,
    submitForm,
    COLUMN_DEFS,
    PROJECT_STATUS_LABEL
} = useTaskBoard()
</script>


<template>
    <div class="task-page" :style="{ visibility: loading ? 'hidden' : 'visible' }">
        <!-- 顶部栏 -->
        <header class="page-header">
            <div class="project-switch">
                <label>项目</label>
                <el-select v-model="currentProjectId" placeholder="请选择项目" style="width: 280px">
                    <el-option v-for="p in projectStore.projectList" :key="p.id"
                        :label="`${p.title} · ${p.type}`" :value="p.id" />
                </el-select>
                <span v-if="currentProject" class="project-meta">
                    负责人：{{ memberStore.memberName(currentProject.PM) }} ·
                    {{ currentProject.members.length }} 位成员 ·
                    {{ PROJECT_STATUS_LABEL[currentProject.status] || currentProject.status }}
                </span>
            </div>
            <TaskBoardToolbar v-model:keyword="taskKeyword" v-model:assignee="assigneeFilter"
                v-model:only-blocked="onlyBlocked" :members="membersOfCurrentProject"
                :can-create="canCreateTask" :create-disabled="!currentProjectId" @create="openCreate" />
        </header>

        <!-- 看板 -->
        <div v-loading="loading" class="board">
            <TaskBoardColumn v-for="col in COLUMN_DEFS" :key="col.status" :column="col"
                :tasks="grouped[col.status]" :can-claim="canClaimThisProject"
                :can-review="canReviewCurrentProject" :can-assign-task="canAssignTask"
                :can-operate-task="canOperateTask" :can-cancel-task="canCancelTask"
                :can-edit-task="canEditTaskOf" :can-delete-task="canDeleteTaskOf"
                :deps-info-of="depsInfoOf" :highlight-id="highlightId"
                :project-id="currentProjectId"
                @open="openTask" @edit="openEdit" @delete="removeTask" @claim="claimTask"
                @assign="openAssign" @advance="advanceTask" @reject="rejectTask" @reopen="reopenTask"
                @restore="restoreHandler" @block="blockHandler" @unblock="unblockHandler"
                @cancel="cancelHandler" />
        </div>

        <!-- 已取消：折叠区，不占日常视野 -->
        <CanceledTaskSection v-if="canceledTasks.length" v-model:open="canceledOpen" :tasks="canceledTasks"
            :can-review="canReviewCurrentProject" :can-edit-task="canEditTaskOf"
            :can-delete-task="canDeleteTaskOf" :deps-info-of="depsInfoOf" :highlight-id="highlightId"
            :project-id="currentProjectId" @open-task="openTask"
            @edit="openEdit" @delete="removeTask" @restore="restoreHandler" />

        <!-- 任务详情抽屉 -->
        <TaskDrawer v-model="drawerVisible" :task-id="drawerTaskId" />

        <!-- 显式指派：项目负责人 / 管理员 -->
        <AssignTaskDialog v-model="assignVisible" :task="assigningTask" :members="membersOfCurrentProject"
            @confirm="confirmAssign" />

        <!-- 新建/编辑弹窗 -->
        <TaskFormDialog v-model="dialogVisible" :task="editingTask" :members="membersOfCurrentProject"
            :tasks="currentTasks" :milestones="projectMilestones" @submit="submitForm" />
    </div>
</template>

<style scoped lang="scss">
.task-page {
    padding: 24px 16px 16px 16px;
    min-height: 100%;
}

.page-header {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 20px;
    flex-wrap: wrap;

    .project-switch {
        display: flex;
        align-items: center;
        gap: 10px;

        label {
            font-size: 13px;
            font-weight: 500;
            color: #6b7280;
        }

        .project-meta {
            font-size: 12px;
            color: #9ca3af;
        }
    }
}

.board {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 16px;
    align-items: start;
}

@media (max-width: 1200px) {
    .board {
        grid-template-columns: repeat(2, 1fr);
    }
}

@media (max-width: 720px) {
    .board {
        grid-template-columns: 1fr;
    }
}
</style>
