<script setup>
// src/views/project/ProjectDetail.vue
// 项目详情总控：任务/里程碑/成员三个 tab，加载项目+任务+里程碑，处理编辑、另存模板、归档与打开任务抽屉。
import TaskDrawer from '@/views/task/components/TaskDrawer.vue'
import TemplateFormDialog from '@/views/template/components/TemplateFormDialog.vue'
import ProjectFormDialog from './components/ProjectFormDialog.vue'
import DetailHero from './components/DetailHero.vue'
import DetailTaskTable from './components/DetailTaskTable.vue'
import DetailMemberList from './components/DetailMemberList.vue'
import DetailMilestoneList from './components/DetailMilestoneList.vue'
import { useProjectDetail } from './composables/useProjectDetail'

const {
    project,
    loading,
    forbidden,
    tab,
    tasks,
    statusFilter,
    assigneeFilter,
    onlyBlocked,
    onlyOverdue,
    drawerVisible,
    drawerTaskId,
    projectExtraRows,
    isArchived,
    canManage,
    memberName,
    projectIcon,
    priorityClass,
    statusText,
    todayStr,
    milestones,
    memberRows,
    parentLabel,
    goBack,
    openBoard,
    openMilestoneBoard,
    pmLockedTo,
    editVisible,
    openEditProject,
    submitProjectEdit,
    templateFormVisible,
    templateDraft,
    openSaveAsTemplate,
    submitTemplateDraft,
    openTask,
    closeHandler,
    reopenHandler
} = useProjectDetail()
</script>


<template>
    <div class="detail-page">
        <!-- 无权查看 -->
        <div v-if="forbidden" class="forbidden">
            <el-empty description="你不是该项目成员，无权查看">
                <el-button type="primary" @click="goBack">返回{{ parentLabel }}</el-button>
            </el-empty>
        </div>

        <template v-else>
            <div v-loading="loading" class="page-inner">
                <!-- 头部 -->
                <DetailHero v-if="project" :project="project" :is-archived="isArchived" :can-manage="canManage"
                    :status-text="statusText" :project-icon="projectIcon" :priority-class="priorityClass"
                    :pm-name="memberName(project.PM)" :back-label="`返回${parentLabel}`" @back="goBack"
                    @edit="openEditProject" @board="openBoard" @milestones="openMilestoneBoard" @save-template="openSaveAsTemplate"
                    @close="closeHandler" @reopen="reopenHandler" />

                <!-- 归档横幅 -->
                <el-alert v-if="isArchived" class="archive-banner" type="info" :closable="false" show-icon
                    title="该项目已归档，仅可查看。任务、事件与时间线完整保留；需要继续推进请联系项目负责人撤销归档。" />

                <p v-if="project?.desc" class="project-desc">{{ project.desc }}</p>

                <!-- 项目自定义字段 -->
                <div v-if="projectExtraRows.length" class="project-extra">
                    <span v-for="row in projectExtraRows" :key="row.id" class="extra-chip">
                        <span class="extra-label">{{ row.label }}</span>
                        <span class="extra-value">{{ row.value }}</span>
                        <span v-if="!row.enabled" class="extra-off">已停用</span>
                    </span>
                </div>

                <!-- 标签页 -->
                <el-tabs v-model="tab" class="detail-tabs">
                    <!-- 任务 -->
                    <el-tab-pane :label="`任务 (${tasks.length})`" name="tasks">
                        <DetailTaskTable v-model:status="statusFilter" v-model:assignee="assigneeFilter"
                            v-model:only-blocked="onlyBlocked" v-model:only-overdue="onlyOverdue" :tasks="tasks"
                            :members="memberRows" :member-name="memberName" @open-task="openTask" />
                    </el-tab-pane>

                    <!-- 里程碑 -->
                    <el-tab-pane :label="`里程碑 (${milestones.length})`" name="milestones">
                        <DetailMilestoneList :milestones="milestones" :tasks="tasks" :member-name="memberName"
                            :today="todayStr" @open-board="openMilestoneBoard" />
                    </el-tab-pane>

                    <!-- 成员 -->
                    <el-tab-pane :label="`成员 (${memberRows.length})`" name="members">
                        <DetailMemberList :members="memberRows" />
                    </el-tab-pane>
                </el-tabs>
            </div>

            <TaskDrawer v-model="drawerVisible" :task-id="drawerTaskId" />
            <TemplateFormDialog v-model="templateFormVisible" :template="templateDraft"
                @submit="submitTemplateDraft" />
            <ProjectFormDialog v-model="editVisible" :project="project" :pm-locked-to="pmLockedTo"
                @submit="submitProjectEdit" />
        </template>
    </div>
</template>

<style scoped lang="scss">
.detail-page {
    padding: 24px;
    min-height: 100%;
}

.forbidden {
    padding: 80px 0;
}

.archive-banner {
    margin-top: 12px;
}

.project-desc {
    margin: 14px 2px 0;
    font-size: 13px;
    line-height: 1.7;
    color: #4b5563;
}

.project-extra {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 10px 2px 0;

    .extra-chip {
        display: inline-flex;
        align-items: baseline;
        gap: 6px;
        padding: 5px 10px;
        font-size: 12px;
        background: #f8fafc;
        border: 1px solid #eef2f7;
        border-radius: 8px;
    }

    .extra-label {
        color: #9ca3af;
    }

    .extra-value {
        font-weight: 500;
        color: #1f2430;
    }

    .extra-off {
        padding: 0 4px;
        font-size: 10px;
        color: #9ca3af;
        background: #f3f4f6;
        border-radius: 4px;
    }
}

// 标签页
.detail-tabs {
    margin-top: 18px;

    :deep(.el-tabs__header) {
        margin-bottom: 16px;
    }
}

@media (prefers-reduced-motion: reduce) {
    .detail-page :deep(*),
    .detail-page :deep(*::before),
    .detail-page :deep(*::after) {
        transition: none !important;
    }
}
</style>