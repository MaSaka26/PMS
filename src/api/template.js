/**
 * src/api/template.js
 * 模板接口：列表、增删改、套用（生成项目+任务）。
 */
import request from './request'

/**
 * 拉取模板列表。
 *
 * @returns {Promise<Array<object>>} 模板数组。
 */
export const getTemplateList = () => request.get('/templates')

/**
 * 新建模板。
 *
 * @param {object} data 模板内容（名称、任务清单等）。
 * @returns {Promise<object>} 创建后的模板。
 * @note 仅管理员或项目经理可维护模板。
 */
export const createTemplate = (data) => request.post('/templates', data)

/**
 * 编辑模板。
 *
 * @param {string} id 模板 id。
 * @param {object} data 要更新的字段。
 * @returns {Promise<object>} 更新后的模板。
 */
export const updateTemplate = (id, data) => request.put(`/templates/${id}`, data)

/**
 * 删除模板。
 *
 * @param {string} id 模板 id。
 * @returns {Promise<null>} 成功返回 null。
 */
export const deleteTemplate = (id) => request.delete(`/templates/${id}`)

// 套用模板：生成项目 + 任务
/**
 * 套用模板：一次性生成项目和其中的任务。
 *
 * @param {string} id 模板 id。
 * @param {object} data 套用时填写的项目信息（项目名、负责人、日期等）。
 * @returns {Promise<object>} 新建出来的项目。
 */
export const applyTemplate = (id, data) => request.post(`/templates/${id}/apply`, data)
