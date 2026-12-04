/**
 * src/mock/api/project.js
 * 项目 mock 接口（9 条）：列表/增删改/置顶/移动/关闭/撤销/详情。
 */
import Mock from 'mockjs'
import { db, save } from '../db/index.js'
import { isAdmin, canCreateProject, canManageProject, canViewProject } from '@/utils/permissions'
import { normalizeProjectStatuses, syncProjectStatus } from '@/domain/project-status.js'
import { PROJECT_STATUS } from '@/constants/status'
import { ROLE } from '@/constants/user'
import { nowISO, todayLocal } from '@/utils/date'
import { idBeforeTail, uid } from '@/utils/id'
import { fail, ok } from '@/utils/response.js'

import { getCurrentUser } from '../services/auth.js'

// 项目计划周期校验
/**
 * 校验项目计划周期是否合法。
 *
 * @param {string} startDate 项目开始日期（YYYY-MM-DD），可能为空。
 * @param {string} endDate 项目结束日期（YYYY-MM-DD），可能为空。
 * @returns {string} 合法返回空字符串；不合法返回可直接展示给用户的错误文案。
 * @note 任一端为空时不做校验，允许「只填开始日期」的未排期项目；
 *       比较用字符串字典序，因此要求入参是 YYYY-MM-DD 格式。
 */
const validateProjectDates = (startDate, endDate) =>
  startDate && endDate && endDate < startDate ? '项目结束日期不能早于开始日期' : ''

// 项目级事件（关闭 / 撤销归档 / 换负责人），和任务事件分开存
/**
 * 记录一条项目级事件（关闭 / 撤销归档 / 换负责人）。
 *
 * 与任务事件分开存放：项目事件挂在 project.events 上，只负责写入，读取方按 at 自行排序展示。
 *
 * @param {object} project 目标项目对象；函数直接在其 events 数组末尾追加，不返回新对象。
 * @param {object} event 事件内容。
 * @param {string} event.type 事件类型，如 project_closed / project_reopened / pm_changed。
 * @param {string} [event.reason] 操作原因，仅当调用方传入时落库。
 * @param {string} [event.from] 变更前的值（例如原负责人 id），为空时该字段不落库。
 * @param {string} [event.to] 变更后的值（例如新负责人 id），为空时该字段不落库。
 * @returns {void}
 * @sideEffect 修改入参 project.events；不写盘，调用方需自行 save()。
 */
const logProjectEvent = (project, { type, reason, from, to }) => {
  const user = getCurrentUser()
  if (!Array.isArray(project.events)) project.events = []
  project.events.push({
    id: uid('pev'),
    projectId: project.id,
    type,
    by: user?.id || '',
    at: nowISO(),
    ...(reason ? { reason } : {}),
    ...(from !== undefined ? { from } : {}),
    ...(to !== undefined ? { to } : {})
  })
}

// 列表：支持关键字、分页、归档范围（active=未归档 / archived=已归档 / all=全部）
// 归档不是"搬家"，只是同一份数据的另一个筛选条件
/**
 * GET /api/projects
 * 项目列表：关键字检索 + 分页 + 归档范围 + 置顶泳道筛选，并按当前用户收敛可见范围。
 *
 * 归档只是同一份数据的另一个筛选条件（scope=active 排除已归档、scope=archived 只看已归档、其它值不筛）；
 * pinned 同理（only 只看置顶、exclude 只看普通、其它值不筛）。
 * 非 admin 只能看到自己当负责人或出现在 members 里的项目。
 * 返回前会按任务推导一次项目状态，兜底修正「任务已推进但项目状态落后」的历史数据。
 *
 * @param {object} options Mock.js 注入的请求对象，含 url / body。
 * @returns {object} 统一响应包 { code, data, msg }，data 为 { list: 当前页项目, total: 过滤后总数 }。
 * @sideEffect 状态需要推进时，normalizeProjectStatuses 内部会 save() 一次。
 */
Mock.mock(/\/api\/projects(\?.*)?$/, 'get', (options) => {
  const url = new URL(options.url, 'http://localhost')
  const keyword = (url.searchParams.get('keyword') || '').trim()
  const page = Number(url.searchParams.get('page')) || 1
  const size = Number(url.searchParams.get('size')) || 10
  const scope = url.searchParams.get('scope') || 'active'
  // all：全部；exclude：只看普通项目；only：只看置顶项目
  const pinned = url.searchParams.get('pinned') || 'all'

  let list = db.projects
  if (scope === 'active') list = list.filter((p) => p.status !== PROJECT_STATUS.ARCHIVED)
  else if (scope === 'archived') list = list.filter((p) => p.status === PROJECT_STATUS.ARCHIVED)

  if (pinned === 'only') list = list.filter((p) => !!p.pinned)
  else if (pinned === 'exclude') list = list.filter((p) => !p.pinned)

  // 非项目成员看不到项目（admin 全局可见）
  const user = getCurrentUser()
  if (user && !isAdmin(user)) {
    list = list.filter((p) => p.PM === user.id || (p.members || []).includes(user.id))
  }

  if (keyword) {
    list = list.filter((p) => p.title.includes(keyword) || p.type.includes(keyword))
  }
  // 读取时兜底：把任务已经推进、但项目状态还落后的数据补上
  normalizeProjectStatuses(list)
  const start = (page - 1) * size
  return ok({ list: list.slice(start, start + size), total: list.length })
})

