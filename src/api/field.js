/**
 * src/api/field.js
 * 字段配置接口：列表、增删改，以及整体重排 order 的 reorder。
 */
import request from './request'

// 字段配置列表（可按 targetType / enabled 过滤）
/**
 * 拉取字段配置列表。
 *
 * @param {object} [params] 查询参数，可按 targetType / enabled 过滤。
 * @returns {Promise<Array<object>>} 按 order 升序的字段定义数组。
 */
export const getFieldList = (params) => request.get('/fields', { params })

/**
 * 新增字段配置。
 *
 * @param {object} data 字段定义（targetType / label / type / options / required 等）。
 * @returns {Promise<object>} 创建后的字段，order 排在同类型末尾。
 * @note 只有管理员可操作。
 */
export const createField = (data) => request.post('/fields', data)

/**
 * 编辑字段配置。
 *
 * @param {string} id 字段 id。
 * @param {object} data 要更新的字段。
 * @returns {Promise<object>} 更新后的字段。
 * @note targetType 不允许修改，一律沿用原值。
 */
export const updateField = (id, data) => request.put(`/fields/${id}`, data)

/**
 * 删除字段配置。
 *
 * @param {string} id 字段 id。
 * @returns {Promise<null>} 成功返回 null。
 * @note 只删定义：任务里已填的值保留但不再展示；删除后自动重排 order。
 */
export const deleteField = (id) => request.delete(`/fields/${id}`)

// 整体重排：按传入的 id 顺序写入 order
/**
 * 整体重排字段顺序。
 *
 * @param {Array<string>} ids 按目标顺序排列的字段 id。
 * @returns {Promise<Array<object>>} 重排后的完整字段列表。
 */
export const reorderFields = (ids) => request.put('/fields/reorder', { ids })
