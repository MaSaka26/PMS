/**
 * src/mock/api/template.js
 * 模板 mock 接口（5 条）：列表/增删改/套用（按相对日期生成任务与依赖）。
 */
import Mock from 'mockjs'
import { db, save } from '../db/index.js'
import { canManageTemplates, isManager, canManageAccount } from '@/utils/permissions'
import { syncProjectStatus } from '@/domain/project-status.js'
import { logEvent } from '@/domain/task-rules.js'
import { PROJECT_STATUS } from '@/constants/status'
import { nowISO, todayLocal } from '@/utils/date'
import { uid } from '@/utils/id'
import { fail, ok } from '@/utils/response.js'

/**
 * 取模板数组，缺失或类型不对时就地初始化成空数组。
 *
 * @returns {Array<object>} db.templates 的引用（不是副本），调用方可以直接增删改。
 */
const templatesOf = () => (Array.isArray(db.templates) ? db.templates : (db.templates = []))

/**
 * 数字补零到两位，用于拼接 YYYY-MM-DD。
 *
 * @param {number} n 待补零的数字（月 / 日）。
 * @returns {string} 补零后的两位字符串。
 */
const pad = (n) => String(n).padStart(2, '0')

/**
 * 给 YYYY-MM-DD 日期字符串加若干天。
 *
 * @param {string} dateStr 起始日期（YYYY-MM-DD），按本地时间零点解析。
 * @param {number} days 偏移天数，可为负数。
 * @returns {string} 偏移后的日期（YYYY-MM-DD）。
 * @note 用本地时区拼接，避免 toISOString 在 UTC+8 下把日期算早一天。
 */
