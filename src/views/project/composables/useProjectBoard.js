// src/views/project/composables/useProjectBoard.js
// 项目看板的数据、筛选、分页与项目动作，页面只保留组件编排。
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
    closeProject,
    createProject,
    deleteProject,
    getProjectList,
    moveProject,
    pinProject,
    reopenProject,
    updateProject
} from '@/api/project'
import { useMemberStore } from '@/stores/memberStore'
import { useTaskStore } from '@/stores/taskStore'
import { useUserStore } from '@/stores/userStore'
import { canCreateProject, canManageProject } from '@/utils/permissions'
import { ROLE } from '@/constants/user'

/**
 * 项目看板的全部状态与动作。
 *
 * 页面只负责模板结构；列表加载、分页、置顶、归档、编辑、删除都收敛在这里。
 */
export function useProjectBoard() {
    const memberStore = useMemberStore()
    const taskStore = useTaskStore()
    const userStore = useUserStore()
    const router = useRouter()
    const route = useRoute()

    // 详情已是独立路由（/project/:id），这个组件只用于看板
    const isBoard = computed(() => route.name === 'ProjectBoard')

    const openDetail = (project) => {
        router.push(`/project/${project.id}`)
    }

    const canManage = (project) => canManageProject(userStore.userInfo, project)
    const canCreate = computed(() => canCreateProject(userStore.userInfo))
    // 项目经理创建项目时，负责人锁定为自己，避免创建后失去管理权
    const pmLockedTo = computed(() =>
        userStore.userInfo?.role === ROLE.PM ? userStore.userInfo.id : ''
    )

    const dialogVisible = ref(false)

    // 普通 / 置顶 / 归档三条泳道各自分页，互不覆盖
    const projectList = ref([])
    const pinnedProjects = ref([])
    const archivedProjects = ref([])
    const loading = ref(true)
    const keyword = ref('')
    const page = ref(1)
    const pageSize = ref(8)
    const total = ref(0)

    const editingProject = ref(null)
    const memberName = memberStore.memberName

    /**
     * 加载项目看板的三块数据：普通泳道（分页）、置顶泳道、归档泳道。
     *
     * 三个请求并行发出并共用当前关键字；若置顶 / 删除导致当前页变空，会自动回退一页重新加载。
     *
     * @sideEffect 调三次 getProjectList、改写列表与分页状态，失败时弹错误提示。
     */
    const loadProjects = async () => {
        loading.value = true
        try {
            const [res, pinnedRes, archivedRes] = await Promise.all([
                getProjectList({
                    keyword: keyword.value,
                    page: page.value,
                    size: pageSize.value,
                    scope: 'active',
                    pinned: 'exclude'
                }),
                getProjectList({
                    keyword: keyword.value,
                    page: 1,
                    size: 100,
                    scope: 'active',
                    pinned: 'only'
                }),
                getProjectList({
                    keyword: keyword.value,
                    page: 1,
                    size: 100,
                    scope: 'archived'
                })
            ])
            projectList.value = res.list
            total.value = res.total
            pinnedProjects.value = pinnedRes.list || []
            archivedProjects.value = archivedRes.list || []
            if (!projectList.value.length && page.value > 1) {
                page.value -= 1
                await loadProjects()
            }
        } catch (error) {
            ElMessage.error(error.message || '项目列表加载失败')
        } finally {
            loading.value = false
        }
    }

    /**
     * 置顶 / 取消置顶项目，操作后回到第 1 页重新加载。
     *
     * @param {object} project 目标项目。
     * @sideEffect 调 pinProject、提示结果、重新加载列表。
     */
    const pinHandler = async (project) => {
        if (!canManage(project)) {
            ElMessage.warning('只有项目负责人或管理员可以置顶项目')
            return
        }
        try {
            await pinProject(project.id, !project.pinned)
            ElMessage.success(project.pinned ? '已取消置顶' : '已置顶')
            page.value = 1
            await loadProjects()
        } catch (error) {
            ElMessage.error(error.message || '操作失败')
        }
    }

    /**
     * 调整项目在泳道内的顺序（上移 / 下移）。
     *
     * @param {object} project 目标项目。
     * @param {'up'|'down'} direction 移动方向。
     * @sideEffect 调 moveProject、重新加载列表。
     */
    const moveHandler = async (project, direction) => {
        if (!canManage(project)) {
            ElMessage.warning('只有项目负责人或管理员可以调整项目顺序')
            return
        }
        try {
            await moveProject(project.id, direction)
            await loadProjects()
        } catch (error) {
            ElMessage.error(error.message || '调整顺序失败')
        }
    }

    const handleSearch = () => {
        page.value = 1
        loadProjects()
    }

    const handlePageChange = (value) => {
        page.value = value
        loadProjects()
    }

    const openCreate = () => {
        editingProject.value = null
        dialogVisible.value = true
    }

    const templatePickerVisible = ref(false)

    const handleCreateCommand = (command) => {
        if (command === 'template') {
            templatePickerVisible.value = true
            return
        }
        openCreate()
    }

    const handleTemplateApplied = (project) => {
        templatePickerVisible.value = false
        if (project?.id) router.push(`/project/${project.id}`)
    }

    const openEdit = (project) => {
        if (!canManage(project)) {
            ElMessage.warning('只有项目负责人或管理员可以编辑项目')
            return
        }
        editingProject.value = project
        dialogVisible.value = true
    }

    /**
     * 提交新建 / 编辑表单：有 editingProject 走更新，否则创建项目。
     *
     * @param {object} payload 弹窗校验后的项目表单数据。
     * @sideEffect 调 updateProject / createProject、提示结果、关闭弹窗并刷新列表。
     */
    const submitProject = async (payload) => {
        try {
            if (editingProject.value) {
                await updateProject(editingProject.value.id, payload)
                ElMessage.success('项目已更新')
            } else {
                await createProject(payload)
                ElMessage.success('项目已创建')
                page.value = 1
            }
            dialogVisible.value = false
            editingProject.value = null
            loadProjects()
        } catch (error) {
            ElMessage.error(error.message || '保存失败')
        }
    }

    /**
     * 删除项目（不可恢复），删除前二次确认。
     *
     * @param {object} project 要删除的项目。
     * @sideEffect 弹确认框、调 deleteProject、刷新列表。
     */
    const removeProject = async (project) => {
        if (!canManage(project)) {
            ElMessage.warning('只有项目负责人或管理员可以删除项目')
            return
        }
        try {
            await ElMessageBox.confirm(`确定删除项目「${project.title}」吗？`, '删除确认', { type: 'warning' })
        } catch {
            return
        }
        try {
            await deleteProject(project.id)
            ElMessage.success('项目已删除')
            if (projectList.value.length === 1 && page.value > 1) {
                page.value -= 1
            }
            loadProjects()
        } catch (error) {
            ElMessage.error(error.message || '删除失败')
        }
    }

    /**
     * 关闭并归档项目：确认后项目进入归档泳道，所有任务变为只读。
     *
     * @param {object} project 要归档的项目。
     * @sideEffect 弹确认框、调 closeProject、刷新列表。
     */
    const closeProjectHandler = async (project) => {
        if (!canManage(project)) {
            ElMessage.warning('只有项目负责人或管理员可以关闭项目')
            return
        }
        try {
            await ElMessageBox.confirm(
                `关闭项目「${project.title}」后，项目会进入项目看板的「归档」泳道，所有任务变为只读，历史与时间线完整保留。\n\n如需继续推进，可在归档泳道撤销归档。`,
                '关闭项目',
                { type: 'warning', confirmButtonText: '关闭并归档', cancelButtonText: '取消' }
            )
        } catch {
            return
        }
        try {
            await closeProject(project.id)
            ElMessage.success('项目已关闭并归档')
            if (projectList.value.length === 1 && page.value > 1) {
                page.value -= 1
            }
            loadProjects()
        } catch (error) {
            ElMessage.error(error.message || '关闭项目失败')
        }
    }

    /**
     * 撤销归档：项目重新回到普通泳道并恢复可编辑。
     *
     * @param {object} project 归档泳道里的项目。
     * @sideEffect 弹确认框、调 reopenProject、刷新列表。
     */
    const reopenHandler = async (project) => {
        if (!canManage(project)) {
            ElMessage.warning('只有项目负责人或管理员可以撤销归档')
            return
        }
        try {
            await ElMessageBox.confirm(
                `确定撤销项目「${project.title}」的归档吗？项目会重新出现在普通泳道，任务恢复可编辑。`,
                '撤销归档',
                { type: 'warning', confirmButtonText: '撤销归档', cancelButtonText: '取消' }
            )
        } catch {
            return
        }
        try {
            await reopenProject(project.id)
            ElMessage.success('撤销归档成功')
            loadProjects()
        } catch (error) {
            ElMessage.error(error.message || '撤销归档失败')
        }
    }

    onMounted(() => {
        memberStore.initMembers()
        taskStore.initAll().catch(() => {})
        loadProjects()
    })

    return {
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
    }
}
