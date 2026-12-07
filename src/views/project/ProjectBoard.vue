<script setup>
// src/views/project/ProjectBoard.vue
// 项目看板：三条泳道、项目卡、从模板创建、置顶/编辑/关闭归档，进入详情。
import Card from './components/card.vue'
import ProjectFormDialog from './components/ProjectFormDialog.vue'
import TemplatePickerDialog from '@/views/template/components/TemplatePickerDialog.vue'
import { useProjectBoard } from './composables/useProjectBoard'

const {
    isBoard,
    loading,
    keyword,
    canCreate,
    canManage,
    pinnedProjects,
    projectList,
    archivedProjects,
    total,
    pageSize,
    page,
    memberName,
    dialogVisible,
    editingProject,
    pmLockedTo,
    templatePickerVisible,
    openDetail,
    openEdit,
    removeProject,
    closeProjectHandler,
    pinHandler,
    moveHandler,
    handlePageChange,
    handleSearch,
    handleCreateCommand,
    handleTemplateApplied,
    submitProject,
    reopenHandler
} = useProjectBoard()
</script>


<template>
  <div class="project-page-root">
    <!-- 兼容：非看板模式下仍保留路由出口（当前详情已独立路由，不会进入） -->
    <RouterView v-if="!isBoard" />
    <template v-else>
        <!-- 数据到达前整块隐藏，避免空态与加载态来回跳变 -->
        <div :style="{ visibility: loading ? 'hidden' : 'visible' }">
        <div class="search">
            <div class="search-left">
                <el-input v-model="keyword" placeholder="请输入项目名称" style="width: 240px" clearable
                    @keyup.enter="handleSearch" />
                <el-button type="primary" @click="handleSearch">查询</el-button>
            </div>
            <el-dropdown v-if="canCreate" trigger="click" @command="handleCreateCommand">
                <el-button type="primary">
                    <el-icon style="margin-right: 4px"><Plus /></el-icon>新建项目
                    <el-icon class="el-icon--right"><ArrowDown /></el-icon>
                </el-button>
                <template #dropdown>
                    <el-dropdown-menu>
                        <el-dropdown-item command="blank">新建空白项目</el-dropdown-item>
                        <el-dropdown-item command="template">从模板创建</el-dropdown-item>
                    </el-dropdown-menu>
                </template>
            </el-dropdown>
        </div>
        <el-divider />
        <!-- 置顶泳道：横向排列，不参与普通项目分页 -->
        <section v-if="pinnedProjects.length" class="pinned-lane">
            <div class="lane-head">
                <span class="lane-title">
                    <el-icon><StarFilled /></el-icon>置顶项目
                    <span class="lane-count">{{ pinnedProjects.length }}</span>
                </span>
                <span class="lane-hint">横向滑动查看，可与普通泳道分开排序</span>
            </div>
            <div class="pinned-scroll">
                <Card v-for="(item, index) in pinnedProjects" :key="item.id" class="pinned-card"
                    :title="item.title" :type="item.type" :icon="item.icon" :created-at="item.createdAt"
                    :owner="memberName(item.PM)" :desc="item.desc" :priority="item.priority" :status="item.status"
                    :pinned="true" :can-close="canManage(item)" :can-edit="canManage(item)"
                    :can-delete="canManage(item)" :can-pin="canManage(item)" :can-move-up="index > 0"
                    :can-move-down="index < pinnedProjects.length - 1" :project-id="item.id" @open="openDetail(item)"
                    @edit="openEdit(item)" @delete="removeProject(item)" @close="closeProjectHandler(item)"
                    @pin="pinHandler(item)" @move-up="moveHandler(item, 'up')"
                    @move-down="moveHandler(item, 'down')" />
            </div>
        </section>

        <!-- 普通泳道：未置顶项目 -->
        <section class="normal-lane">
            <div class="lane-head">
                <span class="lane-title lane-title-normal">
                    <el-icon><Grid /></el-icon> 全部项目
                    <span class="lane-count lane-count-normal">{{ total }}</span>
                </span>
                <span class="lane-hint">未置顶的项目</span>
            </div>
            <div v-loading="loading" class="card-container">
                <Card v-for="(item, index) in projectList" :key="item.id" :title="item.title" :type="item.type"
                    :icon="item.icon" :created-at="item.createdAt" :owner="memberName(item.PM)" :desc="item.desc"
                    :priority="item.priority" :status="item.status" :pinned="false" :can-close="canManage(item)"
                    :can-edit="canManage(item)" :can-delete="canManage(item)" :can-pin="canManage(item)"
                    :can-move-up="index > 0" :can-move-down="index < projectList.length - 1"
                    :project-id="item.id" @open="openDetail(item)"
                    @edit="openEdit(item)" @delete="removeProject(item)"
                    @close="closeProjectHandler(item)" @pin="pinHandler(item)"
                    @move-up="moveHandler(item, 'up')" @move-down="moveHandler(item, 'down')" />
                <el-empty v-if="!loading && !projectList.length && !pinnedProjects.length" description="暂无项目"
                    class="empty" />
            </div>
        </section>
        <div v-if="total > pageSize" class="pagination">
            <el-pagination background layout="prev, pager, next" :total="total" :page-size="pageSize"
                :current-page="page" @current-change="handlePageChange" />
        </div>
        <!-- 归档泳道：已关闭项目只读，负责人/管理员可撤销归档 -->
        <section class="archived-lane">
            <div class="lane-head">
                <span class="lane-title archived-title">
                    <el-icon><FolderOpened /></el-icon>归档项目
                    <span class="lane-count archived-count">{{ archivedProjects.length }}</span>
                </span>
                <span class="lane-hint">只读保留历史，可撤销归档恢复编辑</span>
            </div>
            <div class="card-container archived-container">
                <Card v-for="item in archivedProjects" :key="item.id" :title="item.title" :type="item.type"
                    :icon="item.icon" :created-at="item.createdAt" :owner="memberName(item.PM)" :desc="item.desc"
                    :priority="item.priority" :status="item.status" :pinned="false" :can-close="false"
                    :can-edit="false" :can-delete="false" :can-pin="false" :can-move-up="false" :can-move-down="false"
                    :can-reopen="canManage(item)" :project-id="item.id"
                    @open="openDetail(item)" @reopen="reopenHandler(item)" />
                <el-empty v-if="!archivedProjects.length" description="暂无归档项目" class="empty" />
            </div>
        </section>
        <ProjectFormDialog v-model="dialogVisible" :project="editingProject" :pm-locked-to="pmLockedTo"
            @submit="submitProject" />
        <TemplatePickerDialog v-model="templatePickerVisible" @applied="handleTemplateApplied" />
        </div>
    </template>
  </div>
