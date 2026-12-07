// mocks/api/task-write.js
// 任务写接口：新增、编辑、软删除；状态机、权限与事件留痕都在这里。
import Mock from 'mockjs'
import { db, save } from '../db/index.js'
import { syncProjectStatus } from '@/domain/project-status.js'
import {
    diffChanges,
    guardProject,
    logEvent,
    pendingDepsOf,
    REVIEW_TRANSITIONS,
    stripEvents,
    validateDateRange,
    validateDependencies,
    validatePlanDates,
    validateTransition
} from '@/domain/task-rules.js'
import { canReviewTask, isAdmin } from '@/utils/permissions'
import { getCurrentUser } from '../services/auth.js'
import { nowISO, todayLocal } from '@/utils/date'
import { idOf, uid } from '@/utils/id'
import { fail, ok } from '@/utils/response.js'
import { taskContext } from './task-context.js'

/**
 * POST /api/tasks
 * 新建任务。
 *
 * 权限：项目成员或管理员；被指派人必须是本项目成员。
 * 状态规则：待办 = 无人负责，一旦带 assignee 就直接落为进行中。
 * 校验：创建时间 ≤ 截止日期、计划日期不超出项目周期、依赖必须同项目且无环、里程碑必须同项目。
 */
Mock.mock('/api/tasks', 'post', (options) => {
    const body = JSON.parse(options.body)
    const project = db.projects.find((p) => p.id === body.projectId)
    const guard = guardProject(project)
    if (guard) return guard
    if (body.assignee && !project.members.includes(body.assignee)) {
        return fail(400, '被指派人不是该项目的成员')
    }
    const user = getCurrentUser()
    if (!(isAdmin(user) || project.members.includes(user?.id))) {
        return fail(403, '只有项目成员或管理员可以创建任务')
    }
    const createdAt = body.createdAt || todayLocal()
    const plannedStart = body.plannedStart || createdAt
    const dateError = validateDateRange(createdAt, body.dueDate) || validatePlanDates(project, plannedStart, body.dueDate)
    if (dateError) return fail(400, dateError)

    const id = uid('task')
    const depError = validateDependencies(id, project.id, body.dependsOn || [])
    if (depError) return fail(400, depError)
    if (body.milestoneId) {
        const ms = (db.milestones || []).find((m) => m.id === body.milestoneId && !m.deletedAt)
        if (!ms || ms.projectId !== project.id) return fail(400, '里程碑不存在或不属于该项目')
    }

    let status = body.status || (body.assignee ? 'doing' : 'todo')
    if (status === 'todo' && body.assignee) status = 'doing'
    if (!['todo', 'canceled'].includes(status) && !body.assignee) {
        return fail(400, '非待办任务必须有负责人')
    }

    const task = {
        id,
        projectId: body.projectId,
        title: body.title,
        desc: body.desc || '',
        priority: body.priority || '中',
        assignee: body.assignee || '',
        dueDate: body.dueDate || '',
        status,
        createdAt,
        plannedStart,
        dependsOn: [...new Set((body.dependsOn || []).filter(Boolean))],
        milestoneId: body.milestoneId || '',
        createdBy: body.createdBy || user?.id || '',
        blocked: false,
        blockedReason: '',
        blockedAt: null,
        blockedBy: null,
        deletedAt: null,
        extra: body.extra && typeof body.extra === 'object' ? { ...body.extra } : {},
        events: []
    }
    db.tasks.unshift(task)
    logEvent(task, { type: 'created', to: task.status, by: task.createdBy })
    syncProjectStatus(project.id)
    save()
    return ok(stripEvents(task))
})

/**
 * PUT /api/tasks/:id
 * 编辑任务：基本信息、负责人、日期、依赖、里程碑、自定义字段值，以及状态流转。
 *
 * 权限分档与状态机规则由 domain 统一校验；reason / forceStart 不落库到任务字段。
 */
