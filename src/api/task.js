/**
 * src/api/task.js
 * 任务接口：按项目/全部任务、详情、增删改、认领、阻塞/解除、取消/恢复。
 */
import request from './request'

// 某项目下的全部任务
/**
 * 拉取某个项目下的任务列表。
 *
 * @param {string} projectId 项目 id。
 * @returns {Promise<Array<object>>} 任务数组（已排除软删除，不含事件日志）。
 */
export const getTasksByProject = (projectId) =>
  request.get('/tasks', { params: { projectId } })

// 全部任务（可选，跨项目视图用）
/**
 * 拉取全部任务，供跨项目视图使用。
 *
 * @returns {Promise<Array<object>>} 任务数组（不含事件日志）。
 */
export const getAllTasks = () => request.get('/tasks')

// 任务详情（含完整事件日志）
/**
 * 查任务详情，含完整事件日志。
 *
 * @param {string} id 任务 id。
 * @returns {Promise<object>} 任务对象，events 按时间正序。
 */
export const getTaskDetail = (id) => request.get(`/tasks/${id}`)

// 新增任务
/**
 * 新建任务。
 *
 * @param {object} data 任务字段（projectId / title / assignee / dueDate / dependsOn / milestoneId 等）。
 * @returns {Promise<object>} 创建后的任务（不含事件日志）。
 * @note 权限、日期区间、依赖合法性、里程碑归属都在 mock 层校验。
 */
export const createTask = (data) => request.post('/tasks', data)

// 编辑任务
/**
 * 编辑任务，字段变更会自动写进事件日志。
 *
 * @param {string} id 任务 id。
 * @param {object} data 要更新的字段；含状态时需符合状态机。
 * @returns {Promise<object>} 更新后的任务（不含事件日志）。
 */
export const updateTask = (id, data) => request.put(`/tasks/${id}`, data)

// 删除任务（软删除，数据保留可追溯）
/**
 * 删除任务（软删除，数据保留可追溯）。
 *
 * @param {string} id 任务 id。
 * @returns {Promise<null>} 成功返回 null。
 */
export const deleteTask = (id) => request.delete(`/tasks/${id}`)

// 认领（只能认领 assignee 为空的任务；前置未完成时需 forceStart）
/**
 * 认领任务。
 *
 * @param {string} id 任务 id。
 * @param {string} memberId 认领人 id，会写入任务的 assignee。
 * @param {boolean} [forceStart] 前置任务未完成时是否强制启动，默认 false。
 * @returns {Promise<object>} 认领后的任务。
 * @note 只能认领 assignee 为空的任务。
 */
export const claimTask = (id, memberId, forceStart = false) =>
  request.post(`/tasks/${id}/claim`, { assignee: memberId, forceStart })

// 标记阻塞 / 解除阻塞（标记，不是状态）
/**
 * 标记任务阻塞（是标记，不是状态流转）。
 *
 * @param {string} id 任务 id。
 * @param {string} reason 阻塞原因。
 * @returns {Promise<object>} 更新后的任务。
 */
export const blockTask = (id, reason) => request.post(`/tasks/${id}/block`, { reason })
/**
 * 解除任务阻塞。
 *
 * @param {string} id 任务 id。
 * @returns {Promise<object>} 更新后的任务。
 */
export const unblockTask = (id) => request.post(`/tasks/${id}/unblock`)

// 取消 / 恢复（必须填原因）
/**
 * 取消任务（必须填原因，会写入事件日志）。
 *
 * @param {string} id 任务 id。
 * @param {string} reason 取消原因。
 * @returns {Promise<object>} 更新后的任务。
 */
export const cancelTask = (id, reason) => request.post(`/tasks/${id}/cancel`, { reason })
/**
 * 恢复已取消的任务（按状态机回到待办）。
 *
 * @param {string} id 任务 id。
 * @returns {Promise<object>} 更新后的任务。
 */
export const restoreTask = (id) => request.post(`/tasks/${id}/restore`)
