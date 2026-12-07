// mocks/api/task-actions.js
// 任务动作接口：认领、阻塞/解除、取消/恢复。
import Mock from 'mockjs'
import { save } from '../db/index.js'
import { syncProjectStatus } from '@/domain/project-status.js'
import { logEvent, pendingDepsOf, stripEvents } from '@/domain/task-rules.js'
import { canReviewTask } from '@/utils/permissions'
import { getCurrentUser } from '../services/auth.js'
import { nowISO } from '@/utils/date'
import { idBeforeTail } from '@/utils/id'
import { fail, ok } from '@/utils/response.js'
import { taskContext } from './task-context.js'

/**
 * POST /api/tasks/:id/claim
 * 认领任务：把无主任务指派给自己，并顺带启动。
 */
Mock.mock(/\/api\/tasks\/[\w-]+\/claim$/, 'post', (options) => {
    const id = idBeforeTail(options.url)
    const body = JSON.parse(options.body)
    const { task, project, error } = taskContext(id)
    if (error) return error
    if (task.assignee) return fail(400, '任务已被指派，无法认领')
    const user = getCurrentUser()
    if (!user) return fail(401, '请先登录')
    if (body.assignee !== user.id) return fail(403, '只能认领任务给自己')
    if (!project.members.includes(body.assignee)) return fail(400, '认领人不是该项目的成员')

    const pending = pendingDepsOf(task)
    if (pending.length && !body.forceStart) {
        return fail(409, `前置任务未完成：${pending.map((t) => t.title).join('、')}`)
    }

    task.assignee = body.assignee
    const from = task.status
    if (task.status === 'todo') task.status = 'doing'
    logEvent(task, { type: 'claimed', from, to: task.status })
    syncProjectStatus(task.projectId)
    save()
    return ok(stripEvents(task))
})

/**
 * POST /api/tasks/:id/block
 * 标记任务阻塞：阻塞是独立标记位，不是状态机里的状态。
 */
Mock.mock(/\/api\/tasks\/[\w-]+\/block$/, 'post', (options) => {
    const id = idBeforeTail(options.url)
    const body = JSON.parse(options.body)
    const { task, project, error } = taskContext(id)
    if (error) return error

    const user = getCurrentUser()
    if (!(canReviewTask(user, project) || task.assignee === user?.id)) {
        return fail(403, '只有任务负责人、项目负责人或管理员可以标记阻塞')
    }
    if (task.status === 'canceled') return fail(400, '已取消的任务不能标记阻塞')
    if (!['todo', 'doing'].includes(task.status)) {
        return fail(400, '只有待办或进行中的任务可以标记阻塞')
    }
    if (task.blocked) return fail(400, '任务已处于阻塞状态')
    const reason = String(body.reason || '').trim()
    if (!reason) return fail(400, '标记阻塞必须填写原因')

    task.blocked = true
    task.blockedReason = reason
    task.blockedAt = nowISO()
    task.blockedBy = user?.id || ''
    logEvent(task, { type: 'blocked', reason })
    save()
    return ok(stripEvents(task))
})

/**
 * POST /api/tasks/:id/unblock
 * 解除任务阻塞：清空阻塞标记与原因，任务状态不变。
 */
Mock.mock(/\/api\/tasks\/[\w-]+\/unblock$/, 'post', (options) => {
    const { task, project, error } = taskContext(idBeforeTail(options.url))
    if (error) return error

    const user = getCurrentUser()
    if (!(canReviewTask(user, project) || task.assignee === user?.id)) {
        return fail(403, '只有任务负责人、项目负责人或管理员可以解除阻塞')
    }
    if (!task.blocked) return fail(400, '任务当前没有阻塞')

    task.blocked = false
    task.blockedReason = ''
    task.blockedAt = null
    task.blockedBy = null
    logEvent(task, { type: 'unblocked' })
    save()
    return ok(stripEvents(task))
})

/**
 * POST /api/tasks/:id/cancel
 * 取消任务：状态置为已取消，并记录原因、时间与操作人，同时清掉阻塞标记。
 */
Mock.mock(/\/api\/tasks\/[\w-]+\/cancel$/, 'post', (options) => {
    const id = idBeforeTail(options.url)
    const body = JSON.parse(options.body)
    const { task, project, error } = taskContext(id)
    if (error) return error

    const user = getCurrentUser()
    const allowed = canReviewTask(user, project) || task.createdBy === user?.id
    if (!allowed) return fail(403, '只有项目负责人、管理员或任务创建人可以取消任务')
    if (task.status === 'accepted') return fail(400, '已验收的任务不能取消，如需返工请使用重开')
    if (task.status === 'canceled') return fail(400, '任务已取消')

    const reason = String(body.reason || '').trim()
    if (!reason) return fail(400, '取消任务必须填写原因')

    const from = task.status
    task.status = 'canceled'
    task.canceledReason = reason
    task.canceledAt = nowISO()
    task.canceledBy = user?.id || ''
    task.blocked = false
    task.blockedReason = ''
    logEvent(task, { type: 'canceled', from, to: 'canceled', reason })
    syncProjectStatus(task.projectId)
    save()
    return ok(stripEvents(task))
})

/**
 * POST /api/tasks/:id/restore
 * 恢复任务：把已取消的任务放回待办，并清空负责人。
 */
Mock.mock(/\/api\/tasks\/[\w-]+\/restore$/, 'post', (options) => {
    const { task, project, error } = taskContext(idBeforeTail(options.url))
    if (error) return error

    const user = getCurrentUser()
    if (!canReviewTask(user, project)) return fail(403, '只有项目负责人或管理员可以恢复任务')
    if (task.status !== 'canceled') return fail(400, '只有已取消的任务可以恢复')

    task.status = 'todo'
    task.assignee = ''
    logEvent(task, { type: 'restored', from: 'canceled', to: 'todo' })
    syncProjectStatus(task.projectId)
    save()
    return ok(stripEvents(task))
})
