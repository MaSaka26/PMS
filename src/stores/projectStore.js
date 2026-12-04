/**
 * src/stores/projectStore.js
 * 项目缓存：实体统一放 projectMap，active / archived / all 各自保存 id 桶；
 * projectList 是 active 视图，allProjects / archivedProjects 供跨 scope 页面使用。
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
 * 项目缓存 store。
 *
 * 设计要点：
 * 1. 实体只存一份：projectMap[id] = project，避免同一项目在多个列表里各存一份。
 * 2. 列表只存 id：scopeIds 保存 active / archived / all 三个桶，互不覆盖。
 * 3. 视图用 computed 派生：projectList = active，allProjects = all，archivedProjects = archived。
 * 4. 增删改只更新实体和已加载的桶；未加载的桶等下次 initProjects 再拉。
 *
 * @returns {object} 项目实体表、三个 scope 视图、加载与增删改动作。
 */
export const useProjectStore = defineStore('project', () => {
    // id -> project，所有 scope 共用同一份实体
    const projectMap = ref({})
    // scope -> id[]，只保存顺序和归属，不重复保存项目内容
    const scopeIds = ref({
        active: [],
        archived: [],
        all: []
    })
    // 每个 scope 的服务端 total，保留给需要分页的调用方
    const totals = ref({
        active: 0,
        archived: 0,
        all: 0
    })
    // 兼容旧调用：最近一次加载的 total
    const total = ref(0)
    // 已经加载过的 scope；只有加载过才在增删改时同步该桶
    const loadedScopes = new Set()

    /**
     * 把某个 scope 的 id 桶还原成项目数组。
     *
     * @param {'active'|'archived'|'all'} scope 视图范围。
     * @returns {Array<object>} 按桶内顺序返回项目；已删除或未加载的 id 自动过滤。
     */
    const listOf = (scope) =>
        (scopeIds.value[scope] || [])
            .map((id) => projectMap.value[id])
            .filter(Boolean)

    /** 进行中项目视图（active 桶）。 */
    const projectList = computed(() => listOf('active'))
    /** 全部项目视图（all 桶）。 */
    const allProjects = computed(() => listOf('all'))
    /** 已归档项目视图（archived 桶）。 */
    const archivedProjects = computed(() => listOf('archived'))
    /** 已加载项目中所有归档项目的 id，供「我的任务」等跨页面口径排除归档项目。 */
    const archivedIds = computed(() => new Set(
        Object.values(projectMap.value)
            .filter((project) => project.status === 'archived')
            .map((project) => project.id)
    ))

    /**
     * 判断项目是否属于某个 scope。
     *
     * @param {object} project 项目实体。
     * @param {'active'|'archived'|'all'} scope 视图范围。
     * @returns {boolean} 属于该 scope 返回 true。
     */
    const matchesScope = (project, scope) => {
        if (scope === 'all') return true
        if (scope === 'active') return project.status !== 'archived'
        return project.status === 'archived'
    }

    /**
     * 把项目同步到已经加载过的 scope 桶。
     *
     * 新增时插入桶头；状态变化导致跨桶时，从旧桶移除、加入新桶；
     * 还没加载过的 scope 不处理，等下次 initProjects 拉取。
     *
     * @param {object} project 项目实体。
     * @returns {void}
     */
    const syncLoadedScopes = (project) => {
        for (const scope of loadedScopes) {
            const ids = scopeIds.value[scope] || []
            const index = ids.indexOf(project.id)
            const matched = matchesScope(project, scope)
            if (index === -1 && matched) {
                scopeIds.value[scope] = [project.id, ...ids]
            } else if (index !== -1 && !matched) {
                scopeIds.value[scope] = ids.filter((id) => id !== project.id)
            }
        }
    }

    /**
     * 从所有已加载的 scope 桶里移除一个项目 id。
     *
     * @param {string} id 项目 id。
     * @returns {void}
     */
    const removeFromLoadedScopes = (id) => {
        for (const scope of loadedScopes) {
            scopeIds.value[scope] = (scopeIds.value[scope] || []).filter((x) => x !== id)
        }
    }

    /**
     * 按 scope 拉取项目列表并写入对应的 id 桶。
     *
     * 同一 scope 并发调用共享一次请求；不同 scope 各自请求、各自保存，互不覆盖。
     *
     * @param {'active'|'archived'|'all'} [scope='active'] 视图范围。
     * @returns {Promise<void>} 请求结束后实体表和对应 scope 桶已更新。
     * @sideEffect 覆盖 projectMap 中同 id 的实体、该 scope 的 id 桶与 total。
     */
    const initProjects = createKeyedIdempotentLoader(async (scope = 'active') => {
        const res = await getProjectList({ page: 1, size: 100, scope })
        const list = res.list || []
        for (const project of list) {
            projectMap.value[project.id] = project
        }
        scopeIds.value[scope] = list.map((project) => project.id)
        totals.value[scope] = res.total || 0
        total.value = res.total || 0
        loadedScopes.add(scope)
    })

    /**
     * 刷新指定 scope 的项目列表。
     *
     * @param {'active'|'archived'|'all'} [scope='active'] 视图范围。
     * @returns {Promise<void>} initProjects 的 promise。
     */
    const refresh = (scope = 'active') => initProjects(scope)

    /**
     * 新建项目。
     *
     * @param {object} data 项目表单数据。
     * @returns {Promise<object>} 新建出来的项目。
     * @sideEffect 写入 projectMap，并同步到已加载的 active / all 桶。
     */
    const createProject = async (data) => {
        const project = await createProjectApi(data)
        projectMap.value[project.id] = project
        syncLoadedScopes(project)
        return project
    }

    /**
     * 更新项目。
     *
     * @param {string} id 项目 id。
     * @param {object} data 需要更新的字段。
     * @returns {Promise<object>} 更新后的项目。
     * @sideEffect 替换 projectMap 实体；如果状态跨 scope，同步移动 id 桶。
     */
    const updateProject = async (id, data) => {
        const updated = await updateProjectApi(id, data)
        projectMap.value[id] = updated
        syncLoadedScopes(updated)
        return updated
    }

    /**
     * 删除项目。
     *
     * @param {string} id 项目 id。
     * @returns {Promise<void>}
     * @sideEffect 从 projectMap 和所有已加载的 scope 桶中移除。
     */
    const removeProject = async (id) => {
        await deleteProjectApi(id)
        delete projectMap.value[id]
        removeFromLoadedScopes(id)
    }

    /**
     * 关闭（归档）项目。
     *
     * @param {string} id 项目 id。
     * @param {string} [reason] 关闭原因。
     * @returns {Promise<object>} 更新后的项目。
     * @sideEffect 实体状态变为 archived，并从 active 桶移到 archived 桶（已加载时）。
     */
    const closeProject = async (id, reason) => {
        const updated = await closeProjectApi(id, reason)
        projectMap.value[id] = updated
        syncLoadedScopes(updated)
        return updated
    }

    /**
     * 撤销归档，把项目重新打开。
     *
     * @param {string} id 项目 id。
     * @returns {Promise<object>} 更新后的项目。
     * @sideEffect 实体状态回到非归档，并从 archived 桶移到 active 桶（已加载时）。
     */
    const reopenProject = async (id) => {
        const updated = await reopenProjectApi(id)
        projectMap.value[id] = updated
        syncLoadedScopes(updated)
        return updated
    }

    /**
     * 从实体表按 id 取项目。
     *
     * @param {string} id 项目 id。
     * @returns {object|undefined} 已加载返回项目实体；未加载返回 undefined。
     * @note 只读缓存，不触发请求。
     */
    const getById = (id) => projectMap.value[id]

    /**
     * 项目下拉选项。
     *
     * 优先用 active 视图；active 还没加载时回退到 all 视图，避免下拉为空。
     * 过滤掉归档项目，label 拼成「标题 · 类型」。
     */
    const projectOptions = computed(() => {
        const source = projectList.value.length ? projectList.value : allProjects.value
        return source
            .filter((project) => project.status !== 'archived')
            .map((project) => ({
                value: project.id,
                label: `${project.title} · ${project.type}`
            }))
    })

    return {
        projectMap,
        projectList,
        allProjects,
        archivedProjects,
        archivedIds,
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
