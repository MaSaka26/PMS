// src/views/task/composables/useTaskBoard.js
// 任务看板的数据加载、筛选、定位与弹窗状态，动作交给 useTaskBoardActions。
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useFieldStore } from '@/stores/fieldStore'
import { useMemberStore } from '@/stores/memberStore'
import { useProjectStore } from '@/stores/projectStore'
import { useTaskStore } from '@/stores/taskStore'
import { useMilestoneStore } from '@/stores/milestoneStore'
import { useUserStore } from '@/stores/userStore'
import {
    canDeleteTask,
    canEditTask,
    canReviewTask,
    isAdmin,
    isProjectMember
} from '@/utils/permissions'
import { PROJECT_STATUS_LABEL } from '@/constants/status'
import { useTaskBoardActions } from './useTaskBoardActions'

const COLUMN_DEFS = [
    { status: 'todo', label: '待办', hint: '新建或待启动的任务' },
    { status: 'doing', label: '进行中', hint: '已指派，正在执行' },
    { status: 'done', label: '待验收', hint: '执行人自认为完成' },
    { status: 'accepted', label: '已验收', hint: '已通过验收' }
]

/**
 * 任务看板的全部状态与动作。
 *
 * 页面只负责模板结构；数据加载、筛选、定位、弹窗和动作都收敛在这里。
 */
export function useTaskBoard() {
    const memberStore = useMemberStore()
    const projectStore = useProjectStore()
    const taskStore = useTaskStore()
    const milestoneStore = useMilestoneStore()
    const userStore = useUserStore()
    const fieldStore = useFieldStore()
    const route = useRoute()

    const loading = ref(true)
    const currentProjectId = ref('')

    const currentProject = computed(() => projectStore.getById(currentProjectId.value))
    const currentTasks = computed(() => taskStore.taskMap?.[currentProjectId.value] || [])
    const projectMilestones = computed(() => milestoneStore.ofProject(currentProjectId.value))

    const membersOfCurrentProject = computed(() => {
        if (!currentProject.value) return []
        return memberStore.memberList.filter((m) =>
            currentProject.value.members.includes(m.id)
        )
    })

    const canCreateTask = computed(() => {
        const user = userStore.userInfo
        if (!user) return false
        return isAdmin(user) || isProjectMember(user, currentProject.value)
    })

    const canReviewCurrentProject = computed(() =>
        canReviewTask(userStore.userInfo, currentProject.value)
    )

    const onlyBlocked = ref(false)
    const taskKeyword = ref('')
    const assigneeFilter = ref('all')

    const matchesFilter = (task) => {
        const kw = taskKeyword.value.trim().toLowerCase()
        if (kw && !(task.title || '').toLowerCase().includes(kw)) return false
        if (assigneeFilter.value === 'unassigned') return !task.assignee
        if (assigneeFilter.value !== 'all') return task.assignee === assigneeFilter.value
        return true
    }

    const grouped = computed(() => {
        const columns = {}
        for (const col of COLUMN_DEFS) columns[col.status] = []
        if (!currentProjectId.value) return columns
        const list = currentTasks.value.filter(matchesFilter)
        const filtered = onlyBlocked.value ? list.filter((t) => t.blocked) : list
        for (const t of filtered) {
            if (columns[t.status]) columns[t.status].push(t)
            else if (t.status !== 'canceled') columns.todo.push(t)
        }
        return columns
    })

    const canceledTasks = computed(() =>
        currentTasks.value.filter((t) => t.status === 'canceled' && matchesFilter(t))
    )

    watch(currentProjectId, () => {
        taskKeyword.value = ''
        assigneeFilter.value = 'all'
        onlyBlocked.value = false
    })
    const canceledOpen = ref(false)

    const highlightId = ref('')
    let highlightTimer = null

    const clearHighlight = () => {
        if (highlightTimer) {
            clearTimeout(highlightTimer)
            highlightTimer = null
        }
        highlightId.value = ''
    }

    const locateTask = async (taskId) => {
        if (!taskId) return
        taskKeyword.value = ''
        assigneeFilter.value = 'all'
        onlyBlocked.value = false
        if (canceledTasks.value.some((t) => t.id === taskId)) canceledOpen.value = true
        await nextTick()
        const el = document.getElementById(`task-card-${taskId}`)
        if (!el) return
        el.scrollIntoView({ block: 'center', behavior: 'smooth' })
        highlightId.value = taskId
        clearTimeout(highlightTimer)
        highlightTimer = setTimeout(() => { highlightId.value = '' }, 2600)
    }

    onBeforeUnmount(clearHighlight)

    const drawerVisible = ref(false)
    const drawerTaskId = ref('')

    const openTask = (task) => {
        drawerTaskId.value = task.id
        drawerVisible.value = true
    }

    const {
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
        removeTask
    } = useTaskBoardActions({
        currentProjectId,
        currentProject,
        canReviewCurrentProject,
        canceledOpen
    })

    const canEditTaskOf = (task) => canEditTask(userStore.userInfo, currentProject.value, task)
    const canDeleteTaskOf = () => canDeleteTask(userStore.userInfo, currentProject.value)

    const fetchProjects = async () => {
        await projectStore.initProjects()
        const fromQuery = String(route.query.projectId || '')
        if (fromQuery && projectStore.projectList.some((p) => p.id === fromQuery)) {
            currentProjectId.value = fromQuery
            return
        }
        if (projectStore.projectList.length && !currentProjectId.value) {
            const pinned = projectStore.projectList.find((p) => p.pinned)
            currentProjectId.value = (pinned || projectStore.projectList[0]).id
        }
    }

    const dialogVisible = ref(false)
    const editingTask = ref(null)

    const openCreate = () => {
        if (!currentProjectId.value) {
            ElMessage.warning('请先选择一个项目')
            return
        }
        if (!canCreateTask.value) {
            ElMessage.warning('只有项目成员或管理员可以创建任务')
            return
        }
        editingTask.value = null
        dialogVisible.value = true
    }

    const openEdit = (task) => {
        if (!canEditTask(userStore.userInfo, currentProject.value, task)) {
            ElMessage.warning('没有权限编辑该任务')
            return
        }
        editingTask.value = task
        dialogVisible.value = true
    }

    const submitForm = async (payload) => {
        try {
            if (editingTask.value) {
                await taskStore.updateTask(editingTask.value.id, payload, currentProjectId.value)
                ElMessage.success('任务已更新')
            } else {
                await taskStore.createTask({
                    ...payload,
                    projectId: currentProjectId.value,
                    createdBy: userStore.userInfo?.id || ''
                })
                ElMessage.success('任务已创建')
            }
            dialogVisible.value = false
            editingTask.value = null
        } catch (error) {
            ElMessage.error(error.message || '保存失败')
        }
    }

    onMounted(async () => {
        loading.value = true
        try {
            await userStore.restoreUserInfo()
            await Promise.all([
                memberStore.initMembers().catch(() => {}),
                fieldStore.initFields().catch(() => {}),
                fetchProjects(),
                taskStore.initAll(),
                milestoneStore.milestoneList()
            ])
            await locateTask(String(route.query.taskId || ''))
        } finally {
            loading.value = false
        }
    })

    watch(() => route.query.projectId, (id) => {
        const next = String(id || '')
        if (!next || next === currentProjectId.value) return
        if (!projectStore.projectList.some((p) => p.id === next)) return
        currentProjectId.value = next
        locateTask(String(route.query.taskId || ''))
    })

    watch(() => route.query.taskId, (id) => {
        if (id) locateTask(String(id))
    })

    return {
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
        locateTask,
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
    }
}
