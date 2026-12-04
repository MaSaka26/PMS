/**
 * src/mock/api/task.js
 * 任务 mock 接口（10 条）：列表/详情/增删改/认领/阻塞/取消/恢复，状态流转走 domain 状态机。
 */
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
import { isAdmin, canReviewTask } from '@/utils/permissions'
import { getCurrentUser } from '../services/auth.js'
import { nowISO, todayLocal } from '@/utils/date'
import { idBeforeTail, idOf, uid } from '@/utils/id'
import { fail, ok } from '@/utils/response.js'

// 详情类写操作的统一前置：取任务 + 所属项目，并做软删除与归档守卫。
// 返回 { task, project } 或 { error }，调用方拿 error 直接 return。
/**
 * 详情类写操作的统一前置：取任务 + 所属项目，并做软删除与归档守卫。
 *
 * 任务不存在或已软删除时直接给 404；项目侧由 guardProject 判定（归档项目只读等）。
 *
 * @param {string} id 任务 id。
 * @returns {{ task?: object, project?: object, error?: object }} 成功时返回 { task, project }；
 *          失败时返回 { error }，调用方直接 `if (error) return error` 即可。
 * @note 不修改任何数据，也不写盘。
 */
const taskContext = (id) => {
  const task = db.tasks.find((t) => t.id === id)
  if (!task || task.deletedAt) return { error: fail(404, '任务不存在') }
  const project = db.projects.find((p) => p.id === task.projectId)
  const error = guardProject(project)
  return error ? { error } : { task, project }
}

// ——— 列表：过滤软删除，支持 projectId ———
/**
 * GET /api/tasks
 * 任务列表：默认过滤掉软删除任务，可按 projectId 限定项目。
 *
 * 传 includeDeleted=1 时才把已删除任务一并返回（用于追溯）；返回体统一去掉事件数组，避免列表过重。
 * 本接口不按项目成员做可见性过滤，也不做归档项目的只读限制。
 *
 * @param {object} options Mock.js 注入的请求对象，含 url / body。
 * @returns {object} 统一响应包 { code, data, msg }，data 为任务数组（不含 events）。
 */
Mock.mock(/\/api\/tasks(\?.*)?$/, 'get', (options) => {
  const url = new URL(options.url, 'http://localhost')
  const projectId = url.searchParams.get('projectId')
  const includeDeleted = url.searchParams.get('includeDeleted') === '1'
  let list = db.tasks.filter((t) => includeDeleted || !t.deletedAt)
  if (projectId) list = list.filter((t) => t.projectId === projectId)
  return ok(list.map(stripEvents))
})

// ——— 详情：返回任务 + 完整事件（按时间正序） ———
/**
 * GET /api/tasks/:id
 * 任务详情：返回任务本体 + 完整事件时间线。
 *
 * 事件按 at 字符串正序排列（ISO 时间可直接按字典序比较），只有详情接口会带 events。
 * 该接口不做软删除与项目归档校验，仅按 id 查任务。
 *
 * @param {object} options Mock.js 注入的请求对象，url 末段为任务 id。
 * @returns {object} 统一响应包 { code, data, msg }，data 为任务对象（events 已排序）。
 */
Mock.mock(/\/api\/tasks\/[\w-]+$/, 'get', (options) => {
  const id = idOf(options.url)
  const task = db.tasks.find((t) => t.id === id)
  if (!task) return fail(404, '任务不存在')
  return ok({
    ...task,
    events: [...(task.events || [])].sort((a, b) => String(a.at).localeCompare(String(b.at)))
  })
})