// 新增：新项目状态固定为立项，负责人必须出现在成员里
/**
 * POST /api/projects
 * 新建项目。
 *
 * 权限：只有管理员或项目经理（canCreateProject）能建；项目经理建项目时负责人必须是自己，
 * 以管理员身份建则可以把负责人指定给别人。新项目状态固定为立项（DRAFT），不可在创建时指定。
 * 负责人会自动并入 members 并去重；开始日期缺省取创建日期，结束日期可为空。
 *
 * @param {object} options Mock.js 注入的请求对象，含 url / body（新项目字段）。
 * @returns {object} 统一响应包 { code, data, msg }，data 为新建的完整项目对象。
 * @sideEffect 把项目 unshift 进 db.projects 头部并 save()。
 */
Mock.mock('/api/projects', 'post', (options) => {
  const body = JSON.parse(options.body)
  const user = getCurrentUser()
  if (!canCreateProject(user)) {
    return fail(403, '只有管理员或项目经理可以创建项目')
  }
  if (!body.PM) return fail(400, '请选择项目负责人')
  if (user.role === ROLE.PM && body.PM !== user.id) {
    return fail(403, '项目经理创建项目时，负责人必须是本人')
  }
  const dateError = validateProjectDates(body.startDate, body.endDate)
  if (dateError) return fail(400, dateError)
  const project = {
    id: uid('project'),
    ...body,
    status: PROJECT_STATUS.DRAFT,
    createdAt: body.createdAt || todayLocal(),
    startDate: body.startDate || body.createdAt || todayLocal(),
    endDate: body.endDate || '',
    closedAt: null,
    closedBy: null,
    events: [],
    // 置顶：置顶项目进入独立泳道，不再出现在普通项目泳道
    pinned: false,
    members: [...new Set([body.PM, ...(body.members || [])])].filter(Boolean),
    // 项目自定义字段值：{ [fieldId]: value }
    extra: body.extra && typeof body.extra === 'object' ? { ...body.extra } : {},
  }
  db.projects.unshift(project)
  save()
  return ok(project)
})

// 置顶 / 取消置顶：项目负责人或管理员
/**
 * PUT /api/projects/:id/pin
 * 置顶 / 取消置顶项目：置顶项目进入独立泳道，不再出现在普通项目泳道。
 *
 * 只有项目负责人或管理员（canManageProject）可以操作；body.pinned 按真值转换后写入。
 *
 * @param {object} options Mock.js 注入的请求对象，url 形如 /api/projects/project_x/pin，body 含 { pinned }。
 * @returns {object} 统一响应包 { code, data, msg }，data 为更新后的项目。
 * @sideEffect 修改 db.projects 中对应项目的 pinned 字段并 save()。
 */
Mock.mock(/\/api\/projects\/[\w-]+\/pin$/, 'put', (options) => {
  const id = idBeforeTail(options.url)
  const body = JSON.parse(options.body)
  const project = db.projects.find((p) => p.id === id)
  if (!project) return fail(404, '项目不存在')
  const user = getCurrentUser()
  if (!canManageProject(user, project)) {
    return fail(403, '只有项目负责人或管理员可以置顶项目')
  }
  project.pinned = !!body.pinned
  save()
  return ok(project)
})

// 调整同一泳道内的顺序：与相邻项目交换数组位置
/**
 * PUT /api/projects/:id/move
 * 在同一泳道内上移 / 下移项目：只与相邻项目交换数组位置，跨泳道（置顶 ↔ 普通）不互调。
 *
 * 泳道按 pinned 划分，取的在 db.projects 中的真实下标互换，所以置顶与普通项目交错存储时也不会错位。
 * 已经在泳道两端时直接返回当前项目、不做任何修改。
 *
 * @param {object} options Mock.js 注入的请求对象，body 含 { direction: 'up' | 'down' }。
 * @returns {object} 统一响应包 { code, data, msg }，data 为被移动的项目。
 * @sideEffect 相邻项目存在时交换 db.projects 中的位置并 save()；越界时不写盘。
 */
