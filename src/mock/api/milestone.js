/**
 * src/mock/api/milestone.js
 * 里程碑 mock 接口（5 条）：列表/详情/增/改/删，状态由 domain 汇总。
 */
import Mock from 'mockjs'
import { db, save } from '../db/index.js'
import { canManageProject } from '@/utils/permissions'
import { uid } from '@/utils/id'
import { nowISO, todayLocal } from '@/utils/date.js'
import { fail, ok } from '@/utils/response.js'
import { getCurrentUser } from '../services/auth.js'
import { deriveMilestoneStatus, milestoneDelayDetails } from '@/domain/milestone.js'

const MS_STATUSES = ['todo', 'doing', 'done', 'accepted', 'canceled']

/**
 * 输出用的里程碑浅拷贝。
 *
 * 列表接口会在此基础上叠加推导出来的 status / progress / 延期信息，
 * 先拷贝一层可避免这些计算字段被误写回 db 里的原始对象。
 *
 * @param {object} m 里程碑对象。
 * @returns {object} 与入参字段相同的新对象（浅拷贝，children 等嵌套引用仍共享）。
 */
const stripTasks = (m) => ({ ...m })

// 列表：支持 ?projectId=，附带子任务进度（纯计算，不改数据）
/**
 * GET /api/milestones
 * 里程碑列表：过滤软删除，可用 ?projectId= 限定项目，并附带子任务进度与延期信息。
 *
 * 返回的 status 由 deriveMilestoneStatus 按子任务汇总推导，progress.done 只统计已验收的子任务，
 * delayDays / hasDelay 依据子任务截止日期与今天推算。这些都是纯计算，不写回 db。
 * 本接口不做成员可见性校验。
 *
 * @param {object} options Mock.js 注入的请求对象，含 url / body。
 * @returns {object} 统一响应包 { code, data, msg }，data 为里程碑数组（含 status / progress / delayDays / hasDelay）。
 */
Mock.mock(/\/api\/milestones(\?.*)?$/, 'get', (options) => {
  const url = new URL(options.url, 'http://localhost')
  const projectId = url.searchParams.get('projectId') || ''
  let list = (db.milestones || []).filter((m) => !m.deletedAt)
  if (projectId) list = list.filter((m) => m.projectId === projectId)
  return ok(list.map((m) => {
    const children = (db.tasks || []).filter((t) => t.milestoneId === m.id && !t.deletedAt)
    const status = deriveMilestoneStatus(m, db.tasks || [])
    const delay = milestoneDelayDetails(m, db.tasks || [])
    const done = children.filter((t) => t.status === 'accepted').length
    return { ...stripTasks(m), status, progress: { done, total: children.length }, delayDays: delay.length ? Math.abs(Math.min(...children.filter(t=>t.dueDate).map(t=>new Date(t.dueDate).getTime() - new Date(todayLocal()).getTime()).concat([0])) / 86400000) || 0 : 0, hasDelay: delay.length > 0 }
  }))
})

// 详情：含子任务
/**
 * GET /api/milestones/:id
 * 里程碑详情：返回里程碑本体 + 子任务列表 + 延期明细。
 *
 * 子任务过滤掉软删除的；status 按子任务汇总推导，delay 为拖慢进度的子任务明细（承诺逾期时才有内容）。
 * 软删除的里程碑视作不存在，本接口不做成员可见性校验。
 *
 * @param {object} options Mock.js 注入的请求对象，url 末段为里程碑 id。
 * @returns {object} 统一响应包 { code, data, msg }，data 为 { ...里程碑, status, children, delay }。
 */
Mock.mock(/\/api\/milestones\/[\w-]+$/, 'get', (options) => {
  const id = options.url.split('/').pop()
  const m = (db.milestones || []).find((x) => x.id === id && !x.deletedAt)
  if (!m) return fail(404, '里程碑不存在')
  const children = (db.tasks || []).filter((t) => t.milestoneId === m.id && !t.deletedAt)
  return ok({ ...m, status: deriveMilestoneStatus(m, db.tasks || []), children, delay: milestoneDelayDetails(m, db.tasks || []) })
})

// 新建：仅管理员 / 项目负责人
/**
 * POST /api/milestones
 * 新建里程碑。
 *
 * 权限：必须登录，且是项目负责人或管理员。
 * 校验：标题非空、截止日期不早于开始日期、计划工期是 1-365 的整数（缺省 1 天）。
 * 状态固定从待办起步（之后只能由子任务汇总推导），负责人缺省为当前用户，开始日期缺省为今天。
 *
 * @param {object} options Mock.js 注入的请求对象，body 含 projectId / title / startDate / dueDate / duration 等。
 * @returns {object} 统一响应包 { code, data, msg }，data 为新建的里程碑。
 * @sideEffect push 进 db.milestones 并 save()。
 */