</template>

<style scoped lang="scss">
.search {
    display: flex;
    justify-content: space-between;
    margin: 20px;
    gap: 10px;
    .search-left{
        display: flex;
        align-items: center;
        gap: 8px;
    }
}

.pinned-lane,
.normal-lane,
.archived-lane {
    padding: 0 20px;
}

.lane-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
}

.lane-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: #92400e;

    .el-icon {
        color: #f59e0b;
    }
}

.lane-count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 20px;
    height: 20px;
    padding: 0 6px;
    font-size: 11px;
    color: #92400e;
    background: #fef3c7;
    border-radius: 999px;
}

.lane-hint {
    font-size: 11px;
    color: #9ca3af;
}

// 普通泳道标题：与置顶泳道区分，但不抢视觉
.lane-title-normal {
    color: #1f2430;

    .el-icon {
        color: #9ca3af;
    }
}

.lane-count-normal {
    color: #6b7280;
    background: #f1f5f9;
}

.archived-title {
    color: #6b7280;

    .el-icon {
        color: #9ca3af;
    }
}

.archived-count {
    color: #6b7280;
    background: #f1f5f9;
}

.archived-container {
    min-height: 140px;
}

.pinned-scroll {
    display: flex;
    align-items: stretch;
    gap: 16px;
    overflow-x: auto;
    // 上下留白：卡片 hover 会上移，避免被滚动容器裁切
    padding: 14px 2px 18px;
    scrollbar-width: thin;
}

.pinned-card {
    // Card 自带 16px padding，用 border-box 才能和普通泳道的 280px 对齐
    flex: 0 0 280px;
    box-sizing: border-box;
}

.card-container {
    // 顶部留白与置顶泳道一致，hover 上移也不会被裁切
    padding: 14px 0 20px;
    display: grid;
    // 与置顶泳道卡片同宽，两条泳道视觉尺寸一致
    grid-template-columns: repeat(auto-fill, 280px);
    gap: 16px;
    align-items: stretch;
    min-height: 200px;
}

@media (max-width: 720px) {
    .card-container {
        grid-template-columns: 1fr;
    }

    .pinned-card {
        flex-basis: 260px;
    }
}

.empty {
    grid-column: 1 / -1;
}

.pagination {
    display: flex;
    justify-content: flex-end;
    padding: 0 20px 20px;
}

</style>