Mock.mock(/\/api\/projects\/[\w-]+\/move$/, 'put', (options) => {
  const id = idBeforeTail(options.url)
  const body = JSON.parse(options.body)
  const project = db.projects.find((p) => p.id === id)
  if (!project) return fail(404, '项目不存在')
  const user = getCurrentUser()
  if (!canManageProject(user, project)) {
    return fail(403, '只有项目负责人或管理员可以调整项目顺序')
  }
  const lane = db.projects.filter((p) => !!p.pinned === !!project.pinned)
  const pos = lane.findIndex((p) => p.id === id)
  const target = body.direction === 'up' ? pos - 1 : pos + 1
  if (target < 0 || target >= lane.length) return ok(project)
  const a = db.projects.indexOf(lane[pos])
  const b = db.projects.indexOf(lane[target])
  ;[db.projects[a], db.projects[b]] = [db.projects[b], db.projects[a]]
  save()
  return ok(project)
})

// 编辑：已归档项目只读
/**
 * PUT /api/projects/:id
 * 编辑项目基本信息（标题、类型、负责人、成员、计划周期、自定义字段值等）。
 *
 * 权限：项目负责人或管理员可编辑；变更负责人这一步额外只允许管理员。
 * 状态机：已归档项目只读，任何编辑都返回 403。
 * 成员列表只在显式传了 members 时重建，避免「只改负责人」把其他成员冲掉；
 * 换负责人时会单独留一条 pm_changed 事件（交接给谁、何时交接要可追溯）。
 *
 * @param {object} options Mock.js 注入的请求对象，url 末段为项目 id，body 为待更新字段（部分更新）。
 * @returns {object} 统一响应包 { code, data, msg }，data 为更新后的项目。
 * @sideEffect 覆盖 db.projects 中对应项并 save()；换负责人时追加项目事件。
 */
Mock.mock(/\/api\/projects\/\w+$/, 'put', (options) => {
  const id = options.url.split('?')[0].split('/').pop()
  const body = JSON.parse(options.body)
  const index = db.projects.findIndex((p) => p.id === id)
  if (index === -1) return fail(404, '项目不存在')
  const current = db.projects[index]
  const user = getCurrentUser()
  if (!canManageProject(user, current)) {
    return fail(403, '只有项目负责人或管理员可以编辑项目')
  }
  if (!isAdmin(user) && body.PM !== undefined && body.PM !== current.PM) {
    return fail(403, '只有管理员可以变更项目负责人')
  }
  if (current.status === PROJECT_STATUS.ARCHIVED) {
    return fail(403, '项目已归档，仅可查看')
  }
  const nextStart = body.startDate !== undefined ? body.startDate : db.projects[index].startDate
  const nextEnd = body.endDate !== undefined ? body.endDate : db.projects[index].endDate
  const dateError = validateProjectDates(nextStart, nextEnd)
  if (dateError) return fail(400, dateError)

  // 只改负责人、且没传 members 时，不重建成员列表
  // （原写法 members: [...new Set([body.PM, ...(body.members || [])])] 在 members 缺省时
  //   会把整个成员名单压成 [新 PM]，其他人全部掉出项目）
  const nextMembers =
    body.members !== undefined
      ? [...new Set([body.PM, ...body.members])].filter(Boolean)
      : [...new Set([body.PM, ...(db.projects[index].members || [])])].filter(Boolean)

  const prevPM = db.projects[index].PM
  const nextPM = body.PM !== undefined ? body.PM : prevPM
  const pmChanged = nextPM !== prevPM

  db.projects[index] = {
    ...db.projects[index],
    ...body,
    id,
    members: nextMembers,
    extra: body.extra !== undefined
      ? (body.extra && typeof body.extra === 'object' ? { ...body.extra } : {})
      : (db.projects[index].extra || {}),
  }
  // 换负责人单独留一条事件：这条信息比「编辑了项目」重要得多，
  // 交接给谁、什么时候交接的，之后要能查。
  if (pmChanged) {
    logProjectEvent(db.projects[index], {
      type: 'pm_changed',
      from: prevPM,
      to: nextPM,
      reason: body.pmChangeReason || body.reason
    })
  }
  save()
  return ok(db.projects[index])
})

// 删除：项目软删除 + 任务级联软删除（保留数据，供追溯）
/**
 * DELETE /api/projects/:id
 * 删除项目：项目记录直接移除，其下任务改为软删除（打 deletedAt 时间戳），保留数据供追溯。
 *
 * 只有项目负责人或管理员可以删除；已归档项目同样允许删除（本项目没有额外限制）。
 *
 * @param {object} options Mock.js 注入的请求对象，url 末段为项目 id。
 * @returns {object} 统一响应包 { code, data: null, msg }。
 * @sideEffect 从 db.projects 中移除项目、给所属任务打 deletedAt 并 save()。
 */
