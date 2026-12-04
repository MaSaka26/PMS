/**
 * src/domain/project-status.js
 * 项目阶段自动推导：按未取消任务状态只进不退地推进 draft→planning→active→accepting→iterating；提供批量规范化入口。
 */
import { PROJECT_STATUS } from '@/constants/status'
import { nowISO } from '@/utils/date'
import { uid } from '@/utils/id'
import { domainServices } from './services.js'
import { deriveProjectStage as deriveWithMilestones } from './milestone.js'

// 阶段只进不退：用序号比较，避免任何任务变化把项目状态拉回去
const STAGE_ORDER = {
  [PROJECT_STATUS.DRAFT]: 0,
  [PROJECT_STATUS.PLANNING]: 1,
  [PROJECT_STATUS.ACTIVE]: 2,
  [PROJECT_STATUS.ACCEPTING]: 3,
  [PROJECT_STATUS.ITERATING]: 4
}

/**
 * 根据项目下的未取消任务推导阶段：
 * 无任务 → 立项；全待办 → 规划；有进行中 → 执行；
 * 无待办/进行中且至少一个待验收 → 验收；全部已验收 → 收尾。
 *
 * @param {Array<object>} tasks 项目下的任务（含已删除/已取消，内部会过滤）。
 * @param {Array<object>} [milestones] 项目下的里程碑；非空时改由 milestone.js 按里程碑汇总。
 * @returns {string} PROJECT_STATUS 之一。
 */
export const deriveProjectStage = (tasks, milestones) => {
  if (Array.isArray(milestones) && milestones.length) {
    return deriveWithMilestones(tasks, milestones)
  }
  const active = (tasks || []).filter((t) => !t.deletedAt && t.status !== 'canceled')
  if (!active.length) return PROJECT_STATUS.DRAFT
  if (active.every((t) => t.status === 'accepted')) return PROJECT_STATUS.ITERATING
  const hasTodo = active.some((t) => t.status === 'todo')
  const hasDoing = active.some((t) => t.status === 'doing')
  const hasDone = active.some((t) => t.status === 'done')
  if (!hasTodo && !hasDoing && hasDone) return PROJECT_STATUS.ACCEPTING
  if (hasDoing) return PROJECT_STATUS.ACTIVE
  return PROJECT_STATUS.PLANNING
}
// 只在推导阶段更高时推进，并留一条项目级事件。
// 显式传 tasks 时完全纯函数：不写库、不记事件、不写日志。
/**
 * 按推导结果推进项目阶段，只进不退。
 *
 * 显式传 tasks 时是纯函数：只改内存里的 project.status，不记事件、不写盘；
 * 不传 tasks 时读注入的存储，并补一条 project_status 项目事件，写盘由调用方负责。
 *
 * @param {object} project 目标项目。
 * @param {Array<object>} [tasks] 任务快照；传入即走纯计算路径。
 * @param {Array<object>} [milestones] 里程碑快照。
 * @returns {boolean} 阶段真的被推进返回 true；已归档、无变化或会回退时为 false。
 * @sideEffect 可能修改 project.status 与 project.events。
 */
const applyDerived = (project, tasks, milestones) => {
  if (!project || project.status === PROJECT_STATUS.ARCHIVED) return false
  const derived = deriveProjectStage(tasks, milestones)
  const currentRank = STAGE_ORDER[project.status] ?? -1
  const derivedRank = STAGE_ORDER[derived] ?? 0
  if (derivedRank <= currentRank) return false
  if (tasks) {
    project.status = derived
    return true
  }
  const { db, getCurrentUser, save } = domainServices()
  const from = project.status
  project.status = derived
  const user = getCurrentUser()
  if (!Array.isArray(project.events)) project.events = []
  project.events.push({
    id: uid('pev'),
    projectId: project.id,
    type: 'project_status',
    by: user?.id || '',
    at: nowISO(),
    from,
    to: derived
  })
  return true
}

// 任务写操作后调用：同步单个项目
/**
 * 任务写操作后同步单个项目的阶段。
 *
 * @param {string} projectId 项目 id。
 * @returns {object|null} 更新后的项目对象；项目不存在返回 null。
 * @sideEffect 阶段有推进时写 localStorage（内部调用 save）。
 */
export const syncProjectStatus = (projectId) => {
  const { db, save } = domainServices()
  const project = db.projects.find((p) => p.id === projectId)
  if (!project) return null
  if (applyDerived(project, null, db.milestones?.filter((m) => m.projectId === projectId))) save()
  return project
}

// 读取项目列表/详情时兜底：批量规范化，只保存一次
/**
 * 读取项目列表/详情前的兜底规范化：批量推进阶段，最多写一次盘。
 *
 * @param {Array<object>} projects 待规范化的项目列表（就地修改）。
 * @sideEffect 任一项目阶段被推进时调用一次 save()。
 */
export const normalizeProjectStatuses = (projects) => {
  const { db, save } = domainServices()
  let changed = false
  for (const project of projects || []) {
    if (applyDerived(project, db.tasks.filter((t) => t.projectId === project.id), db.milestones?.filter((m) => m.projectId === project.id))) changed = true
  }
  if (changed) save()
}
