/**
 * src/views/task/mine.vue
 * 我的任务：默认只看指派给我且未完成的任务，按截止日期升序；已验收可通过状态筛选查看。
 */
<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Aim, Search, WarningFilled } from '@element-plus/icons-vue'

import { useTaskStore } from '@/stores/taskStore'
import { useProjectStore } from '@/stores/projectStore'
import { useMemberStore } from '@/stores/memberStore'
import { useUserStore } from '@/stores/userStore'
import { TASK_STATUS_LABEL, PRIORITY_ORDER } from '@/constants/status'
import { isTaskOverdue, tasksAssignedToMe } from '@/utils/my-tasks'
import DueBadge from '@/components/DueBadge.vue'
import TaskDrawer from '@/views/task/components/TaskDrawer.vue'

const router = useRouter()
const taskStore = useTaskStore()
const projectStore = useProjectStore()
const memberStore = useMemberStore()
const userStore = useUserStore()

const loading = ref(true)
const drawerVisible = ref(false)
const drawerTaskId = ref('')
const keyword = ref('')
const priorityFilter = ref('all')
const statusFilter = ref('open')

const me = computed(() => userStore.userInfo || {})

const projectMap = computed(() => {
    const map = new Map()
    for (const p of projectStore.allProjects) map.set(p.id, p)
    return map
})
const archivedIds = computed(() => projectStore.archivedIds)

// taskMap 是 projectId → 数组；归档项目的任务不算进「我的任务」
const allTasks = computed(() => {
    const out = []
    for (const [projectId, list] of Object.entries(taskStore.taskMap || {})) {
        if (archivedIds.value.has(projectId)) continue
        for (const t of list || []) {
            if (!t.deletedAt) out.push({ task: t, projectId })
        }
    }
    return out
})

// 页面保留已验收数据供状态筛选查看；默认展示由下面的 statusFilter = 'open' 控制
const myTasks = computed(() =>
    tasksAssignedToMe(allTasks.value, me.value, { includeAccepted: true })
)

const filteredTasks = computed(() => myTasks.value.filter((t) => {
    if (priorityFilter.value !== 'all' && t.priority !== priorityFilter.value) return false
    if (statusFilter.value === 'open') {
        if (t.status === 'accepted') return false
    } else if (statusFilter.value !== 'all' && t.status !== statusFilter.value) {
        return false
    }
    if (keyword.value.trim()) {
        const kw = keyword.value.trim().toLowerCase()
        if (!String(t.title || '').toLowerCase().includes(kw)) return false
    }
    return true
}))

// 截止日期升序，没有截止日期的排最后
const sortedTasks = computed(() => [...filteredTasks.value].sort((a, b) => {
    if (a.dueDate && b.dueDate) return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0
    if (a.dueDate) return -1
    if (b.dueDate) return 1
    return 0
}))

const overdueCount = computed(() => sortedTasks.value.filter(isTaskOverdue).length)
const projectTitle = (id) => projectMap.value.get(id)?.title || '未知项目'
const rowClassName = ({ row }) => (isTaskOverdue(row) ? 'my-row is-overdue' : 'my-row')

// 行点击打开任务详情抽屉；点在「看板定位」按钮上时不触发
const openTask = (row, column, event) => {
    if (event?.target?.closest?.('.locate-btn')) return
    drawerTaskId.value = row.id
    drawerVisible.value = true
}
// 跳到任务看板并选中该任务所属项目
const goBoard = (row) => router.push({ path: '/task/board', query: { projectId: row.projectId } })
// 跳到看板并带上 taskId，由看板页负责滚动定位到具体卡片
const locateOnBoard = (row) => router.push({
    path: '/task/board',
    query: { projectId: row.projectId, taskId: row.id }
})

// 首次进入：恢复登录用户后并行加载成员 / 项目 / 任务，单项失败不阻塞列表展示
onMounted(async () => {
    loading.value = true
    try {
        await userStore.restoreUserInfo()
        await Promise.all([
            memberStore.initMembers().catch(() => {}),
            projectStore.initProjects('all').catch(() => {}),
            taskStore.initAll().catch(() => {})
        ])
    } finally {
        loading.value = false
    }
})
</script>

