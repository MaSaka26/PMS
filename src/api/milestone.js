/**
 * src/api/milestone.js
 * 里程碑接口：列表/详情/增删改（PUT 已在 mock 实现，界面暂无编辑入口）。
 */
import request from './request'

/**
 * 拉取里程碑列表。
 *
 * @param {object} [params] 查询参数，支持 projectId。
 * @returns {Promise<Array<object>>} 里程碑数组，带汇总状态、子任务进度与延期标记。
 */
export function getMilestones(params = {}) {
  return request.get('/milestones', { params })
}
/**
 * 查里程碑详情。
 *
 * @param {string} id 里程碑 id。
 * @returns {Promise<object>} 里程碑对象，含子任务 children 与延期明细 delay。
 */
export function getMilestone(id) {
  return request.get(`/milestones/${id}`)
}
/**
 * 新建里程碑。
 *
 * @param {object} data 里程碑字段（projectId / title / startDate / dueDate / duration 等）。
 * @returns {Promise<object>} 创建后的里程碑。
 * @note 仅项目负责人或管理员可建；工期必须是 1-365 的整数天。
 */
export function createMilestone(data) {
  return request.post('/milestones', data)
}
/**
 * 编辑里程碑。
 *
 * @param {string} id 里程碑 id。
 * @param {object} data 要更新的字段。
 * @returns {Promise<object>} 更新后的里程碑。
 */
export function updateMilestone(id, data) {
  return request.put(`/milestones/${id}`, data)
}
/**
 * 删除里程碑（软删除，并摘掉相关任务上的里程碑挂载）。
 *
 * @param {string} id 里程碑 id。
 * @returns {Promise<null>} 成功返回 null。
 */
export function deleteMilestone(id) {
  return request.delete(`/milestones/${id}`)
}
