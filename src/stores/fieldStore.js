/**
 * src/stores/fieldStore.js
 * 字段配置缓存，按 order 排序，提供增删改和整体重排；表单弹窗按 targetType 取字段。
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
    getFieldList,
    createField as createFieldApi,
    updateField as updateFieldApi,
    deleteField as deleteFieldApi,
    reorderFields as reorderFieldsApi
} from '@/api/field'

/**
 * order 升序比较器：缺省 order 视为 0，保证字段渲染顺序稳定。
 */
const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0)

/**
 * 字段配置 store：缓存全部自定义字段并按 order 排序，按 targetType 派生任务 / 项目字段视图。
 *
 * @returns {object} 含 fieldList、各类派生列表、初始化与增删改 / 排序方法的 store。
 */
export const useFieldStore = defineStore('field', () => {
    const fieldList = ref([])
    let initPromise = null

    /**
     * 写入字段列表并统一按 order 排序（所有写入口都走它，避免各处漏排）。
     *
     * @param {Array<object>} list 接口返回的字段数组，可为空。
     * @returns {void}
     * @sideEffect 覆盖 fieldList。
     */
    const applyList = (list) => {
        fieldList.value = [...(list || [])].sort(byOrder)
    }

    // 幂等初始化：多处页面同时调用也只发一次请求
    /**
     * 初始化字段列表（幂等）。
     *
     * @param {boolean} [force=false] 为 true 时忽略进行中的请求，强制重新拉取。
     * @returns {Promise<void>} 请求结束后 fieldList 已排好序。
     * @sideEffect 覆盖 fieldList；并发调用共享同一个 promise，结束后释放。
     */
    const initFields = (force = false) => {
        if (initPromise && !force) return initPromise
        initPromise = getFieldList()
            .then(applyList)
            .finally(() => {
                initPromise = null
            })
        return initPromise
    }

    /**
     * 强制刷新字段列表（字段管理页增删改后调用）。
     *
     * @returns {Promise<void>} initFields(true) 的 promise。
     */
    const refresh = () => initFields(true)

    /** 任务表单可用的全部字段（targetType === 'task'），不区分启用状态。 */
    const taskFields = computed(() =>
        fieldList.value.filter((f) => f.targetType === 'task')
    )
    /** 任务表单实际要渲染的字段：taskFields 中 enabled 为真的部分。 */
    const enabledTaskFields = computed(() => taskFields.value.filter((f) => f.enabled))
    /** 项目表单可用的全部字段（targetType === 'project'）。 */
    const projectFields = computed(() =>
        fieldList.value.filter((f) => f.targetType === 'project')
    )
    /** 项目表单实际要渲染的字段：projectFields 中 enabled 为真的部分。 */
    const enabledProjectFields = computed(() => projectFields.value.filter((f) => f.enabled))
    /** id → 字段配置的索引，用于按 id 反查字段名等。 */
    const fieldById = computed(() => new Map(fieldList.value.map((f) => [f.id, f])))

    /**
     * 新建字段。
     *
     * @param {object} data 字段配置（label / targetType / type / enabled 等）。
     * @returns {Promise<object>} 新建出来的字段。
     * @sideEffect 创建成功后强制 refresh，保证 order 与列表和后端一致。
     */
    const createField = async (data) => {
        const field = await createFieldApi(data)
        await refresh()
        return field
    }

    /**
     * 更新字段配置。
     *
     * @param {string} id 字段 id。
     * @param {object} data 需要更新的字段。
     * @returns {Promise<object>} 接口返回的字段。
     * @sideEffect 更新后强制 refresh 重新排序。
     */
    const updateField = async (id, data) => {
        const field = await updateFieldApi(id, data)
        await refresh()
        return field
    }

    /**
     * 删除字段。
     *
     * @param {string} id 字段 id。
     * @returns {Promise<void>}
     * @sideEffect 删除后强制 refresh。
     */
    const removeField = async (id) => {
        await deleteFieldApi(id)
        await refresh()
    }

    /**
     * 启用 / 停用字段。
     *
     * @param {object} field 字段对象（只用 id）。
     * @param {boolean} enabled 是否启用。
     * @returns {Promise<object>} 更新后的字段。
     */
    const toggleField = (field, enabled) => updateField(field.id, { enabled })

    // 上移 / 下移：只在同一作用对象内排序，交换后整体提交顺序
    /**
     * 上移 / 下移字段顺序。
     *
     * 只在同一 targetType 内交换相邻两项，随后把整体 id 顺序提交给 reorder 接口。
     *
     * @param {object} field 要移动的字段对象。
     * @param {number} direction 方向：-1 上移，1 下移。
     * @returns {Promise<void>}
     * @sideEffect 越界（已在首 / 末位）时直接 return，不发请求；成功后用接口返回的顺序覆盖 fieldList。
     */
    const moveField = async (field, direction) => {
        const list = fieldList.value.filter((f) => f.targetType === field.targetType)
        const index = list.findIndex((f) => f.id === field.id)
        const target = index + direction
        if (index === -1 || target < 0 || target >= list.length) return
        ;[list[index], list[target]] = [list[target], list[index]]
        const updated = await reorderFieldsApi(list.map((f) => f.id))
        applyList(updated)
    }

    return {
        fieldList,
        taskFields,
        enabledTaskFields,
        projectFields,
        enabledProjectFields,
        fieldById,
        initFields,
        refresh,
        createField,
        updateField,
        removeField,
        toggleField,
        moveField
    }
})