<template>
    <div class="mine-page" :style="{ visibility: loading ? 'hidden' : 'visible' }">
        <header class="page-head">
            <div class="head-main">
                <h2>我的任务</h2>
                <p class="head-sub">默认只看未完成任务，已验收可在状态筛选里查看；按截止日期升序，越急越靠上。</p>
            </div>
            <div class="head-user">
                <span class="avatar">{{ (me.name || '?').trim().charAt(0) }}</span>
                <div class="user-meta">
                    <strong>{{ me.name || '未登录' }}</strong>
                    <span>{{ me.position || me.role }}</span>
                </div>
            </div>
        </header>

        <section class="toolbar">
            <el-input v-model="keyword" size="small" placeholder="搜索任务标题" clearable style="width: 220px">
                <template #prefix><el-icon><Search /></el-icon></template>
            </el-input>
            <el-select v-model="priorityFilter" size="small" style="width: 130px">
                <el-option label="全部优先级" value="all" />
                <el-option v-for="p in PRIORITY_ORDER" :key="p" :label="p" :value="p" />
            </el-select>
            <el-select v-model="statusFilter" size="small" style="width: 130px">
                <el-option label="未完成" value="open" />
                <el-option label="全部状态" value="all" />
                <el-option label="待办" value="todo" />
                <el-option label="进行中" value="doing" />
                <el-option label="待验收" value="done" />
                <el-option label="已验收" value="accepted" />
            </el-select>
            <span class="toolbar-count">
                {{ sortedTasks.length }} 条指派给我的任务
                <template v-if="overdueCount"> · 逾期 {{ overdueCount }}</template>
            </span>
        </section>

        <div v-loading="loading" class="list-wrap">
            <el-table :data="sortedTasks" style="width: 100%" :row-class-name="rowClassName"
                empty-text="没有指派给我的任务" @row-click="openTask">
                <el-table-column label="任务" min-width="280">
                    <template #default="{ row }">
                        <div class="task-cell">
                            <span class="task-name">{{ row.title }}</span>
                            <span v-if="row.blocked" class="mini-tag is-blocked">
                                <el-icon><WarningFilled /></el-icon>阻塞
                            </span>
                            <span v-if="isTaskOverdue(row)" class="mini-tag is-overdue">逾期</span>
                        </div>
                    </template>
                </el-table-column>
                <el-table-column label="项目" width="180">
                    <template #default="{ row }">
                        <span class="project-link" @click.stop="goBoard(row)">{{ projectTitle(row.projectId) }}</span>
                    </template>
                </el-table-column>
                <el-table-column label="状态" width="100">
                    <template #default="{ row }">
                        <span :class="['status-text', 'st-' + row.status]">
                            {{ TASK_STATUS_LABEL[row.status] || row.status }}
                        </span>
                    </template>
                </el-table-column>
                <el-table-column label="优先级" width="90">
                    <template #default="{ row }">
                        <span :class="['priority-text', 'p-' + row.priority]">{{ row.priority || '—' }}</span>
                    </template>
                </el-table-column>
                <el-table-column label="截止日期" width="160">
                    <template #default="{ row }">
                        <span v-if="row.dueDate" class="due-cell">
                            {{ row.dueDate }}
                            <DueBadge :due-date="row.dueDate" :status="row.status" />
                        </span>
                        <span v-else class="muted">未排期</span>
                    </template>
                </el-table-column>
                <el-table-column label="操作" width="118" fixed="right" align="center">
                    <template #default="{ row }">
                        <el-button link type="primary" size="small" class="locate-btn" @click.stop="locateOnBoard(row)">
                            <el-icon><Aim /></el-icon>
                            在看板定位
                        </el-button>
                    </template>
                </el-table-column>
            </el-table>
        </div>

        <TaskDrawer v-model="drawerVisible" :task-id="drawerTaskId" />
    </div>
</template>

<style scoped lang="scss">
.mine-page { padding: 24px 16px 16px; min-height: 100%; }

.page-head {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 18px;
    .head-main {
        h2 { margin: 0 0 6px; font-size: 20px; font-weight: 600; color: #1f2430; }
        .head-sub { margin: 0; font-size: 13px; color: #6b7280; line-height: 1.6; }
    }
    .head-user {
        display: flex; align-items: center; gap: 10px; padding: 8px 14px; background: #fff;
        border: 1px solid #e8eaef; border-radius: 12px;
        .avatar {
            display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px;
            border-radius: 50%; background: linear-gradient(135deg, #409eff, #6366f1); color: #fff; font-weight: 600;
        }
        .user-meta { display: flex; flex-direction: column; line-height: 1.3;
            strong { font-size: 13px; color: #1f2430; }
            span { font-size: 12px; color: #9ca3af; }
        }
    }
}

.toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px;
    .toolbar-count { font-size: 12px; color: #9ca3af; margin-left: auto; }
}

.list-wrap { background: #fff; border: 1px solid #e8eaef; border-radius: 12px; padding: 4px 4px 8px; }

.task-cell { display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
    .task-name { font-weight: 500; color: #1f2430; }
}
.mini-tag { display: inline-flex; align-items: center; gap: 3px; padding: 1px 7px; font-size: 11px; border-radius: 999px;
    &.is-blocked { color: #be123c; background: #fff1f2; }
    &.is-overdue { color: #b91c1c; background: #fee2e2; }
}
.project-link { color: #409eff; cursor: pointer; &:hover { text-decoration: underline; } }
.status-text { font-size: 12px;
    &.st-todo { color: #909399; } &.st-doing { color: #409eff; }
    &.st-done { color: #e6a23c; } &.st-accepted { color: #67c23a; }
}
.priority-text { font-size: 12px; font-weight: 500;
    &.p-高 { color: #f43f5e; } &.p-中 { color: #e6a23c; } &.p-低 { color: #909399; }
}
.due-cell { display: inline-flex; align-items: center; gap: 6px; }
.locate-btn { gap: 2px; .el-icon { font-size: 13px; } }
.muted { color: #9ca3af; font-style: italic; }

:deep(.my-row) { cursor: pointer; }
:deep(.my-row.is-overdue) {
    background: #fff7f7;
    td { color: #b91c1c; }
    .task-name { color: #b91c1c; }
}

@media (max-width: 720px) { .page-head { flex-direction: column; } }
</style>
