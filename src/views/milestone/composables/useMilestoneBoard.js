// src/views/milestone/composables/useMilestoneBoard.js
// 里程碑看板的数据、时间轴计算、筛选与增删改动作，页面只保留模板结构。
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useMilestoneStore } from '@/stores/milestoneStore'
import { useProjectStore } from '@/stores/projectStore'
import { useTaskStore } from '@/stores/taskStore'
import { useMemberStore } from '@/stores/memberStore'
import { useUserStore } from '@/stores/userStore'
import { canManageProject } from '@/utils/permissions'
import { todayLocal } from '@/utils/date'
import { diffDays } from '@/utils/due'
import { TASK_STATUS_LABEL } from '@/constants/status'

const COL_W = 56
const STATUS_COLOR = {
    todo: '#909399',
    doing: '#409eff',
    done: '#e6a23c',
    accepted: '#67c23a',
    canceled: '#c0c4cc'
}

/**
 * 里程碑看板的全部状态与动作。
 *
 * 时间轴按计划工期铺开；筛选只隐藏内容，不改变坐标轴范围。
 */
export function useMilestoneBoard() {
    const milestoneStore = useMilestoneStore()
    const projectStore = useProjectStore()
    const taskStore = useTaskStore()
    const memberStore = useMemberStore()
    const userStore = useUserStore()
    const router = useRouter()
    const route = useRoute()

    const loading = ref(true)
    const projectId = ref('')
    const keyword = ref('')
    const statusFilter = ref('all')
    const selected = ref(null)
    const childrenVisible = ref(false)
    const formVisible = ref(false)
    const editingMilestone = ref(null)

    const projects = computed(() => projectStore.allProjects || [])
    const canManage = computed(() =>
        canManageProject(userStore.userInfo, projectStore.getById(projectId.value))
    )

    const all = computed(() => (projectId.value ? milestoneStore.ofProject(projectId.value) : [])
        .filter((m) => !m.deletedAt))

    const lanes = computed(() => [...all.value]
        .sort((a, b) => (a.startDate || a.dueDate || '9999').localeCompare(b.startDate || b.dueDate || '9999')))

    const isMatched = (m) => (statusFilter.value === 'all' || m.status === statusFilter.value)
        && (!keyword.value.trim() || (m.title + ' ' + (m.desc || '')).toLowerCase().includes(keyword.value.toLowerCase()))

    const matchedCount = computed(() => lanes.value.filter(isMatched).length)

    const dateAdd = (dateStr, days) => {
        const d = new Date(dateStr + 'T00:00:00')
        d.setDate(d.getDate() + days)
        const pad = (n) => String(n).padStart(2, '0')
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
    }
    const diffDate = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000)
    const planEnd = (m) => dateAdd(m.startDate || m.dueDate, Math.max(1, Number(m.duration) || 1) - 1)

    const today = computed(() => todayLocal())
    const timeline = computed(() => {
        const list = all.value
        const dates = []
        for (const m of list) {
            if (m.startDate) dates.push(m.startDate)
            if (m.dueDate) dates.push(m.dueDate)
            if (m.startDate) dates.push(planEnd(m))
            if (m.commitment?.dueDate) dates.push(m.commitment.dueDate)
        }
        dates.sort()
        if (!dates.length) return { days: [], start: '', todayIndex: -1 }
        let start = dates[0]
        let end = dates[dates.length - 1]
        if (diffDate(start, end) < 13) end = dateAdd(start, 13)
        if (diffDate(start, end) > 89) end = dateAdd(start, 89)
        if (today.value < start) start = today.value
        if (today.value > end) end = today.value
        const days = []
        for (let d = start; d <= end; d = dateAdd(d, 1)) {
            const wd = new Date(d + 'T00:00:00').getDay()
            days.push({
                date: d,
                label: d.slice(5),
                weekday: ['日', '一', '二', '三', '四', '五', '六'][wd],
                isToday: d === today.value
            })
        }
        return { days, start, todayIndex: days.findIndex((x) => x.isToday) }
    })

    const dayIndex = (date) => date ? timeline.value.days.findIndex((d) => d.date === date) : -1

    const barStyle = (m) => {
        const from = dayIndex(m.startDate || m.dueDate)
        if (from < 0) return { display: 'none' }
        let to = from + Math.max(1, Number(m.duration) || 1) - 1
        const actual = dayIndex(m.dueDate)
        if (actual > to) to = actual
        if (to >= timeline.value.days.length) to = timeline.value.days.length - 1
        return {
            left: (from * COL_W + 8) + 'px',
            width: ((to - from + 1) * COL_W - 16) + 'px',
            background: STATUS_COLOR[m.status] || STATUS_COLOR.todo
        }
    }

    const deadlineLeft = (m) => {
        const i = dayIndex(m.commitment?.dueDate || m.dueDate)
        return i < 0 ? '-9999px' : ((i + 0.5) * COL_W) + 'px'
    }

    const taskCount = (m) => (taskStore.taskMap?.[m.projectId] || [])
        .filter((t) => t.milestoneId === m.id && !t.deletedAt).length
    const doneCount = (m) => (taskStore.taskMap?.[m.projectId] || [])
        .filter((t) => t.milestoneId === m.id && !t.deletedAt && t.status === 'accepted').length
    const projectName = (id) => projectStore.getById(id)?.title || id
    const ownerName = (id) => memberStore.memberName(id)

    const isOverdue = (m) => {
        if (!m || m.status === 'canceled') return false
        const committed = m.commitment?.dueDate || m.dueDate
        if (!committed) return false
        if (m.status === 'accepted') {
            const actual = m.dueDate || committed
            return actual > committed
        }
        return diffDays(committed, new Date()) < 0
    }

    const draggingChildren = computed(() => {
        const m = selected.value
        if (!m) return []
        return (taskStore.taskMap?.[m.projectId] || [])
            .filter((t) => t.milestoneId === m.id && !t.deletedAt)
            .map((t) => {
                const days = t.dueDate ? diffDays(t.dueDate, new Date()) : null
                return { ...t, days, dragging: t.status !== 'accepted' || (days !== null && days < 0) }
            })
            .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'))
    })

    const openDetail = async (m) => {
        selected.value = m
        childrenVisible.value = true
        await milestoneStore.openDetail(m.id)
    }

    const locateTask = (t) => {
        childrenVisible.value = false
        router.push({ path: '/task/board', query: { projectId: t.projectId, taskId: t.id } })
    }

    const closeDetail = () => {
        childrenVisible.value = false
        selected.value = null
    }

    const openCreate = () => {
        if (!projectId.value) {
            ElMessage.warning('请先选择项目')
            return
        }
        editingMilestone.value = null
        formVisible.value = true
    }

    const openEdit = (m) => {
        editingMilestone.value = m
        formVisible.value = true
    }

    const submitMilestone = async (form) => {
        if (editingMilestone.value) {
            await milestoneStore.editMilestone(editingMilestone.value.id, form)
            ElMessage.success('里程碑已更新')
        } else {
            await milestoneStore.addMilestone({ ...form, projectId: projectId.value })
            ElMessage.success('里程碑已创建')
        }
        formVisible.value = false
        if (editingMilestone.value && selected.value?.id === editingMilestone.value.id) {
            selected.value = milestoneStore.milestoneMap[editingMilestone.value.id] || selected.value
        }
        editingMilestone.value = null
    }

    const removeMilestone = async (m) => {
        try {
            await ElMessageBox.confirm('确定删除「' + m.title + '」吗？子任务会保留，仅解除关联。', '删除里程碑', { type: 'warning' })
            await milestoneStore.removeMilestone(m.id)
            if (selected.value?.id === m.id) closeDetail()
            ElMessage.success('已删除')
        } catch (e) {
            if (e !== 'cancel' && e?.message) ElMessage.error(String(e.message))
        }
    }

    watch(projectId, () => { closeDetail() })

    const ensureProject = () => {
        if (!projects.value.length) return
        if (!projects.value.some((p) => p.id === projectId.value)) projectId.value = projects.value[0].id
    }

    const applyRouteProject = () => {
        const fromQuery = String(route.query.projectId || '')
        if (fromQuery && projects.value.some((p) => p.id === fromQuery)) projectId.value = fromQuery
        else if (fromQuery) projectId.value = ''
        ensureProject()
    }
    applyRouteProject()
    watch(() => route.query.projectId, applyRouteProject)
    watch(projects, ensureProject)
    watch(projectId, (id) => {
        if (!id) return
        const current = String(route.query.projectId || '')
        if (id === current) return
        router.replace({ query: { ...route.query, projectId: id } })
    })

    onMounted(async () => {
        loading.value = true
        await Promise.all([
            userStore.restoreUserInfo(),
            memberStore.initMembers(),
            projectStore.initProjects('all'),
            taskStore.initAll(),
            milestoneStore.milestoneList()
        ])
        ensureProject()
        loading.value = false
    })

    return {
        loading,
        projectId,
        keyword,
        statusFilter,
        selected,
        childrenVisible,
        formVisible,
        editingMilestone,
        projects,
        canManage,
        all,
        lanes,
        isMatched,
        matchedCount,
        timeline,
        COL_W,
        STATUS_COLOR,
        TASK_STATUS_LABEL,
        planEnd,
        barStyle,
        deadlineLeft,
        taskCount,
        doneCount,
        projectName,
        ownerName,
        isOverdue,
        draggingChildren,
        openDetail,
        locateTask,
        closeDetail,
        openCreate,
        openEdit,
        submitMilestone,
        removeMilestone,
        memberStore
    }
}