Mock.mock(/\/api\/tasks\/[\w-]+$/, 'put', (options) => {
    const id = idOf(options.url)
    const body = JSON.parse(options.body)
    const idx = db.tasks.findIndex((t) => t.id === id)
    if (idx === -1) return fail(404, '任务不存在')
    const oldTask = db.tasks[idx]
    if (oldTask.deletedAt) return fail(404, '任务不存在')

    const project = db.projects.find((p) => p.id === oldTask.projectId)
    const guard = guardProject(project)
    if (guard) return guard

    const user = getCurrentUser()
    const canManage = canReviewTask(user, project)
    const isCreator = oldTask.createdBy === user?.id
    const isAssignee = oldTask.assignee === user?.id

    if (!canManage && !isCreator && !isAssignee) {
        return fail(403, '没有权限编辑该任务')
    }
    if (
        body.assignee !== undefined &&
        body.assignee !== oldTask.assignee &&
        !canManage &&
        !isCreator
    ) {
        return fail(403, '只有项目负责人、管理员或任务创建人可以改派负责人')
    }

    const nextAssignee = body.assignee !== undefined ? body.assignee : oldTask.assignee
    let nextStatus = body.status !== undefined ? body.status : oldTask.status

    if (nextStatus === 'todo' && nextAssignee) nextStatus = 'doing'
    if (!['todo', 'canceled'].includes(nextStatus) && !nextAssignee) {
        return fail(400, '非待办任务必须有负责人')
    }

    const statusChanged = nextStatus !== oldTask.status

    if (statusChanged && (nextStatus === 'canceled' || oldTask.status === 'canceled')) {
        return fail(400, '请使用「取消任务 / 恢复任务」操作')
    }

    if (statusChanged) {
        const v = validateTransition(oldTask.status, nextStatus)
        if (!v.ok) return fail(400, v.msg)
    }

    if (body.assignee !== undefined && body.assignee && !project.members.includes(body.assignee)) {
        return fail(400, '被指派人不是该项目的成员')
    }

    if (body.milestoneId !== undefined && body.milestoneId) {
        const ms = (db.milestones || []).find(
            (m) => m.id === body.milestoneId && !m.deletedAt
        )
        if (!ms || ms.projectId !== oldTask.projectId) {
            return fail(400, '里程碑不存在或不属于该项目')
        }
    }

    const nextCreatedAt = body.createdAt !== undefined ? body.createdAt : oldTask.createdAt
    const nextDueDate = body.dueDate !== undefined ? body.dueDate : oldTask.dueDate
    const nextPlannedStart = body.plannedStart !== undefined ? body.plannedStart : oldTask.plannedStart
    const dateError = validateDateRange(nextCreatedAt, nextDueDate) || validatePlanDates(project, nextPlannedStart, nextDueDate)
    if (dateError) return fail(400, dateError)

    if (body.dependsOn !== undefined) {
        const depError = validateDependencies(oldTask.id, oldTask.projectId, body.dependsOn)
        if (depError) return fail(400, depError)
    }

    if (statusChanged && oldTask.status === 'todo' && nextStatus === 'doing') {
        const pending = pendingDepsOf(oldTask)
        if (pending.length && !body.forceStart) {
            return fail(409, `前置任务未完成：${pending.map((t) => t.title).join('、')}`)
        }
    }

    if (
        statusChanged &&
        oldTask.status === 'doing' &&
        nextStatus === 'done' &&
        !canManage &&
        !isAssignee
    ) {
        return fail(403, '只有任务负责人、项目负责人或管理员可以提交验收')
    }
    if (statusChanged && oldTask.status === 'todo' && nextStatus === 'doing' && !canManage) {
        return fail(403, '只有项目负责人或管理员可以指派任务')
    }

    const transitionKey = `${oldTask.status}->${nextStatus}`
    if (statusChanged && REVIEW_TRANSITIONS.has(transitionKey) && !canReviewTask(user, project)) {
        return fail(403, '只有项目负责人或管理员可以验收、驳回或重开任务')
    }

    if (statusChanged && ['done->doing', 'accepted->doing'].includes(transitionKey)) {
        if (!String(body.reason || '').trim()) {
            return fail(400, transitionKey === 'accepted->doing' ? '重开任务必须填写原因' : '驳回任务必须填写原因')
        }
    }

    if (oldTask.status === 'doing' && nextStatus === 'done' && oldTask.blocked) {
        return fail(400, '任务处于阻塞状态，请先解除阻塞再提交验收')
    }

    const changes = diffChanges(oldTask, body)

    const patch = { ...body }
    delete patch.reason
    delete patch.forceStart
    if (body.dependsOn !== undefined) {
        patch.dependsOn = [...new Set((body.dependsOn || []).filter(Boolean))]
    }
    if (body.extra !== undefined) {
        patch.extra = body.extra && typeof body.extra === 'object' ? { ...body.extra } : {}
    }
    if (statusChanged) {
        patch.status = nextStatus
        if (nextStatus === 'doing' && oldTask.status === 'accepted') {
            patch.reopenReason = body.reason
            patch.reopenAt = nowISO()
            patch.reopenBy = user?.id || ''
        }
        if (nextStatus === 'doing' && oldTask.status === 'done') {
            patch.rejectReason = body.reason
        }
    }

    db.tasks[idx] = { ...oldTask, ...patch, id }

    if (statusChanged) {
        const typeMap = {
            'doing->done': 'submitted',
            'done->accepted': 'accepted',
            'done->doing': 'rejected',
            'accepted->doing': 'reopened',
            'todo->doing': 'assigned'
        }
        logEvent(db.tasks[idx], {
            type: typeMap[transitionKey] || 'status_changed',
            from: oldTask.status,
            to: nextStatus,
            reason: body.reason
        })
    }

    if (changes.length) {
        logEvent(db.tasks[idx], { type: 'edited', changes })
    }

    syncProjectStatus(oldTask.projectId)
    save()
    return ok(stripEvents(db.tasks[idx]))
})

/**
 * DELETE /api/tasks/:id
 * 删除任务：软删除，打 deletedAt 时间戳，任务与其事件都保留供追溯。
 */
Mock.mock(/\/api\/tasks\/[\w-]+$/, 'delete', (options) => {
    const { task, project, error } = taskContext(idOf(options.url))
    if (error) return error
    const user = getCurrentUser()
    if (!canReviewTask(user, project)) return fail(403, '只有项目负责人或管理员可以删除任务')

    task.deletedAt = nowISO()
    logEvent(task, { type: 'deleted' })
    syncProjectStatus(task.projectId)
    save()
    return ok(null)
})
