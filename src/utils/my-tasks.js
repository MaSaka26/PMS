/**
 * src/utils/my-tasks.js
 * 「我的任务」唯一口径：只看指派给我（assignee = 当前用户）且未取消的任务；侧栏徽标与页面共用。
 */
// 侧栏徽标与「我的任务」页面共用同一份口径，避免两处数字不一致。
// 归档项目的任务不算进来；取消的任务不算进来。
import { getDueLevel } from '@/utils/due'

export const isTaskOverdue = (task) => getDueLevel(task?.dueDate, task?.status)?.level === 'overdue'

// tasks: [{ task, projectId }] → 指派给 me 的任务（原样返回 task 对象）
export function tasksAssignedToMe(tasks, me) {
    if (!me?.id) return []
    return (tasks || [])
        .filter(({ task }) => task && !task.deletedAt && task.status !== 'canceled' && task.assignee === me.id)
        .map(({ task }) => task)
}
