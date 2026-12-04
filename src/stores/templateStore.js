/**
 * src/stores/templateStore.js
 * 模板列表缓存与增删改、套用动作；带 initPromise 防重复拉。
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
    getTemplateList,
    createTemplate as createTemplateApi,
    updateTemplate as updateTemplateApi,
    deleteTemplate as deleteTemplateApi,
    applyTemplate as applyTemplateApi
} from '@/api/template'

/**
 * 模板 store：缓存模板列表，提供幂等初始化、增删改、启用开关与套用。
 *
 * @returns {object} 含 templateList、enabledTemplates、初始化与增删改 / 套用方法的 store。
 */
export const useTemplateStore = defineStore('template', () => {
    const templateList = ref([])
    let initPromise = null

    /**
     * 初始化模板列表（幂等）。
     *
     * @param {boolean} [force=false] 为 true 时忽略进行中的请求，强制重新拉取。
     * @returns {Promise<void>} 请求结束后 templateList 已更新。
     * @sideEffect 覆盖 templateList；并发调用共享同一个 promise，结束后释放。
     */
    const initTemplates = (force = false) => {
        if (initPromise && !force) return initPromise
        initPromise = getTemplateList()
            .then((list) => {
                templateList.value = list || []
            })
            .finally(() => {
                initPromise = null
            })
        return initPromise
    }

    /**
     * 强制刷新模板列表。
     *
     * @returns {Promise<void>} initTemplates(true) 的 promise。
     */
    const refresh = () => initTemplates(true)

    /** 可套用的模板：templateList 中 enabled 为真的部分。 */
    const enabledTemplates = computed(() => templateList.value.filter((t) => t.enabled))

    /**
     * 新建模板。
     *
     * @param {object} data 模板配置数据。
     * @returns {Promise<object>} 新建出来的模板。
     * @sideEffect 插入 templateList 头部。
     */
    const createTemplate = async (data) => {
        const template = await createTemplateApi(data)
        templateList.value.unshift(template)
        return template
    }

    /**
     * 更新模板。
     *
     * @param {string} id 模板 id。
     * @param {object} data 需要更新的字段。
     * @returns {Promise<object>} 更新后的模板。
     * @sideEffect 就地替换 templateList 中同一 id 的项；找不到时只返回不写入。
     */
    const updateTemplate = async (id, data) => {
        const updated = await updateTemplateApi(id, data)
        const index = templateList.value.findIndex((t) => t.id === id)
        if (index !== -1) templateList.value[index] = updated
        return updated
    }

    /**
     * 删除模板。
     *
     * @param {string} id 模板 id。
     * @returns {Promise<void>}
     * @sideEffect 从 templateList 移除该项。
     */
    const removeTemplate = async (id) => {
        await deleteTemplateApi(id)
        templateList.value = templateList.value.filter((t) => t.id !== id)
    }

    /**
     * 启用 / 停用模板。
     *
     * @param {object} template 模板对象（只用 id）。
     * @param {boolean} enabled 是否启用。
     * @returns {Promise<object>} 更新后的模板。
     */
    const toggleTemplate = (template, enabled) => updateTemplate(template.id, { enabled })

    // 套用后返回新项目，调用方负责跳转
    /**
     * 套用模板：生成项目（含任务 / 里程碑等）。
     *
     * @param {string} id 模板 id。
     * @param {object} data 套用参数（项目名称等）。
     * @returns {Promise<object>} 新建出来的项目。
     * @note 本 store 不写入新项目缓存，调用方负责跳转与刷新 projectStore。
     */
    const applyTemplate = (id, data) => applyTemplateApi(id, data)

    return {
        templateList,
        enabledTemplates,
        initTemplates,
        refresh,
        createTemplate,
        updateTemplate,
        removeTemplate,
        toggleTemplate,
        applyTemplate
    }
})