Mock.mock('/api/milestones', 'post', (options) => {
  const user = getCurrentUser()
  if (!user) return fail(401, '请先登录')
  const body = JSON.parse(options.body)
  const project = db.projects.find((p) => p.id === body.projectId)
  if (!project) return fail(404, '项目不存在')
  if (!canManageProject(user, project)) return fail(403, '只有项目负责人或管理员可以新建里程碑')
  const title = String(body.title || '').trim()
  if (!title) return fail(400, '里程碑标题不能为空')
  if (body.dueDate && body.startDate && body.dueDate < body.startDate) return fail(400, '截止日期不能早于开始日期')
  const duration = body.duration === undefined || body.duration === null || body.duration === '' ? 1 : Number(body.duration)
  if (!Number.isInteger(duration) || duration < 1 || duration > 365) return fail(400, '计划工期必须是 1-365 的整数（天）')
  const m = {
    id: uid('ms'), projectId: body.projectId, title,
    desc: String(body.desc || ''), code: String(body.code || ''),
    status: 'todo', owner: body.owner || user.id,
    startDate: body.startDate || todayLocal(), dueDate: body.dueDate || body.startDate || '', duration,
    commitment: body.commitment || null,
    commitHashes: [], deletedAt: null, createdAt: nowISO(), createdBy: user.id
  }
  db.milestones.push(m)
  save()
  return ok(m)
})

// 编辑
/**
 * PUT /api/milestones/:id
 * 编辑里程碑：标题、描述、编号、起止日期、承诺、计划工期。
 *
 * 权限：项目负责人或管理员。
 * 状态机：status 不在这条接口的可改字段里，里程碑状态只能由子任务汇总推导，
 * 以免出现「子任务都没验收但里程碑已验收」的假状态。
 * 传了 title 就必须非空；传了 duration 就必须是 1-365 的整数。
 *
 * @param {object} options Mock.js 注入的请求对象，url 末段为里程碑 id，body 为部分更新字段。
 * @returns {object} 统一响应包 { code, data, msg }，data 为更新后的里程碑（保持库内对象，status 未重算）。
 * @sideEffect 直接修改 db.milestones 中的对象并 save()。
 */
Mock.mock(/\/api\/milestones\/[\w-]+$/, 'put', (options) => {
  const id = options.url.split('/').pop()
  const m = (db.milestones || []).find((x) => x.id === id && !x.deletedAt)
  if (!m) return fail(404, '里程碑不存在')
  const project = db.projects.find((p) => p.id === m.projectId)
  const user = getCurrentUser()
  if (!canManageProject(user, project)) return fail(403, '只有项目负责人或管理员可以编辑里程碑')
  const body = JSON.parse(options.body)
  if (body.title !== undefined) {
    const title = String(body.title).trim()
    if (!title) return fail(400, '里程碑标题不能为空')
    m.title = title
  }
  // status 不在此列：里程碑状态只能由子任务汇总推导（deriveMilestoneStatus），
  // 不允许通过接口手改，否则会出现「子任务没验收但里程碑已验收」的假状态。
  for (const key of ['desc', 'code', 'startDate', 'dueDate', 'commitment']) {
    if (body[key] !== undefined) m[key] = body[key]
  }
  if (body.duration !== undefined) {
    const duration = Number(body.duration)
    if (!Number.isInteger(duration) || duration < 1 || duration > 365) return fail(400, '计划工期必须是 1-365 的整数（天）')
    m.duration = duration
  }
  save()
  return ok(m)
})

// 删除（软删除，子任务解除关联但保留）
/**
 * DELETE /api/milestones/:id
 * 删除里程碑：软删除，打 deletedAt 时间戳。
 *
 * 权限：项目负责人或管理员。
 * 子任务不会被删除，只是解除关联（milestoneId 置空），任务本身继续留在项目里。
 *
 * @param {object} options Mock.js 注入的请求对象，url 末段为里程碑 id。
 * @returns {object} 统一响应包 { code, data: null, msg }。
 * @sideEffect 给里程碑写 deletedAt、清空相关任务的 milestoneId，并 save()。
 */
Mock.mock(/\/api\/milestones\/[\w-]+$/, 'delete', (options) => {
  const id = options.url.split('/').pop()
  const m = (db.milestones || []).find((x) => x.id === id && !x.deletedAt)
  if (!m) return fail(404, '里程碑不存在')
  const project = db.projects.find((p) => p.id === m.projectId)
  const user = getCurrentUser()
  if (!canManageProject(user, project)) return fail(403, '只有项目负责人或管理员可以删除里程碑')
  m.deletedAt = nowISO()
  for (const t of db.tasks || []) if (t.milestoneId === id) t.milestoneId = ''
  save()
  return ok(null)
})
