/**
 * src/views/task/mine.vue
 * 我的任务：逾期告警条 + 四张轻重缓急卡（第一道筛选）+ 归属 tab（第二道，正交），跨项目只读聚合。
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
import { isTaskOverdue, buildMyTaskBuckets } from '@/utils/my-tasks'
import { getDueLevel } from '@/utils/due'
import { isAdmin as isAdminUser, canManageProject } from '@/utils/permissions'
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

// 归属维度：全部 + 本人该做的三类事务（我负责/待我验收/我建的待认领）
// 「逾期」是这三类里过截止日的子集，不是全局逾期；管理员管别人的任务不进收件箱
const SCOPES = [
    { value: 'all', label: '全部', hint: '本人该做的三类事务合起来看' },
    { value: 'mine', label: '我负责的', hint: '指派给我、还没验收完的任务' },
    { value: 'review', label: '待我验收', hint: '别人提交了、等我点头的' },
    { value: 'created', label: '我建的待认领', hint: '我创建但还没人接的' }
]
// 第一道筛选：轻重缓急。用 getDueLevel 的现成分级，不另设阈值
const URGENCIES = [
    { value: 'all', label: '全部事项', hint: '不按紧急度筛，看当前归属下的所有任务' },
    { value: 'now', label: '立即处理', hint: '已逾期或 0~2 天内到期（红）' },
    { value: 'plan', label: '计划安排', hint: '3~4 天内到期（黄）' },
    { value: 'later', label: '有空再做', hint: '5 天以上或无截止日期（绿/灰）' }
]
const scope = ref('all')
const urgency = ref('all')
const keyword = ref('')
const priorityFilter = ref('all')
const statusFilter = ref('all')
const showDone = ref(true)

const me = computed(() => userStore.userInfo || {})
const isAdmin = computed(() => isAdminUser(me.value))

const projectMap = computed(() => {
    const map = new Map()
    for (const p of projectStore.projectList) map.set(p.id, p)
    return map
})
const archivedIds = computed(() => {
    const set = new Set()
    for (const p of projectStore.projectList) {
        if (p.status === 'archived') set.add(p.id)
    }
    return set
})

// 全量任务拍平：taskMap 是 projectId → 数组
const allTasks = computed(() => {
    const out = []
    for (const [projectId, list] of Object.entries(taskStore.taskMap || {})) {
        for (const t of list || []) {
            if (t.deletedAt) continue
            if (archivedIds.value.has(projectId)) continue
            out.push({ ...t, projectId })
        }
    }
    return out
})

const isOverdue = isTaskOverdue

// 本人该做的三类事务走共享口径（侧栏徽标用的是同一份逻辑）
const buckets = computed(() => buildMyTaskBuckets(
    allTasks.value.map((t) => ({ task: t, projectId: t.projectId })),
    { me: me.value, getProject: (id) => projectMap.value.get(id) }
))

// 统计卡绑定的是全量 buckets，不受当前筛选影响，否则数字会跟着筛选乱跳
const summary = computed(() => {
    const { mine, review, created } = buckets.value
    return {
        all: buckets.value.all.length,
        mine: mine.length,
        doing: mine.filter((t) => t.status === 'doing').length,
        review: review.length,
        created: created.length,
        overdue: buckets.value.overdue.length,
        now: buckets.value.all.filter((t) => ['overdue', 'urgent'].includes(getDueLevel(t.dueDate, t.status)?.level)).length,
        plan: buckets.value.all.filter((t) => getDueLevel(t.dueDate, t.status)?.level === 'soon').length,
        later: buckets.value.all.filter((t) => !['overdue', 'urgent', 'soon'].includes(getDueLevel(t.dueDate, t.status)?.level)).length
    }
})

const urgencyOf = (t) => {
    const level = getDueLevel(t.dueDate, t.status)?.level
    if (level === 'overdue' || level === 'urgent') return 'now'
    if (level === 'soon') return 'plan'
    return 'later'
}
const scopedTasks = computed(() => {
    const list = overdueView.value ? buckets.value.overdue : (buckets.value[scope.value] || [])
    return list.filter((t) => {
        if (urgency.value !== 'all' && urgencyOf(t) !== urgency.value) return false
        if (priorityFilter.value !== 'all' && t.priority !== priorityFilter.value) return false
        if (statusFilter.value !== 'all' && t.status !== statusFilter.value) return false
        if (!showDone.value && (t.status === 'done' || t.status === 'accepted')) return false
        if (keyword.value.trim()) {
            const kw = keyword.value.trim().toLowerCase()
            const title = String(t.title || '').toLowerCase()
            if (!title.includes(kw)) return false
        }
        return true
    })
})

// 默认按截止日期升序，没有截止日期的排最后（不参与「先做哪个」的排序）
const sortedTasks = computed(() => {
    return [...scopedTasks.value].sort((a, b) => {
        if (a.dueDate && b.dueDate) return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0
        if (a.dueDate) return -1
        if (b.dueDate) return 1
        return 0
    })
})

const overdueCount = computed(() => sortedTasks.value.filter(isOverdue).length)

const projectTitle = (id) => projectMap.value.get(id)?.title || '未知项目'
const memberName = (id) => memberStore.memberName(id)
const isPMOf = (t) => canManageProject(me.value, projectMap.value.get(t.projectId))

const rowClassName = ({ row }) => (isOverdue(row) ? 'my-row is-overdue' : 'my-row')

const openTask = (row, column, event) => {
    // 「在看板定位」是行内按钮，点它不该再顺手弹抽屉
    // （el-table 的 row-click 由 tr 上的监听触发，@click.stop 拦不住它）
    if (event?.target?.closest?.('.locate-btn')) return
    drawerTaskId.value = row.id
    drawerVisible.value = true
}
const goBoard = (row) => {
    router.push({ path: '/task/board', query: { projectId: row.projectId } })
}

// 跳到任务看板并定位到这张卡片：项目 + 任务 id 一起带过去
const locateOnBoard = (row) => {
    router.push({
        path: '/task/board',
        query: { projectId: row.projectId, taskId: row.id }
    })
}

const overdueView = ref(false) // 告警条进入的「逾期视图」：只看三类事务里真正逾期的任务
const scopeHint = computed(() => SCOPES.find((s) => s.value === scope.value)?.hint || '')
// 「全部」视图下五张卡全部高亮，表示当前展示的是它们的并集
const cardActive = (key) => scope.value === 'all' || scope.value === key
const urgencyActive = (key) => urgency.value === 'all' || urgency.value === key
const showOverdueView = () => { overdueView.value = true; scope.value = 'all'; urgency.value = 'all' }
const leaveOverdueView = () => { overdueView.value = false }
const onScopeChange = (v) => { overdueView.value = false; scope.value = v }
const onUrgencyChange = (v) => { overdueView.value = false; urgency.value = v }

onMounted(async () => {
    loading.value = true
    try {
        await userStore.restoreUserInfo()
        await Promise.all([
            memberStore.initMembers().catch(() => {}),
            projectStore.initProjects().catch(() => {}),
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
                <p class="head-sub">
                    看板回答「这个项目走到哪了」，这一页回答「我今天该干什么」。
                    按截止日期升序排，越急越靠上。
                </p>
            </div>
            <div class="head-user">
                <span class="avatar">{{ (me.name || '?').trim().charAt(0) }}</span>
                <div class="user-meta">
                    <strong>{{ me.name || '未登录' }}</strong>
                    <span>{{ me.position || me.role }}</span>
                </div>
            </div>
        </header>

        <!-- 逾期告警条：独立于筛选，醒目提醒；点击直达逾期视图 -->
        <button v-if="summary.overdue" type="button" class="overdue-alert" @click="showOverdueView">
            <el-icon><WarningFilled /></el-icon>
            <strong>{{ summary.overdue }} 条已逾期</strong>
            <span>立即查看 →</span>
        </button>

        <!-- 第一道筛选：轻重缓急（getDueLevel 分级） -->
        <section class="scope-cards">
            <button type="button" class="scope-card tone-all" :class="{ active: urgencyActive('all') }"
                @click="onUrgencyChange('all')">
                <span class="sc-label">全部事项</span>
                <span class="sc-value">{{ summary.all }}</span>
                <span class="sc-foot">不按紧急度筛</span>
            </button>
            <button type="button" class="scope-card tone-now" :class="{ active: urgencyActive('now') }"
                @click="onUrgencyChange('now')">
                <span class="sc-label">立即处理</span>
                <span class="sc-value">{{ summary.now }}</span>
                <span class="sc-foot">逾期 / 0~2 天内到期</span>
            </button>
            <button type="button" class="scope-card tone-plan" :class="{ active: urgencyActive('plan') }"
                @click="onUrgencyChange('plan')">
                <span class="sc-label">计划安排</span>
                <span class="sc-value">{{ summary.plan }}</span>
                <span class="sc-foot">3~4 天内到期</span>
            </button>
            <button type="button" class="scope-card tone-later" :class="{ active: urgencyActive('later') }"
                @click="onUrgencyChange('later')">
                <span class="sc-label">有空再做</span>
                <span class="sc-value">{{ summary.later }}</span>
                <span class="sc-foot">5 天以上 / 无截止日期</span>
            </button>
        </section>

        <!-- 工具条 -->
        <section class="toolbar">
            <el-radio-group :model-value="scope" size="small" @update:model-value="onScopeChange">
                <el-radio-button v-for="s in SCOPES" :key="s.value" :value="s.value">{{ s.label }}
                </el-radio-button>
            </el-radio-group>
            <el-input v-model="keyword" size="small" placeholder="搜索任务标题" clearable style="width: 200px">
                <template #prefix>
                    <el-icon><Search /></el-icon>
                </template>
            </el-input>
            <el-select v-model="priorityFilter" size="small" style="width: 120px">
                <el-option label="全部优先级" value="all" />
                <el-option v-for="p in PRIORITY_ORDER" :key="p" :label="p" :value="p" />
            </el-select>
            <el-select v-model="statusFilter" size="small" style="width: 130px">
                <el-option label="全部状态" value="all" />
                <el-option label="待办" value="todo" />
                <el-option label="进行中" value="doing" />
                <el-option label="待验收" value="done" />
                <el-option label="已验收" value="accepted" />
            </el-select>
            <el-checkbox v-model="showDone" size="small">显示已完成</el-checkbox>
            <span class="toolbar-count">
                {{ sortedTasks.length }} 条
                <template v-if="overdueCount">· 逾期 {{ overdueCount }}</template>
            </span>
        </section>

        <p class="scope-hint">
            <template v-if="overdueView">逾期视图 · 三类事务里已过截止日的任务 <el-button link type="primary" size="small" @click="leaveOverdueView">返回全部</el-button></template>
            <template v-else>{{ scopeHint }} · {{ URGENCIES.find((u) => u.value === urgency)?.hint }}</template>
        </p>

        <!-- 列表 -->
        <div v-loading="loading" class="list-wrap">
            <el-table :data="sortedTasks" style="width: 100%" :row-class-name="rowClassName"
                empty-text="这一类暂时没有事，换个分类看看" @row-click="openTask">
                <el-table-column label="任务" min-width="260">
                    <template #default="{ row }">
                        <div class="task-cell">
                            <span class="task-name">{{ row.title }}</span>
                            <span v-if="row.blocked" class="mini-tag is-blocked">
                                <el-icon><WarningFilled /></el-icon>阻塞
                            </span>
                            <span v-if="isOverdue(row)" class="mini-tag is-overdue">逾期</span>
                            <span v-if="isPMOf(row)" class="mini-tag is-pm">我负责这个项目</span>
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
                        <span class="status-text" :class="`st-${row.status}`">
                            {{ TASK_STATUS_LABEL[row.status] || row.status }}
                        </span>
                    </template>
                </el-table-column>
                <el-table-column label="优先级" width="90">
                    <template #default="{ row }">
                        <span class="priority-text" :class="`p-${row.priority}`">{{ row.priority || '—' }}</span>
                    </template>
                </el-table-column>
                <el-table-column label="负责人" width="120">
                    <template #default="{ row }">
                        <span v-if="row.assignee">{{ memberName(row.assignee) }}</span>
                        <span v-else class="muted">待认领</span>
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
                <!-- 固定在最右侧：横向滚动时始终可见 -->
                <el-table-column label="操作" width="118" fixed="right" align="center">
                    <template #default="{ row }">
                        <el-button link type="primary" size="small" class="locate-btn"
                            @click.stop="locateOnBoard(row)">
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
.mine-page {
    padding: 24px 16px 16px 16px;
    min-height: 100%;
}

.page-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 18px;

    .head-main {
        h2 {
            margin: 0 0 6px 0;
            font-size: 20px;
            font-weight: 600;
            color: #1f2430;
        }

        .head-sub {
            margin: 0;
            font-size: 13px;
            color: #6b7280;
            max-width: 720px;
            line-height: 1.6;
        }
    }

    .head-user {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 8px 14px;
        background: #fff;
        border: 1px solid #e8eaef;
        border-radius: 12px;

        .avatar {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 34px;
            height: 34px;
            border-radius: 50%;
            background: linear-gradient(135deg, #409eff, #6366f1);
            color: #fff;
            font-weight: 600;
        }

        .user-meta {
            display: flex;
            flex-direction: column;
            line-height: 1.3;

            strong {
                font-size: 13px;
                color: #1f2430;
            }

            span {
                font-size: 12px;
                color: #9ca3af;
            }
        }
    }
}

.overdue-alert {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 10px 16px;
    margin-bottom: 14px;
    border: 1px solid #fecaca;
    border-left: 4px solid #f56c6c;
    border-radius: 10px;
    background: linear-gradient(90deg, #fff1f0, #fff);
    color: #b91c1c;
    font-size: 13px;
    cursor: pointer;
    text-align: left;

    .el-icon { font-size: 18px; }
    strong { font-size: 14px; }
    span:last-child { margin-left: auto; color: #f56c6c; }
    &:hover { background: #ffeceb; }
}

.scope-cards {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
    margin-bottom: 16px;

    .scope-card {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 14px 16px;
        text-align: left;
        background: #fff;
        border: 1px solid #e8eaef;
        border-radius: 12px;
        cursor: pointer;
        font-family: inherit;
        transition: border-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;

        &:hover {
            transform: translateY(-2px);
            box-shadow: 0 8px 18px -10px rgba(16, 24, 40, 0.3);
        }

        &.active {
            border-color: #409eff;
            box-shadow: 0 0 0 2px rgba(64, 158, 255, 0.12);
        }

        .sc-label {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            font-size: 12px;
            color: #6b7280;
        }

        .sc-value {
            font-size: 22px;
            font-weight: 700;
            line-height: 1.2;
            color: #1f2430;
        }

        .sc-foot {
            font-size: 11px;
            color: #9ca3af;
        }

        &.tone-now .sc-value { color: #f56c6c; }
        &.tone-now.active { border-color: #fca5a5; box-shadow: 0 0 0 2px rgba(245, 108, 108, 0.12); }
        &.tone-plan { border-color: #f5d9a8; }
        &.tone-plan .sc-value { color: #e6a23c; }
        &.tone-plan.active { border-color: #e6a23c; box-shadow: 0 0 0 2px rgba(230, 162, 60, 0.12); }
        &.tone-later { border-color: #b7e4c7; }
        &.tone-later .sc-value { color: #67c23a; }
        &.tone-later.active { border-color: #67c23a; box-shadow: 0 0 0 2px rgba(103, 194, 58, 0.12); }
        &.tone-all .sc-value { color: #409eff; }
    }
}

.toolbar {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 6px;

    .toolbar-count {
        font-size: 12px;
        color: #9ca3af;
    }
}

.scope-hint {
    margin: 0 0 10px 0;
    font-size: 12px;
    color: #9ca3af;
}

.list-wrap {
    background: #fff;
    border: 1px solid #e8eaef;
    border-radius: 12px;
    padding: 4px 4px 8px 4px;
}

.task-cell {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;

    .task-name {
        font-weight: 500;
        color: #1f2430;
    }
}

.mini-tag {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1px 7px;
    font-size: 11px;
    border-radius: 999px;

    &.is-blocked {
        color: #be123c;
        background: #fff1f2;
    }

    &.is-overdue {
        color: #b91c1c;
        background: #fee2e2;
    }

    &.is-pm {
        color: #4f46e5;
        background: #eef2ff;
    }
}

.project-link {
    color: #409eff;
    cursor: pointer;

    &:hover {
        text-decoration: underline;
    }
}

.status-text {
    font-size: 12px;

    &.st-todo { color: #909399; }
    &.st-doing { color: #409eff; }
    &.st-done { color: #e6a23c; }
    &.st-accepted { color: #67c23a; }
}

.priority-text {
    font-size: 12px;
    font-weight: 500;

    &.p-高 { color: #f43f5e; }
    &.p-中 { color: #e6a23c; }
    &.p-低 { color: #909399; }
}

.due-cell {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.locate-btn {
    gap: 2px;

    .el-icon {
        font-size: 13px;
    }
}

.muted {
    color: #9ca3af;
    font-style: italic;
}

:deep(.my-row) {
    cursor: pointer;
}

:deep(.my-row.is-overdue) {
    background: #fff7f7;

    td {
        color: #b91c1c;
    }

    .task-name {
        color: #b91c1c;
    }
}

@media (max-width: 1100px) {
    .scope-cards {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}

@media (max-width: 720px) {
    .scope-cards {
        grid-template-columns: 1fr;
    }

    .page-head {
        flex-direction: column;
    }
}
</style>