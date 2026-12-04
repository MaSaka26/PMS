/**
 * src/api/member.js
 * 成员接口：列表（keyword 过滤）、增删改。
 */
import request from './request'

// 成员列表（支持 keyword）
/**
 * 拉取成员列表。
 *
 * @param {object} [params] 查询参数，支持 keyword 模糊搜索。
 * @returns {Promise<Array<object>>} 成员数组（含账号信息）。
 */
export function getMemberList(params = {}) {
  return request.get('/members', { params })
}

// 新增成员
/**
 * 新增成员。
 *
 * @param {object} data 成员资料。
 * @returns {Promise<object>} 创建后的成员。
 * @note 仅管理员或项目经理可新增。
 */
export function createMember(data) {
  return request.post('/members', data)
}

// 编辑成员
/**
 * 编辑成员资料。
 *
 * @param {string} id 成员 id。
 * @param {object} data 要更新的字段。
 * @returns {Promise<object>} 更新后的成员。
 */
export function updateMember(id, data) {
  return request.put(`/members/${id}`, data)
}

// 删除成员
/**
 * 删除成员。
 *
 * @param {string} id 成员 id。
 * @returns {Promise<null>} 成功返回 null。
 */
export function deleteMember(id) {
  return request.delete(`/members/${id}`)
}