// ——— 新增 ———
/**
 * POST /api/tasks
 * 新建任务。
 *
 * 权限：项目成员或管理员；被指派人必须是本项目成员。
 * 状态规则：待办 = 无人负责，一旦带 assignee 就直接落为进行中；除待办 / 已取消外必须有负责人。
 * 校验：创建时间 ≤ 截止日期、计划日期不超出项目周期、依赖必须同项目且无环、
 * 里程碑必须属于当前项目（软删除的里程碑视为不存在）。
 *
 * @param {object} options Mock.js 注入的请求对象，body 为任务字段（title / projectId / assignee 等）。
 * @returns {object} 统一响应包 { code, data, msg }，data 为创建后的任务（不含 events）。
 * @sideEffect unshift 进 db.tasks、追加 created 事件、同步项目阶段并 save()。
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
  // 方案 A：任务可挂到同项目里程碑下；旧数据 milestoneId 缺省为空
  if (body.milestoneId) {
    const ms = (db.milestones || []).find((m) => m.id === body.milestoneId && !m.deletedAt)
    if (!ms || ms.projectId !== project.id) return fail(400, '里程碑不存在或不属于该项目')
  }

  // 待办 = 无人负责；一旦指派负责人，直接视为开工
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
    // 自定义字段的值：{ [fieldId]: value }
    extra: body.extra && typeof body.extra === 'object' ? { ...body.extra } : {},
    events: []
  }
  db.tasks.unshift(task)
  logEvent(task, { type: 'created', to: task.status, by: task.createdBy })
  syncProjectStatus(project.id)
  save()
  return ok(stripEvents(task))
})

// ——— 编辑：状态机 + 权限 + 事件留痕 ———
/**
 * PUT /api/tasks/:id
 * 编辑任务：基本信息、负责人、日期、依赖、里程碑、自定义字段值，以及状态流转。
 *
 * 权限分档：基本信息改动需要管理员 / 项目负责人 / 创建人 / 负责人之一；
 * 改派负责人只允许管理员 / 项目负责人 / 创建人；从待办直接指派仅项目负责人或管理员；
 * 提交验收（doing→done）要求任务负责人 / 项目负责人 / 管理员；验收、驳回、重开只给项目负责人或管理员。
 * 状态机：状态变化必须通过 validateTransition；取消 / 恢复必须走专用接口，不能混在普通编辑里；
 * 驳回与重开必须填原因；阻塞中的任务必须先解除阻塞才能提交验收；
 * 待办启动时若前置未完成，需要 body.forceStart 才能强行开始。
 * 事件留痕：状态变化记一条状态事件，字段变化另记一条 edited 事件，两条互不混淆。
 *
 * @param {object} options Mock.js 注入的请求对象，url 末段为任务 id，body 为部分更新字段（可含 reason / forceStart）。
 * @returns {object} 统一响应包 { code, data, msg }，data 为更新后的任务（不含 events）。
 * @sideEffect 覆盖 db.tasks 中对应项、追加事件、同步项目阶段并 save()；reason / forceStart 不落库到任务字段。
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

  // 基本信息编辑：管理员 / 项目负责人 / 创建人 / 负责人
  if (!canManage && !isCreator && !isAssignee) {
    return fail(403, '没有权限编辑该任务')
  }
  // 改派负责人：管理员 / 项目负责人 / 创建人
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

  // 待办 = 无人负责；给待办指派负责人，等同于直接开工
  if (nextStatus === 'todo' && nextAssignee) nextStatus = 'doing'
  // 除待办、已取消外，任务必须有负责人
  if (!['todo', 'canceled'].includes(nextStatus) && !nextAssignee) {
    return fail(400, '非待办任务必须有负责人')
  }

  const statusChanged = nextStatus !== oldTask.status

  // 取消/恢复走专用接口，避免和普通编辑混在一起
  if (statusChanged && (nextStatus === 'canceled' || oldTask.status === 'canceled')) {
    return fail(400, '请使用「取消任务 / 恢复任务」操作')
  }

  // 状态流转校验
  if (statusChanged) {
    const v = validateTransition(oldTask.status, nextStatus)
    if (!v.ok) return fail(400, v.msg)
  }

  // 改派校验
  if (body.assignee !== undefined && body.assignee && !project.members.includes(body.assignee)) {
    return fail(400, '被指派人不是该项目的成员')
  }

  // 里程碑必须属于任务所在项目，防止编辑时把任务挂到别的项目里程碑下
  if (body.milestoneId !== undefined && body.milestoneId) {
    const ms = (db.milestones || []).find(
      (m) => m.id === body.milestoneId && !m.deletedAt
    )
    if (!ms || ms.projectId !== oldTask.projectId) {
      return fail(400, '里程碑不存在或不属于该项目')
    }
  }

  // 日期区间校验：创建时间可改（回溯），但截止日期不能早于它
  const nextCreatedAt = body.createdAt !== undefined ? body.createdAt : oldTask.createdAt
  const nextDueDate = body.dueDate !== undefined ? body.dueDate : oldTask.dueDate
  const nextPlannedStart = body.plannedStart !== undefined ? body.plannedStart : oldTask.plannedStart
  const dateError = validateDateRange(nextCreatedAt, nextDueDate) || validatePlanDates(project, nextPlannedStart, nextDueDate)
  if (dateError) return fail(400, dateError)

  // 依赖：同项目、非自身、无环
  if (body.dependsOn !== undefined) {
    const depError = validateDependencies(oldTask.id, oldTask.projectId, body.dependsOn)
    if (depError) return fail(400, depError)
  }

  // 前置未完成时，从待办启动需要显式强制
  if (statusChanged && oldTask.status === 'todo' && nextStatus === 'doing') {
    const pending = pendingDepsOf(oldTask)
    if (pending.length && !body.forceStart) {
      return fail(409, `前置任务未完成：${pending.map((t) => t.title).join('、')}`)
    }
  }

  // 提交验收：任务负责人、项目负责人或管理员
  if (
    statusChanged &&
    oldTask.status === 'doing' &&
    nextStatus === 'done' &&
    !canManage &&
    !isAssignee
  ) {
    return fail(403, '只有任务负责人、项目负责人或管理员可以提交验收')
  }
  // 编辑里直接指派（待办 → 进行中）：仅项目负责人或管理员
  if (statusChanged && oldTask.status === 'todo' && nextStatus === 'doing' && !canManage) {
    return fail(403, '只有项目负责人或管理员可以指派任务')
  }

  // 验收 / 驳回 / 重开：仅项目负责人（PM）或 admin
  const transitionKey = `${oldTask.status}->${nextStatus}`
  if (statusChanged && REVIEW_TRANSITIONS.has(transitionKey) && !canReviewTask(user, project)) {
    return fail(403, '只有项目负责人或管理员可以验收、驳回或重开任务')
  }

  // 必填原因：驳回、重开
  if (statusChanged && ['done->doing', 'accepted->doing'].includes(transitionKey)) {
    if (!String(body.reason || '').trim()) {
      return fail(400, transitionKey === 'accepted->doing' ? '重开任务必须填写原因' : '驳回任务必须填写原因')
    }
  }

  // 阻塞中的任务不能直接提交验收：先解除阻塞，再提交
  if (oldTask.status === 'doing' && nextStatus === 'done' && oldTask.blocked) {
    return fail(400, '任务处于阻塞状态，请先解除阻塞再提交验收')
  }

  // 计算字段变化（独立成 edited 事件，不和状态事件混）
  const changes = diffChanges(oldTask, body)

  const patch = { ...body }
  delete patch.reason
  delete patch.forceStart
  if (body.dependsOn !== undefined) {
    patch.dependsOn = [...new Set((body.dependsOn || []).filter(Boolean))]
  }
  if (body.extra !== undefined) {
    // 整体替换：表单会带上旧值，停用/删除字段的历史值不会被误清空
    patch.extra = body.extra && typeof body.extra === 'object' ? { ...body.extra } : {}
  }
  if (statusChanged) {
    patch.status = nextStatus
    // 兼容卡片上的快速展示字段
    if (statusChanged && nextStatus === 'doing' && oldTask.status === 'accepted') {
      patch.reopenReason = body.reason
      patch.reopenAt = nowISO()
      patch.reopenBy = user?.id || ''
    }
    if (statusChanged && nextStatus === 'doing' && oldTask.status === 'done') {
      patch.rejectReason = body.reason
    }
  }

  db.tasks[idx] = { ...oldTask, ...patch, id }

  // 状态事件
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

  // 字段编辑事件（状态变化同时改了字段时，两条事件各记各的）
  if (changes.length) {
    logEvent(db.tasks[idx], { type: 'edited', changes })
  }

  syncProjectStatus(oldTask.projectId)
  save()
  return ok(stripEvents(db.tasks[idx]))
})

// ——— 删除：软删除（保留数据与事件，供追溯） ———
/**
 * DELETE /api/tasks/:id
 * 删除任务：软删除，打 deletedAt 时间戳，任务与其事件都保留供追溯。
 *
 * 前置守卫走 taskContext（不存在 / 已删除 → 404，归档项目 → 拒绝），
 * 权限仅项目负责人或管理员。
 *
 * @param {object} options Mock.js 注入的请求对象，url 末段为任务 id。
 * @returns {object} 统一响应包 { code, data: null, msg }。
 * @sideEffect 给任务写 deletedAt、追加 deleted 事件、同步项目阶段并 save()。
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

// ——— 认领：assignee 为空才能认领，认领人必须是项目成员 ———
/**
 * POST /api/tasks/:id/claim
 * 认领任务：把无主任务指派给自己，并顺带启动。
 *
 * 只允许认领 assignee 为空的任务；只能认领给自己（body.assignee 必须等于当前登录用户），
 * 且认领人必须是项目成员。待办状态会在认领后直接变成进行中。
 * 前置任务未完成时，认领（等于启动）需要 body.forceStart 才能强行开始。
 *
 * @param {object} options Mock.js 注入的请求对象，url 形如 /api/tasks/task_x/claim，body 含 { assignee, forceStart }。
 * @returns {object} 统一响应包 { code, data, msg }，data 为认领后的任务（不含 events）。
 * @sideEffect 写 assignee / status、追加 claimed 事件、同步项目阶段并 save()。
 */
