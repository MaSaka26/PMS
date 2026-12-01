/**
 * src/api/milestone.js
 * 里程碑接口：列表/详情/增删改（PUT 已在 mock 实现，界面暂无编辑入口）。
 */
import request from './request'

export function getMilestones(params = {}) {
  return request.get('/milestones', { params })
}
export function getMilestone(id) {
  return request.get(`/milestones/${id}`)
}
export function createMilestone(data) {
  return request.post('/milestones', data)
}
export function updateMilestone(id, data) {
  return request.put(`/milestones/${id}`, data)
}
export function deleteMilestone(id) {
  return request.delete(`/milestones/${id}`)
}