Mock.mock(/\/api\/projects\/\w+$/, 'delete', (options) => {
  const id = options.url.split('?')[0].split('/').pop()
  const project = db.projects.find((p) => p.id === id)
  if (!project) return fail(404, '项目不存在')
  const user = getCurrentUser()
  if (!canManageProject(user, project)) {
    return fail(403, '只有项目负责人或管理员可以删除项目')
  }
  db.projects = db.projects.filter((p) => p.id !== id)
  const at = nowISO()
  db.tasks.forEach((t) => {
    if (t.projectId === id && !t.deletedAt) t.deletedAt = at
  })
  save()
  return ok(null)
})

// 关闭项目 → 自动进入归档视图
/**
 * POST /api/projects/:id/close
 * 关闭项目：状态改为已归档，关闭时间与关闭人一并落库，项目随之出现在归档视图。
 *
 * 只有项目负责人或管理员可以关闭；已归档的项目再次关闭返回 400。
 * 关闭不会改动任务数据，任务只是随项目一起变为只读。
 *
 * @param {object} options Mock.js 注入的请求对象，body 可选 { reason } 关闭原因，缺省按空对象处理。
 * @returns {object} 统一响应包 { code, data, msg }，data 为关闭后的项目。
 * @sideEffect 修改项目状态 / closedAt / closedBy，追加 project_closed 事件并 save()。
 */
Mock.mock(/\/api\/projects\/\w+\/close$/, 'post', (options) => {
  const id = options.url.split('?')[0].split('/').filter(Boolean).slice(-2)[0]
  const body = JSON.parse(options.body || '{}')
  const project = db.projects.find((p) => p.id === id)
  if (!project) return fail(404, '项目不存在')
  const user = getCurrentUser()
  if (!canManageProject(user, project)) {
    return fail(403, '只有项目负责人或管理员可以关闭项目')
  }
  if (project.status === PROJECT_STATUS.ARCHIVED) return fail(400, '项目已归档')

  project.status = PROJECT_STATUS.ARCHIVED
  project.closedAt = nowISO()
  project.closedBy = user?.id || ''
  logProjectEvent(project, { type: 'project_closed', reason: body.reason })
  save()
  return ok(project)
})

// 撤销归档：项目恢复为执行中，任务原样恢复可编辑（不恢复已软删除的任务）
/**
 * POST /api/projects/:id/reopen
 * 撤销归档：项目先回到立项（DRAFT），清空 close 痕迹，再按现有任务重新推导阶段。
 *
 * 只有项目负责人或管理员可以撤销；未归档的项目返回 400。
 * 任务侧不做恢复动作，已经被软删除的任务仍然是删除状态，其余任务恢复可编辑。
 *
 * @param {object} options Mock.js 注入的请求对象，url 形如 /api/projects/project_x/reopen。
 * @returns {object} 统一响应包 { code, data, msg }，data 为撤销归档后的项目。
 * @sideEffect 修改项目状态并追加 project_reopened 事件，syncProjectStatus 可能再推进状态，最终 save()。
 */
Mock.mock(/\/api\/projects\/\w+\/reopen$/, 'post', (options) => {
  const id = options.url.split('?')[0].split('/').filter(Boolean).slice(-2)[0]
  const project = db.projects.find((p) => p.id === id)
  if (!project) return fail(404, '项目不存在')
  const user = getCurrentUser()
  if (!canManageProject(user, project)) {
    return fail(403, '只有项目负责人或管理员可以撤销归档')
  }
  if (project.status !== PROJECT_STATUS.ARCHIVED) return fail(400, '项目未归档')

  // 回到立项后按任务重新推导，避免固定在“执行中”
  project.status = PROJECT_STATUS.DRAFT
  project.closedAt = null
  project.closedBy = null
  logProjectEvent(project, { type: 'project_reopened' })
  syncProjectStatus(project.id)
  save()
  return ok(project)
})

// 项目详情：非成员不可见（admin 全局可见）
/**
 * GET /api/projects/:id
 * 项目详情：返回单个项目，非项目成员不可见（admin 全局可见）。
 *
 * 返回前会按任务再推导一次状态，避免详情页看到落后于任务进度的项目阶段。
 * 与列表接口不同，这里不写盘，推导结果只影响本次返回的对象。
 *
 * @param {object} options Mock.js 注入的请求对象，url 末段为项目 id。
 * @returns {object} 统一响应包 { code, data, msg }，data 为项目对象（含 events）。
 * @sideEffect 可能通过 syncProjectStatus 推进内存中的项目状态并 save()。
 */
Mock.mock(/\/api\/projects\/[\w-]+$/, 'get', (options) => {
  const id = options.url.split('?')[0].split('/').pop()
  const project = db.projects.find((p) => p.id === id)
  if (!project) return fail(404, '项目不存在')
  const user = getCurrentUser()
  const allowed = canViewProject(user, project)
  if (!allowed) return fail(403, '你不是该项目成员，无权查看')
  syncProjectStatus(project.id)
  return ok(project)
})
