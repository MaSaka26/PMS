/**
 * src/utils/my-tasks.js
 * 「我的任务」唯一口径：指派给我（assignee = 当前用户）且未取消的任务；
 * 默认排除已验收，需要看历史时显式传 includeAccepted。
 */
// 侧栏徽标与「我的任务」页面共用同一份口径，避免两处数字不一致。
// 归档项目的任务不算进来；取消的任务不算进来；已验收默认不算进来。
import { getDueLevel } from '@/utils/due'

/** 任务是否已逾期：直接复用 getDueLevel 的逾期判定，避免两处口径不一致。 */
export const isTaskOverdue = (task) => getDueLevel(task?.dueDate, task?.status)?.level === 'overdue'

// tasks: [{ task, projectId }] → 指派给 me 的任务（原样返回 task 对象）
/**
 * 筛出指派给当前用户、且仍然有效的任务。
 *
 * 默认只返回未完成（todo / doing / done），已验收默认排除；
 * 侧栏徽标用默认口径，页面需要查看历史时传 `{ includeAccepted: true }`。
 * 已软删除、已取消的都不算；归档项目的排除由调用方先处理（本函数拿不到项目状态）。
 *
 * @param {Array<{task: object, projectId: string}>} tasks 带项目归属的任务列表。
 * @param {object} me 当前用户，取 id 与 task.assignee 比对。
 * @param {object} [options] 可选配置。
 * @param {boolean} [options.includeAccepted=false] 是否把已验收任务也算进来。
 * @returns {Array<object>} 原样的 task 对象数组；未登录返回空数组。
 */
export function tasksAssignedToMe(tasks, me, { includeAccepted = false } = {}) {
    if (!me?.id) return []
    return (tasks || [])
        .filter(({ task }) =>
            task &&
            !task.deletedAt &&
            task.status !== 'canceled' &&
            task.assignee === me.id &&
            (includeAccepted || task.status !== 'accepted')
        )
        .map(({ task }) => task)
}
