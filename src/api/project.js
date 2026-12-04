/**
 * src/api/project.js
 * 项目接口：列表（scope 过滤）、增删改、置顶/移动、关闭/归档与撤销、详情。
 */
import request from './request'

// 项目列表（keyword / page / size / scope: active | archived | all）
/**
 * 拉取项目列表。
 *
 * @param {object} [params] 查询参数：keyword、page、size、scope（active | archived | all）。
 * @returns {Promise<{list: Array<object>, total: number}>} 当前页项目与总数。
 */
export function getProjectList(params) {
  return request.get('/projects', { params })
}

// 新增项目
/**
 * 新建项目。
 *
 * @param {object} data 项目字段（name / PM / startDate / endDate 等）。
 * @returns {Promise<object>} 创建后的项目。
 * @note 仅管理员或项目经理可创建，必填与日期校验在 mock 层完成。
 */
export function createProject(data) {
  return request.post('/projects', data)
}

// 编辑项目
/**
 * 编辑项目。
 *
 * @param {string} id 项目 id。
 * @param {object} data 要更新的字段，未提交的保持不变。
 * @returns {Promise<object>} 更新后的项目。
 * @note 变更项目负责人仅管理员可操作；已归档项目只读。
 */
export function updateProject(id, data) {
  return request.put(`/projects/${id}`, data)
}

// 置顶 / 取消置顶
/**
 * 置顶或取消置顶项目。
 *
 * @param {string} id 项目 id。
 * @param {boolean} pinned 是否置顶。
 * @returns {Promise<object>} 更新后的项目。
 */
export function pinProject(id, pinned) {
  return request.put(`/projects/${id}/pin`, { pinned })
}

// 调整泳道内顺序：direction = up | down
/**
 * 调整项目在同泳道内的顺序。
 *
 * @param {string} id 项目 id。
 * @param {'up'|'down'} direction 移动方向。
 * @returns {Promise<object>} 更新后的项目；已在边界时原样返回，不报错。
 */
export function moveProject(id, direction) {
  return request.put(`/projects/${id}/move`, { direction })
}

// 删除项目（软删除）
/**
 * 删除项目（软删除，数据保留可追溯）。
 *
 * @param {string} id 项目 id。
 * @returns {Promise<null>} 成功返回 null。
 */
export function deleteProject(id) {
  return request.delete(`/projects/${id}`)
}

// 关闭项目 → 自动进入项目归档视图
/**
 * 关闭项目：关闭后进入归档视图，项目变为只读。
 *
 * @param {string} id 项目 id。
 * @param {string} reason 关闭原因。
 * @returns {Promise<object>} 归档后的项目。
 */
export function closeProject(id, reason) {
  return request.post(`/projects/${id}/close`, { reason })
}

// 撤销归档 → 项目恢复为执行中
/**
 * 撤销归档，把项目恢复为执行中。
 *
 * @param {string} id 项目 id。
 * @returns {Promise<object>} 恢复后的项目。
 * @note 只有已归档的项目能撤销，否则接口返回 400。
 */
export function reopenProject(id) {
  return request.post(`/projects/${id}/reopen`)
}

// 项目详情
/**
 * 查项目详情。
 *
 * @param {string} id 项目 id。
 * @returns {Promise<object>} 项目对象。
 */
export function getProjectDetail(id) {
  return request.get(`/projects/${id}`)
}
