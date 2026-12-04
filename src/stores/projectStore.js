/**
 * src/stores/projectStore.js
 * 项目列表缓存，按 active/archived/all 三种 scope 分别幂等加载，提供增删改、关闭与撤销归档。
 */
import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { createKeyedIdempotentLoader } from '@/utils/async'
import {
    getProjectList,
    createProject as createProjectApi,
    updateProject as updateProjectApi,
    deleteProject as deleteProjectApi,
    closeProject as closeProjectApi,
    reopenProject as reopenProjectApi
} from '@/api/project'

/**
 * 项目列表缓存 store：按 active / archived / all 三种 scope 分别幂等加载，并维护列表的增删改结果。
 *
 * @returns {object} 含 projectList、total、initProjects、refresh、增删改 / 关闭 / 撤销归档、getById、projectOptions 的 store。
 */
export const useProjectStore = defineStore('project', () => {
    const projectList = ref([])
    const total = ref(0)
    // 按 scope 隔离：active / archived / all 各自幂等，互不覆盖
    /**
     * 按 scope 拉取项目列表并写入缓存。
     *
     * @param {'active'|'archived'|'all'} scope 视图范围。
     * @returns {Promise<void>} 请求结束后 projectList / total 已更新。
     * @sideEffect 覆盖 projectList 与 total；同一 scope 并发调用共享一次请求。
     * @note 由 keyed 幂等加载器包装，不同 scope 之间互不干扰。
     */
    const initProjects = createKeyedIdempotentLoader(async (scope) => {
        const res = await getProjectList({ page: 1, size: 100, scope })
        // request.js 已拆包，res 就是 { list, total }
        projectList.value = res.list || []
        total.value = res.total || 0
    })

    /**
     * 刷新指定 scope 的项目列表。
     *
     * 幂等加载器在请求结束后会释放锁，所以这里可以直接再次调用完成强制刷新。
     *
     * @param {'active'|'archived'|'all'} [scope='active'] 视图范围。
     * @returns {Promise<void>} initProjects 的 promise。
     */
    const refresh = (scope = 'active') => initProjects(scope)

    /**
     * 新建项目。
     *
     * @param {object} data 项目表单数据（title / type 等）。
     * @returns {Promise<object>} 新建出来的项目。
     * @sideEffect 新项目插入 projectList 头部（当前列表不区分 scope，其他 scope 需自行 refresh）。
     */
    const createProject = async (data) => {
        const project = await createProjectApi(data)
        projectList.value.unshift(project)
        return project
    }

    /**
     * 更新项目。
     *
     * @param {string} id 项目 id。
     * @param {object} data 需要更新的字段。
     * @returns {Promise<object>} 更新后的项目。
     * @sideEffect 用返回值就地替换 projectList 中同一 id 的项；列表里没有该 id 时不写入。
     */
    const updateProject = async (id, data) => {
        const updated = await updateProjectApi(id, data)
        const idx = projectList.value.findIndex((p) => p.id === id)
        if (idx !== -1) projectList.value[idx] = updated
        return updated
    }

    /**
     * 删除项目。
     *
     * @param {string} id 项目 id。
     * @returns {Promise<void>}
     * @sideEffect 删除成功后把该项目从 projectList 移除。
     */
    const removeProject = async (id) => {
        await deleteProjectApi(id)
        projectList.value = projectList.value.filter((p) => p.id !== id)
    }

    // 关闭项目：从看板列表移除（归档是状态推导出来的视图，不是搬家）
    /**
     * 关闭（归档）项目。
     *
     * @param {string} id 项目 id。
     * @param {string} [reason] 关闭原因。
     * @returns {Promise<void>}
     * @sideEffect 成功后从当前列表移除；按 archived scope 重新拉取才能看到归档项目。
     */
    const closeProject = async (id, reason) => {
        await closeProjectApi(id, reason)
        projectList.value = projectList.value.filter((p) => p.id !== id)
    }

    /**
     * 撤销归档，把项目重新打开。
     *
     * @param {string} id 项目 id。
     * @returns {Promise<void>}
     * @sideEffect 成功后从当前列表移除（当前通常是 archived 视图，重开后已不属于该视图）。
     */
    const reopenProject = async (id) => {
        await reopenProjectApi(id)
        projectList.value = projectList.value.filter((p) => p.id !== id)
    }

    /**
     * 从缓存里按 id 取项目。
     *
     * @param {string} id 项目 id。
     * @returns {object|undefined} 命中返回项目对象；未加载或不存在返回 undefined。
     * @note 只查已加载的 projectList，不会触发请求。
     */
    const getById = (id) => projectList.value.find((p) => p.id === id)

    // 下拉选择友好的 label（只给进行中的项目，归档项目不可选）
    /**
     * 项目下拉选项。
     *
     * 口径：取当前 projectList 中 status !== 'archived' 的项目，label 拼成「标题 · 类型」。
     */
    const projectOptions = computed(() =>
        projectList.value
            .filter((p) => p.status !== 'archived')
            .map((p) => ({
                value: p.id,
                label: `${p.title} · ${p.type}`
            }))
    )

    return {
        projectList,
        total,
        initProjects,
        refresh,
        createProject,
        updateProject,
        removeProject,
        closeProject,
        reopenProject,
        getById,
        projectOptions
    }
})