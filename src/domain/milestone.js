/**
 * src/domain/milestone.js
 * 里程碑纯规则：按子任务汇总里程碑状态、计算延期明细，并让项目阶段推导考虑里程碑维度。
 */
import { PROJECT_STATUS } from '@/constants/status'
import { diffDays } from '@/utils/due'

// 里程碑是一类独立实体（不是任务），状态由它下面的子任务汇总（人只管做任务）。
// 状态与日期分离：逾期完成仍算完成，日期上单独标记。
/**
 * 按里程碑下的子任务汇总出里程碑状态。
 *
 * 优先全已验收 → accepted；存在已取消时先剔除取消项再判；
 * 否则有 done → done、有 doing → doing、全 todo → todo；
 * 没有子任务时保留原状态。逾期不影响状态，由 milestoneDelayDetails 单独标记。
 *
 * @param {object} milestone 里程碑。
 * @param {Array<object>} [tasks] 全量任务（内部按 milestoneId 过滤并排除已删除）。
 * @returns {string} 汇总后的里程碑状态。
 */
export const deriveMilestoneStatus = (milestone, tasks) => {
  const children = (tasks || []).filter((t) => t.milestoneId === milestone?.id && !t.deletedAt)
  if (!children.length) return milestone?.status || 'todo'
  if (children.every((t) => t.status === 'accepted')) return 'accepted'
  if (children.some((t) => t.status === 'canceled')) {
    const active = children.filter((t) => t.status !== 'canceled')
    if (!active.length) return 'canceled'
    if (active.every((t) => t.status === 'accepted')) return 'accepted'
  }
  if (children.some((t) => t.status === 'done')) return 'done'
  if (children.some((t) => t.status === 'doing')) return 'doing'
  if (children.every((t) => t.status === 'todo')) return 'todo'
  return milestone?.status || 'todo'
}

// 里程碑承诺逾期时，列出拖慢进度的子任务：未验收的 + 已验收但自己也逾期的（迟交）。
/**
 * 里程碑已逾期时，列出拖慢进度的子任务明细。
 *
 * 只有承诺日期已过（diffDays < 0）才返回；只挑「未验收」的和「已验收但自身也逾期」的迟交项，
 * 其余已完成任务不再打扰。承诺日期优先取 commitment.dueDate，缺失时兜底 dueDate。
 *
 * @param {object} milestone 里程碑。
 * @param {Array<object>} [tasks] 全量任务（按 milestoneId 过滤，排除已删除与已取消）。
 * @param {Date} [today] 基准日期，默认现在。
 * @returns {Array<object>} 按剩余天数升序的明细；里程碑未逾期返回空数组。
 */
export const milestoneDelayDetails = (milestone, tasks, today = new Date()) => {
  const due = milestone?.commitment?.dueDate || milestone?.dueDate
  if (!due || diffDays(due, today) >= 0) return []
  return (tasks || [])
    .filter((t) => t.milestoneId === milestone?.id && !t.deletedAt && t.status !== 'canceled')
    .map((t) => {
      const days = t.dueDate ? diffDays(t.dueDate, today) : null
      const pending = t.status !== 'accepted'
      return {
        id: t.id,
        title: t.title,
        status: t.status,
        dueDate: t.dueDate,
        days,
        overdue: days !== null && days < 0,
        doneLate: t.status === 'accepted' && days !== null && days < 0,
        pending
      }
    })
    .filter((x) => x.pending || x.doneLate)
    .sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999))
}

// 项目阶段：有里程碑的项目由里程碑汇总；没有里程碑的旧项目保持原任务汇总逻辑。
/**
 * 推导项目阶段：有里程碑按里程碑汇总，没有则退回任务汇总。
 *
 * 每个未取消的里程碑先折算成 deriveMilestoneStatus 的结果，再套用与任务版相同的判定，
 * 保证没有里程碑的老项目行为完全不变。
 *
 * @param {Array<object>} tasks 项目下的任务。
 * @param {Array<object>} [milestones] 项目下的里程碑；为空时按任务口径推导。
 * @returns {string} PROJECT_STATUS 之一。
 */
export const deriveProjectStage = (tasks, milestones = []) => {
  const ms = (milestones || []).filter((m) => !m.deletedAt && m.status !== 'canceled')
  const active = ms.length
    ? ms.map((m) => ({ ...m, status: deriveMilestoneStatus(m, tasks) }))
    : (tasks || []).filter((t) => !t.deletedAt && t.status !== 'canceled')
  if (!active.length) return PROJECT_STATUS.DRAFT
  if (active.every((t) => t.status === 'accepted')) return PROJECT_STATUS.ITERATING
  const hasTodo = active.some((t) => t.status === 'todo')
  const hasDoing = active.some((t) => t.status === 'doing')
  const hasDone = active.some((t) => t.status === 'done')
  if (!hasTodo && !hasDoing && hasDone) return PROJECT_STATUS.ACCEPTING
  if (hasDoing) return PROJECT_STATUS.ACTIVE
  return PROJECT_STATUS.PLANNING
}
