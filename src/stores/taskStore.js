/**
 * src/stores/taskStore.js
 * 任务中心：按项目/全部加载、增删改与全部流转动作；派生 myPendingCount 侧栏徽标（只看指派给我的任务），并串联成员/项目/用户 store。
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { createIdempotentLoader } from '@/utils/async'
import {
    getTasksByProject,
    getAllTasks,
    getTaskDetail,
    createTask as createTaskApi,
    updateTask as updateTaskApi,
    deleteTask as deleteTaskApi,
    claimTask as claimTaskApi,
    blockTask as blockTaskApi,
    unblockTask as unblockTaskApi,
    cancelTask as cancelTaskApi,
    restoreTask as restoreTaskApi
} from '@/api/task'
import { useMemberStore } from '@/stores/memberStore'
import { useUserStore } from '@/stores/userStore'
import { useProjectStore } from '@/stores/projectStore'
import { tasksAssignedToMe } from '@/utils/my-tasks'

/**
 * 任务 store：按项目缓存任务、维护详情抽屉数据，并封装增删改与全部流转动作（认领 / 阻塞 / 取消 / 恢复）。
 *
 * 缓存以 projectId 分组（taskMap），不维护全局大数组；同时串联成员、项目、用户 store 供界面直接用。
 *
 * @returns {object} 含 taskMap、taskDetail、myPendingCount、查询与各类任务动作的 store。
 */
