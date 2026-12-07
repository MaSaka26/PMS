// src/views/project/composables/useProjectDetail.js
// 项目详情的数据加载、tab 状态、筛选与项目动作，页面只保留组件编排。
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
    closeProject,
    getProjectDetail,
    reopenProject,
    updateProject
} from '@/api/project'
import { useFieldStore } from '@/stores/fieldStore'
import { useTaskStore } from '@/stores/taskStore'
import { useMilestoneStore } from '@/stores/milestoneStore'
import { useMemberStore } from '@/stores/memberStore'
import { useTemplateStore } from '@/stores/templateStore'
import { useUserStore } from '@/stores/userStore'
import { PROJECT_STATUS_LABEL } from '@/constants/status'
import { canManageProject } from '@/utils/permissions'
import { todayLocal } from '@/utils/date'
import { ROLE } from '@/constants/user'
import { buildTemplateDraft } from './buildTemplateDraft'

/**
 * 项目详情页的全部状态与动作。
 *
 * 任务 / 里程碑 / 成员三个 tab 的数据都来自 store，这里负责加载、筛选和项目级操作。
 */
export function useProjectDetail() {
    const route = useRoute()
    const router = useRouter()
    const taskStore = useTaskStore()
    const milestoneStore = useMilestoneStore()
    const memberStore = useMemberStore()
    const userStore = useUserStore()
    const fieldStore = useFieldStore()
    const templateStore = useTemplateStore()

    const projectId = computed(() => String(route.params.id || ''))
    const project = ref(null)
    const loading = ref(true)
    const forbidden = ref(false)
    const tab = ref('tasks')

    const tasks = computed(() => taskStore.taskMap?.[projectId.value] || [])
    const statusFilter = ref('all')
    const assigneeFilter = ref('all')
    const onlyBlocked = ref(false)
    const onlyOverdue = ref(false)

    const drawerVisible = ref(false)
    const drawerTaskId = ref('')

    const projectExtraRows = computed(() => {
        const extra = project.value?.extra || {}
        return fieldStore.fieldList
            .filter((f) => f.targetType === 'project')
            .filter((f) => extra[f.id] !== undefined && extra[f.id] !== '')
            .map((f) => ({
                id: f.id,
                label: f.label,
                enabled: f.enabled,
                value: Array.isArray(extra[f.id]) ? extra[f.id].join('、') : String(extra[f.id])
            }))
    })

    const isArchived = computed(() => project.value?.status === 'archived')
    const canManage = computed(() => canManageProject(userStore.userInfo, project.value))

    const memberName = (id) => memberStore.memberName(id)
    const initial = (id) => (memberName(id) || '?').trim().charAt(0).toUpperCase()

    const projectIcon = computed(() => project.value?.icon || 'Folder')
    const priorityClass = computed(() => {
        const map = { 高: 'is-high', 中: 'is-medium', 低: 'is-low' }
        return map[project.value?.priority] || 'is-medium'
    })
    const statusText = computed(() => PROJECT_STATUS_LABEL[project.value?.status] || project.value?.status || '')

    const todayStr = todayLocal()
    const milestones = computed(() => milestoneStore.ofProject(projectId.value))

    const memberRows = computed(() => {
        if (!project.value) return []
        const counts = new Map()
        for (const t of tasks.value) {
            if (t.assignee) counts.set(t.assignee, (counts.get(t.assignee) || 0) + 1)
        }
        return (project.value.members || []).map((id) => ({
            id,
            name: memberName(id),
            initial: initial(id),
            isPM: project.value.PM === id,
            count: counts.get(id) || 0
        }))
    })

    /**
     * 拉取项目详情并写入 project。
     *
     * 「无权」类错误不弹提示，改为置 forbidden 让页面显示无权限空态；其它错误照常提示。
     */
    const loadProject = async () => {
        loading.value = true
        forbidden.value = false
        try {
            project.value = await getProjectDetail(projectId.value)
        } catch (error) {
            if (String(error.message || '').includes('无权')) {
                forbidden.value = true
            } else {
                ElMessage.error(error.message || '项目加载失败')
            }
            project.value = null
        } finally {
            loading.value = false
        }
    }

    /**
     * 并行刷新当前项目的任务与里程碑数据。
     *
     * 指标卡、任务表和里程碑 tab 都直接读 store，这里只负责把两份数据拉齐。
     */
    const loadTasks = async () => {
        try {
            await Promise.all([
                taskStore.refreshProject(projectId.value),
                milestoneStore.refreshProject(projectId.value)
            ])
        } catch (error) {
            ElMessage.error(error.message || '任务加载失败')
        }
    }

    const reloadAll = async () => {
        await loadProject()
        if (forbidden.value) return
        await loadTasks()
    }

    onMounted(async () => {
        memberStore.initMembers()
        fieldStore.initFields().catch(() => {})
        await userStore.restoreUserInfo()
        await reloadAll()
    })

    const parentPath = '/project/board'
    const parentLabel = '项目看板'

    const goBack = () => router.push(parentPath)
    const openBoard = () => router.push({ path: '/task/board', query: { projectId: projectId.value } })
    const openMilestoneBoard = () => router.push({
        path: '/milestone/board',
        query: { projectId: projectId.value }
    })

    const pmLockedTo = computed(() =>
        userStore.userInfo?.role === ROLE.PM ? userStore.userInfo.id : ''
    )
    const editVisible = ref(false)

    const openEditProject = () => {
        if (!canManage.value) {
            ElMessage.warning('只有项目负责人或管理员可以编辑项目')
            return
        }
        editVisible.value = true
    }

    /**
     * 提交项目编辑，成功后关闭弹窗并整页刷新（项目信息与权限都由详情接口重算）。
     */
    const submitProjectEdit = async (payload) => {
        try {
            await updateProject(projectId.value, payload)
            ElMessage.success('项目已更新')
            editVisible.value = false
            await reloadAll()
        } catch (error) {
            ElMessage.error(error.message || '保存失败')
        }
    }

    const templateFormVisible = ref(false)
    const templateDraft = ref(null)

    const openSaveAsTemplate = () => {
        if (!project.value) return
        const draft = buildTemplateDraft({
            project: project.value,
            tasks: tasks.value,
            enabledProjectFields: fieldStore.enabledProjectFields
        })
        if (!draft) {
            ElMessage.warning('项目还没有任务，无法生成模板')
            return
        }
        templateDraft.value = draft
        templateFormVisible.value = true
    }

    const submitTemplateDraft = async (payload) => {
        try {
            await templateStore.createTemplate(payload)
            ElMessage.success('模板已创建，可在「项目模板」中查看')
            templateFormVisible.value = false
            templateDraft.value = null
        } catch (error) {
            ElMessage.error(error.message || '模板创建失败')
        }
    }

    const openTask = (row) => {
        drawerTaskId.value = row.id
        drawerVisible.value = true
    }

    const resetTaskFilters = () => {
        statusFilter.value = 'all'
        assigneeFilter.value = 'all'
        onlyBlocked.value = false
        onlyOverdue.value = false
    }

    watch(projectId, () => {
        tab.value = 'tasks'
        resetTaskFilters()
        drawerVisible.value = false
        reloadAll()
    })

    const closeHandler = async () => {
        try {
            await ElMessageBox.confirm(
                `关闭「${project.value.title}」后，项目会进入「项目归档」，所有任务变为只读，历史与时间线完整保留。`,
                '关闭项目',
                { type: 'warning', confirmButtonText: '关闭并归档', cancelButtonText: '取消' }
            )
        } catch {
            return
        }
        try {
            await closeProject(projectId.value)
            ElMessage.success('项目已关闭并归档')
            await reloadAll()
        } catch (error) {
            ElMessage.error(error.message || '关闭项目失败')
        }
    }

    const reopenHandler = async () => {
        try {
            await ElMessageBox.confirm(
                `撤销归档后，「${project.value.title}」会恢复为执行中并重新可编辑。\n\n已删除的任务不会被自动恢复。`,
                '撤销归档',
                { type: 'warning', confirmButtonText: '撤销归档', cancelButtonText: '取消' }
            )
        } catch {
            return
        }
        try {
            await reopenProject(projectId.value)
            ElMessage.success('项目已撤销归档')
            await reloadAll()
        } catch (error) {
            ElMessage.error(error.message || '撤销归档失败')
        }
    }

    return {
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
    }
}