Mock.mock(/\/api\/tasks\/[\w-]+\/claim$/, 'post', (options) => {
  // url 形如 /api/tasks/task_seed_2/claim，取倒数第二段才是任务 id
  const id = idBeforeTail(options.url)
  const body = JSON.parse(options.body)
  const { task, project, error } = taskContext(id)
  if (error) return error
  if (task.assignee) return fail(400, '任务已被指派，无法认领')
  const user = getCurrentUser()
  if (!user) return fail(401, '请先登录')
  if (body.assignee !== user.id) return fail(403, '只能认领任务给自己')
  if (!project.members.includes(body.assignee)) return fail(400, '认领人不是该项目的成员')

  // 前置未完成时，认领（即启动）需要显式强制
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

// ——— 阻塞 / 解除阻塞：是标记，不是状态 ———
/**
 * POST /api/tasks/:id/block
 * 标记任务阻塞：阻塞是独立标记位，不是状态机里的状态，任务仍保留原 status。
 *
 * 只有任务负责人 / 项目负责人 / 管理员可以标记；已取消的任务不能标记，
 * 且只有待办与进行中的任务可标记（待验收 / 已验收的执行已结束，问题请走驳回）；
 * 重复标记直接报错，原因必填。
 *
 * @param {object} options Mock.js 注入的请求对象，url 形如 /api/tasks/task_x/block，body 含 { reason }。
 * @returns {object} 统一响应包 { code, data, msg }，data 为标记后的任务（不含 events）。
 * @sideEffect 写 blocked / blockedReason / blockedAt / blockedBy，追加 blocked 事件并 save()。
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
  // 阻塞只作用于执行阶段：待验收/已验收的任务执行已结束，发现问题请走驳回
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
 *
 * 只有任务负责人 / 项目负责人 / 管理员可以操作；任务当前不在阻塞状态时返回 400。
 *
 * @param {object} options Mock.js 注入的请求对象，url 形如 /api/tasks/task_x/unblock。
 * @returns {object} 统一响应包 { code, data, msg }，data 为解除后的任务（不含 events）。
 * @sideEffect 清空 blocked / blockedReason / blockedAt / blockedBy，追加 unblocked 事件并 save()。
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

// ——— 取消 / 恢复 ———
/**
 * POST /api/tasks/:id/cancel
 * 取消任务：状态置为已取消，并记录原因、时间与操作人，同时顺手清掉阻塞标记。
 *
 * 只有项目负责人 / 管理员 / 任务创建人可以取消；已验收的任务不能取消（要返工请走重开），
 * 已取消的再取消返回 400；取消原因必填。
 *
 * @param {object} options Mock.js 注入的请求对象，url 形如 /api/tasks/task_x/cancel，body 含 { reason }。
 * @returns {object} 统一响应包 { code, data, msg }，data 为取消后的任务（不含 events）。
 * @sideEffect 写 status / canceledReason / canceledAt / canceledBy 并清空阻塞，追加 canceled 事件，同步项目阶段后 save()。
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
 * 恢复任务：把已取消的任务放回待办，并清空负责人（待办 = 无人负责），重新进入任务池等待认领。
 *
 * 只有项目负责人或管理员可以恢复；非已取消状态返回 400。
 *
 * @param {object} options Mock.js 注入的请求对象，url 形如 /api/tasks/task_x/restore。
 * @returns {object} 统一响应包 { code, data, msg }，data 为恢复后的任务（不含 events）。
 * @sideEffect 写 status / assignee，追加 restored 事件，同步项目阶段后 save()。
 */
Mock.mock(/\/api\/tasks\/[\w-]+\/restore$/, 'post', (options) => {
  const { task, project, error } = taskContext(idBeforeTail(options.url))
  if (error) return error

  const user = getCurrentUser()
  if (!canReviewTask(user, project)) return fail(403, '只有项目负责人或管理员可以恢复任务')
  if (task.status !== 'canceled') return fail(400, '只有已取消的任务可以恢复')

  // 待办 = 无人负责：恢复时清空负责人，回到任务池重新认领
  task.status = 'todo'
  task.assignee = ''
  logEvent(task, { type: 'restored', from: 'canceled', to: 'todo' })
  syncProjectStatus(task.projectId)
  save()
  return ok(stripEvents(task))
})