const addDays = (dateStr, days) => {
  const d = new Date(`${dateStr}T00:00:00`)
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

import { getCurrentUser } from '../services/auth.js'

/**
 * 写接口的统一权限校验：只有管理员或项目经理可以维护模板。
 *
 * @returns {object|null} 无权限时返回可直接作为响应体的 403 包（{ code, data, msg }）；
 *                       有权限返回 null，调用方 `if (denied) return denied` 即可。
 */
const requireManager = () => {
  const user = getCurrentUser()
  if (!canManageTemplates(user)) {
    return { code: 403, data: null, msg: '只有管理员或项目经理可以维护模板' }
  }
  return null
}

/**
 * 规范化模板里的任务清单，保证落库结构统一。
 *
 * 逐项补齐默认值：标识与标题转字符串（标题去首尾空格）、优先级非法回落「中」、
 * 相对开始天数不小于 0、工期至少 1 天、前置列表去重去空，order 按传入顺序重排。
 *
 * @param {Array<object>} tasks 原始任务清单，允许非数组（按空数组处理）。
 * @returns {Array<object>} 规范化后的新数组；入参对象不会被修改。
 */
const normalizeTasks = (tasks) =>
  (Array.isArray(tasks) ? tasks : []).map((t, index) => ({
    key: String(t.key),
    title: String(t.title || '').trim(),
    description: String(t.description || '').trim(),
    priority: ['低', '中', '高'].includes(t.priority) ? t.priority : '中',
    startOffset: Math.max(0, Number(t.startOffset) || 0),
    duration: Math.max(1, Number(t.duration) || 1),
    dependsOn: [...new Set((t.dependsOn || []).filter(Boolean))],
    order: index
  }))

// 模板校验：标题、工期、前置存在性、环检测
/**
 * 校验模板定义是否合法（新增与编辑共用）。
 *
 * 规则：名称非空且不重名；至少一个任务；每个任务要有唯一内部标识（key）与非空标题，
 * 工期 ≥ 1、相对开始天数 ≥ 0；前置任务必须存在且不能依赖自己；前置关系不允许成环。
 *
 * @param {object} body 待校验的模板定义，body.tasks 为任务清单。
 * @param {string} [excludeId] 编辑时传入自身 id，避免和自己重名判重。
 * @returns {string} 合法返回空字符串；不合法返回错误文案。
 */
const validateTemplate = (body, excludeId) => {
  const name = String(body.name || '').trim()
  if (!name) return '模板名称不能为空'
  if (templatesOf().some((t) => t.id !== excludeId && t.name === name)) {
    return '已存在同名模板'
  }

  const tasks = Array.isArray(body.tasks) ? body.tasks : []
  if (!tasks.length) return '至少添加一个任务'

  const keys = new Set()
  for (const t of tasks) {
    const key = String(t.key || '').trim()
    if (!key) return '任务缺少内部标识'
    if (keys.has(key)) return '任务标识重复'
    keys.add(key)
    if (!String(t.title || '').trim()) return '任务标题不能为空'
    if (Number(t.duration) < 1) return '任务工期至少 1 天'
    if (Number(t.startOffset) < 0) return '相对开始天数不能为负数'
  }

  const byKey = new Map(tasks.map((t) => [t.key, t]))
  for (const t of tasks) {
    for (const dep of t.dependsOn || []) {
      if (!keys.has(dep)) return '前置任务不存在'
      if (dep === t.key) return '任务不能依赖自己'
    }
  }

  const visiting = new Set()
  const visited = new Set()
  const hasCycle = (key) => {
    if (visiting.has(key)) return true
    if (visited.has(key)) return false
    visiting.add(key)
    const deps = byKey.get(key)?.dependsOn || []
    for (const dep of deps) {
      if (hasCycle(dep)) return true
    }
    visiting.delete(key)
    visited.add(key)
    return false
  }
  for (const t of tasks) {
    if (hasCycle(t.key)) return '任务前置关系存在循环'
  }

  return ''
}

// ——— 列表 ———
/**
 * GET /api/templates
 * 模板列表：返回全部模板（含已停用的），按记录顺序（新增的在前）。
 *
 * 只读接口，不做权限校验；停用的模板由前端自行区分。
 * 该处理函数不使用请求对象，所以不带 options 参数。
 *
 * @returns {object} 统一响应包 { code, data, msg }，data 为模板数组。
 */
Mock.mock(/\/api\/templates(\?.*)?$/, 'get', () => ok([...templatesOf()]))

// ——— 新增 ———
/**
 * POST /api/templates
 * 新建模板。
 *
 * 只有管理员或项目经理可以操作；先整体走一遍 validateTemplate（名称、任务、前置、环检测）。
 * 优先级非法回落「中」，fieldIds 去重去空，enabled 缺省为启用，创建与更新时间相同。
 *
 * @param {object} options Mock.js 注入的请求对象，body 含 name / projectType / priority / fieldIds / tasks 等。
 * @returns {object} 统一响应包 { code, data, msg }，data 为新建的模板；校验失败返回 400。
 * @sideEffect unshift 进 db.templates 并 save()。
 */
Mock.mock('/api/templates', 'post', (options) => {
  const denied = requireManager()
  if (denied) return denied
  const body = JSON.parse(options.body)
  const error = validateTemplate(body)
  if (error) return fail(400, error)

  const template = {
    id: uid('template'),
    name: String(body.name).trim(),
    projectType: String(body.projectType || '').trim(),
    priority: ['低', '中', '高'].includes(body.priority) ? body.priority : '中',
    description: String(body.description || '').trim(),
    fieldIds: [...new Set((body.fieldIds || []).filter(Boolean))],
    tasks: normalizeTasks(body.tasks),
    enabled: body.enabled !== false,
    createdAt: nowISO(),
    updatedAt: nowISO()
  }
  templatesOf().unshift(template)
  save()
  return ok(template)
})

// ——— 编辑 ———
/**
 * PUT /api/templates/:id
 * 编辑模板。
 *
 * 只有管理员或项目经理可以操作；模板不存在返回 400。
 * 以「旧模板 + 新提交字段」合并后再整体校验：未提交的字段沿用旧值，提交了 tasks 就整体替换任务清单。
 * 名称、描述等会重新 trim，任务清单重新 normalizeTasks，updatedAt 刷新；createdAt 保持不变。
 *
 * @param {object} options Mock.js 注入的请求对象，url 末段为模板 id，body 为部分更新字段。
 * @returns {object} 统一响应包 { code, data, msg }，data 为更新后的模板。
 * @sideEffect 替换 db.templates 中对应项并 save()。
 */
Mock.mock(/\/api\/templates\/[\w-]+$/, 'put', (options) => {
  const denied = requireManager()
  if (denied) return denied
  const id = options.url.split('?')[0].split('/').pop()
  const index = templatesOf().findIndex((t) => t.id === id)
  if (index === -1) return fail(400, '模板不存在')

  const body = JSON.parse(options.body)
  const old = templatesOf()[index]
  const next = { ...old, ...body }
  const error = validateTemplate(next, id)
  if (error) return fail(400, error)

  templatesOf()[index] = {
    ...old,
    name: String(next.name).trim(),
    projectType: String(next.projectType || '').trim(),
    priority: ['低', '中', '高'].includes(next.priority) ? next.priority : '中',
    description: String(next.description || '').trim(),
    fieldIds: [...new Set((next.fieldIds || []).filter(Boolean))],
    tasks: normalizeTasks(next.tasks),
    enabled: next.enabled !== false,
    updatedAt: nowISO()
  }
  save()
  return ok(templatesOf()[index])
})

// ——— 删除：只删模板，不影响已生成项目 ———
/**
 * DELETE /api/templates/:id
 * 删除模板。
 *
 * 只有管理员或项目经理可以操作；模板不存在返回 400。
 * 只删模板本身，已经用模板生成的项目与任务不受影响（二者之间没有引用关系）。
 *
 * @param {object} options Mock.js 注入的请求对象，url 末段为模板 id。
 * @returns {object} 统一响应包 { code, data: null, msg }。
 * @sideEffect 覆盖 db.templates 并 save()。
 */
Mock.mock(/\/api\/templates\/[\w-]+$/, 'delete', (options) => {
  const denied = requireManager()
  if (denied) return denied
  const id = options.url.split('?')[0].split('/').pop()
  const exists = templatesOf().some((t) => t.id === id)
  if (!exists) return fail(400, '模板不存在')
  db.templates = templatesOf().filter((t) => t.id !== id)
  save()
  return ok(null)
})

// ——— 套用模板：一次性生成项目 + 任务 + 前置关系 ———
/**
 * POST /api/templates/:id/apply
 * 套用模板：一次性生成项目 + 任务 + 任务间的前置依赖。
 *
 * 只有管理员或项目经理可以操作；模板必须存在且处于启用状态；必须给出项目开始日期。
 * 项目经理套用模板时负责人必须是自己（管理员可指定他人）；负责人自动并入成员列表。
 * 任务日期按「开始日期 + startOffset」推算，截止日期 = 计划开始 + 工期 - 1 天；
 * 项目结束日期取所有任务里最晚的截止日期。
 * 模板里勾选的项目字段会先与现存、启用中的项目字段求交集，已被删掉的字段不会带给新项目。
 * 生成的任务全部是待办且无负责人，因此项目会从立项推进到规划（而非停在立项）。
 *
 * @param {object} options Mock.js 注入的请求对象，url 形如 /api/templates/template_x/apply，
 *                  body 含 { name?, startDate, PM?, members? }。
 * @returns {object} 统一响应包 { code, data, msg }，data 为新建的项目（任务已写入 db）。
 * @sideEffect 向 db.tasks 追加任务（每个任务带 created 事件）、unshift 项目、同步项目阶段并 save()。
 */
Mock.mock(/\/api\/templates\/[\w-]+\/apply$/, 'post', (options) => {
  const denied = requireManager()
  if (denied) return denied
  const id = options.url.split('?')[0].split('/').filter(Boolean).slice(-2)[0]
  const template = templatesOf().find((t) => t.id === id)
  if (!template) return fail(400, '模板不存在')
  if (!template.enabled) return fail(400, '模板已停用，无法使用')

  const body = JSON.parse(options.body)
  const title = String(body.name || '').trim() || template.name
  const startDate = body.startDate
  if (!startDate) return fail(400, '请选择项目开始日期')

  const user = getCurrentUser()
  const PM = body.PM || user?.id || ''
  if (!PM) return fail(400, '请选择项目负责人')
  if (isManager(user) && !canManageAccount(user) && PM !== user?.id) {
    return fail(400, '项目经理使用模板创建项目时，负责人必须是本人')
  }
  const members = [...new Set([PM, ...(body.members || [])])].filter(Boolean)

  // 只保留仍然存在的项目字段
  const validFieldIds = new Set(
    (db.fields || [])
      .filter((f) => f.targetType === 'project' && f.enabled)
      .map((f) => f.id)
  )
  const fieldIds = (template.fieldIds || []).filter((fid) => validFieldIds.has(fid))

  // 先算任务日期，项目结束日取最晚的截止日期
  const keyToId = new Map()
  const tasks = [...template.tasks]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((t) => {
      const taskId = uid('task')
      keyToId.set(t.key, taskId)
      const plannedStart = addDays(startDate, t.startOffset || 0)
      return {
        id: taskId,
        key: t.key,
        title: t.title,
        description: t.description || '',
        priority: t.priority || '中',
        plannedStart,
        dueDate: addDays(plannedStart, Math.max(1, t.duration || 1) - 1),
        dependsOnKeys: t.dependsOn || []
      }
    })

  const endDate = tasks.reduce(
    (max, t) => (t.dueDate > max ? t.dueDate : max),
    startDate
  )

  const projectId = uid('project')
  const project = {
    id: projectId,
    icon: 'Apple',
    title,
    type: template.projectType || '通用',
    desc: template.description || '',
    priority: template.priority || '中',
    PM,
    members,
    status: PROJECT_STATUS.DRAFT,
    createdAt: todayLocal(),
    startDate,
    endDate,
    closedAt: null,
    closedBy: null,
    // 模板勾选的项目字段：限定该项目表单展示哪些字段
    fieldIds,
    extra: {},
    events: []
  }

  const createdBy = user?.id || PM
  for (const t of tasks) {
    const task = {
      id: t.id,
      projectId,
      title: t.title,
      desc: t.description,
      priority: t.priority,
      assignee: '',
      dueDate: t.dueDate,
      status: 'todo',
      createdAt: todayLocal(),
      plannedStart: t.plannedStart,
      dependsOn: t.dependsOnKeys.map((k) => keyToId.get(k)).filter(Boolean),
      createdBy,
      blocked: false,
      blockedReason: '',
      blockedAt: null,
      blockedBy: null,
      deletedAt: null,
      extra: {},
      events: []
    }
    logEvent(task, { type: 'created', by: createdBy, to: task.status })
    db.tasks.push(task)
  }

  db.projects.unshift(project)
  // 生成的任务默认都是待办，项目应进入「规划」而不是停在「立项」
  syncProjectStatus(project.id)
  save()
  return ok(project)
})