export const useTaskStore = defineStore('task', () => {
    // 用 projectId 做缓存 key（不搞全局大数组，按项目拉更省）
    const taskMap = ref({}) // { projectId: [task, task, ...] }
    // 任务详情（含事件日志），只在打开抽屉时拉
    const taskDetail = ref(null)
    const memberStore = useMemberStore()
    const userStore = useUserStore()
    const projectStore = useProjectStore()

    // 侧边栏「我的任务」徽标：与「我的任务」页面共用口径（只数指派给我、未取消的任务，排除归档项目）
    /**
     * 侧栏「我的任务」徽标数量。
     *
     * 口径：只数 taskMap 中 assignee 等于当前用户、未取消（status !== 'canceled'）且未软删除的任务，
     * 并跳过归档项目的任务；判定复用 utils/my-tasks.js 的 tasksAssignedToMe，与「我的任务」页面保持一致。
     * 来源：taskMap + userStore.userInfo + projectStore.projectList，任一变化都会重算。
     */
    const myPendingCount = computed(() => {
        const me = userStore.userInfo
        if (!me?.id) return 0
        const archived = new Set((projectStore.projectList || []).filter((p) => p.status === 'archived').map((p) => p.id))
        const tasks = []
        for (const [pid, list] of Object.entries(taskMap.value || {})) {
            if (archived.has(pid)) continue
            for (const t of list || []) tasks.push({ task: t, projectId: pid })
        }
        return tasksAssignedToMe(tasks, me).length
    })

    // 按项目取任务（普通函数；看板的 grouped computed 会直接引用 taskMap 追踪响应式）
    /**
     * 取某个项目已缓存的任务数组。
     *
     * @param {string} projectId 项目 id。
     * @returns {Array<object>} 任务数组；该项目尚未加载时返回空数组。
     * @note 只读缓存，不触发请求；使用前需先 initAll 或 refreshProject。
     */
    const tasksOfProject = (projectId) => taskMap.value[projectId] || []

    /**
     * 把某个项目的任务按状态分组，供看板列渲染。
     *
     * @param {string} projectId 项目 id。
     * @returns {{todo: Array<object>, doing: Array<object>, done: Array<object>, accepted: Array<object>}} 四列任务。
     * @note 已取消（canceled）的任务不属于任何一列。
     */
    const groupedByStatus = (projectId) => {
        const list = tasksOfProject(projectId)
        return {
            todo: list.filter((t) => t.status === 'todo'),
            doing: list.filter((t) => t.status === 'doing'),
            done: list.filter((t) => t.status === 'done'),
            accepted: list.filter((t) => t.status === 'accepted')
        }
    }

    /**
     * 拉取全部任务并按 projectId 分组建缓存（整体替换 taskMap）。
     *
     * @returns {Promise<void>}
     * @sideEffect 清空并重建 taskMap；并发调用共享同一次请求，结束后释放以便再次刷新。
     */
    const initAll = createIdempotentLoader(async () => {
        const list = await getAllTasks()
        taskMap.value = {}
        for (const t of list) {
            if (!taskMap.value[t.projectId]) taskMap.value[t.projectId] = []
            taskMap.value[t.projectId].push(t)
        }
    })

    // 强制刷新某一项目的任务
    /**
     * 强制刷新单个项目的任务缓存（不经过幂等锁，可重复调用）。
     *
     * @param {string} projectId 项目 id。
     * @returns {Promise<void>}
     * @sideEffect 覆盖 taskMap[projectId]。
     */
    const refreshProject = async (projectId) => {
        taskMap.value[projectId] = await getTasksByProject(projectId)
    }

    /**
     * 新建任务。
     *
     * @param {object} data 任务表单数据，必须带 projectId。
     * @returns {Promise<object>} 新建出来的任务。
     * @sideEffect 插入 taskMap[data.projectId] 头部；该项目缓存不存在时先建数组。
     */
    const createTask = async (data) => {
        const task = await createTaskApi(data)
        if (!taskMap.value[data.projectId]) taskMap.value[data.projectId] = []
        taskMap.value[data.projectId].unshift(task)
        return task
    }

    /**
     * 更新任务。
     *
     * @param {string} id 任务 id。
     * @param {object} data 需要更新的字段（可含 status / reason / forceStart 等，由接口解释）。
     * @returns {Promise<object>} 更新后的任务。
     * @sideEffect 就地替换 taskMap[projectId] 中同一 id 的任务；列表里没有该 id 时不写入。
     * @note projectId 必须与任务实际所属项目一致，否则缓存不会更新。
     */
    const updateTask = async (id, data, projectId) => {
        const updated = await updateTaskApi(id, data)
        const list = taskMap.value[projectId] || []
        const idx = list.findIndex((t) => t.id === id)
        if (idx !== -1) list[idx] = updated
        return updated
    }

    /**
     * 删除任务（接口为软删除）。
     *
     * @param {string} id 任务 id。
     * @param {string} projectId 任务所属项目 id。
     * @returns {Promise<void>}
     * @sideEffect 从 taskMap[projectId] 移除该任务。
     */
    const removeTask = async (id, projectId) => {
        await deleteTaskApi(id)
        taskMap.value[projectId] = (taskMap.value[projectId] || []).filter((t) => t.id !== id)
    }

    /**
     * 认领任务（把任务指派给成员本人）。
     *
     * @param {string} id 任务 id。
     * @param {string} memberId 认领人 id（接口要求必须是当前登录用户且为项目成员）。
     * @param {string} projectId 任务所属项目 id。
     * @param {boolean} [forceStart=false] 前置任务未完成时，是否显式强制启动。
     * @returns {Promise<object>} 更新后的任务。
     * @sideEffect 就地替换 taskMap[projectId] 中同一 id 的任务。
     * @note 只能认领 assignee 为空的任务；待办任务认领后接口会自动流转到进行中。
     */
    const claimTask = async (id, memberId, projectId, forceStart = false) => {
        const updated = await claimTaskApi(id, memberId, forceStart)
        const list = taskMap.value[projectId] || []
        const idx = list.findIndex((t) => t.id === id)
        if (idx !== -1) list[idx] = updated
        return updated
    }

    // 看板列间移动：改 status，可附带额外字段（如重开/驳回原因）
    /**
     * 看板列间拖动：把任务改到新状态。
     *
     * @param {string} id 任务 id。
     * @param {'todo'|'doing'|'done'|'accepted'} newStatus 目标状态。
     * @param {string} projectId 任务所属项目 id。
     * @param {object} [extra={}] 需要一并提交的字段（如重开 / 驳回原因）。
     * @returns {Promise<void>}
     * @note 内部复用 updateTask，缓存更新行为与 updateTask 一致。
     */
    const moveColumn = async (id, newStatus, projectId, extra = {}) => {
        await updateTask(id, { status: newStatus, ...extra }, projectId)
    }

    // ——— 详情与事件日志 ———
    /**
     * 拉取任务详情（含事件日志），只在打开抽屉时调用。
     *
     * @param {string} id 任务 id。
     * @returns {Promise<object>} 详情数据（同时已写入 taskDetail）。
     * @sideEffect 覆盖 taskDetail。
     */
    const fetchTaskDetail = async (id) => {
        taskDetail.value = await getTaskDetail(id)
        return taskDetail.value
    }

    // 用接口返回的最新任务替换列表里的旧对象（保持看板同步）
    /**
     * 用接口返回的最新任务同步看板缓存；抽屉正打开该任务时顺带刷新事件日志。
     *
     * @param {object} updated 接口返回的最新任务，需带 id 与 projectId。
     * @returns {void}
     * @sideEffect 就地替换 taskMap[updated.projectId] 中同一 id 的任务；若 taskDetail 是同一任务会重新拉详情（失败静默）。
     * @note projectId 由调用方补齐：部分流转接口的返回值不带 projectId。
     */
    const syncList = (updated) => {
        if (!updated) return
        const list = taskMap.value[updated.projectId] || []
        const idx = list.findIndex((t) => t.id === updated.id)
        if (idx !== -1) list[idx] = updated
        // 抽屉打开时同步刷新详情的事件日志
        if (taskDetail.value?.id === updated.id) {
            fetchTaskDetail(updated.id).catch(() => {})
        }
    }

    /**
     * 标记任务阻塞（阻塞是标记，不是状态）。
     *
     * @param {string} id 任务 id。
     * @param {string} reason 阻塞原因。
     * @param {string} projectId 任务所属项目 id（流转接口返回值不带它，需调用方补）。
     * @returns {Promise<object>} 更新后的任务。
     * @sideEffect 通过 syncList 同步看板缓存与详情日志。
     */
    const blockTask = async (id, reason, projectId) => {
        const updated = await blockTaskApi(id, reason)
        syncList({ ...updated, projectId })
        return updated
    }

    /**
     * 解除任务阻塞。
     *
     * @param {string} id 任务 id。
     * @param {string} projectId 任务所属项目 id。
     * @returns {Promise<object>} 更新后的任务。
     * @sideEffect 通过 syncList 同步看板缓存与详情日志。
     */
    const unblockTask = async (id, projectId) => {
        const updated = await unblockTaskApi(id)
        syncList({ ...updated, projectId })
        return updated
    }

    /**
     * 取消任务（接口要求必填原因）。
     *
     * @param {string} id 任务 id。
     * @param {string} reason 取消原因。
     * @param {string} projectId 任务所属项目 id。
     * @returns {Promise<object>} 更新后的任务。
     * @sideEffect 通过 syncList 同步看板缓存与详情日志；取消后不再计入「我的任务」徽标。
     */
    const cancelTask = async (id, reason, projectId) => {
        const updated = await cancelTaskApi(id, reason)
        syncList({ ...updated, projectId })
        return updated
    }

    /**
     * 恢复已取消的任务。
     *
     * @param {string} id 任务 id。
     * @param {string} projectId 任务所属项目 id。
     * @returns {Promise<object>} 更新后的任务。
     * @sideEffect 通过 syncList 同步看板缓存与详情日志。
     */
    const restoreTask = async (id, projectId) => {
        const updated = await restoreTaskApi(id)
        syncList({ ...updated, projectId })
        return updated
    }

    // 帮助函数：member 名字
    /**
     * 取成员姓名（转发 memberStore.memberName，方便模板里直接用 taskStore）。
     *
     * @param {string} id 成员 id。
     * @returns {string} 姓名；空 id 返回「未指定」，查不到返回「已删除成员」。
     */
    const memberName = (id) => memberStore.memberName(id)

    return {
        taskMap,
        taskDetail,
        myPendingCount,
        tasksOfProject,
        groupedByStatus,
        initAll,
        refreshProject,
        fetchTaskDetail,
        createTask,
        updateTask,
        removeTask,
        claimTask,
        moveColumn,
        blockTask,
        unblockTask,
        cancelTask,
        restoreTask,
        memberName
    }
})