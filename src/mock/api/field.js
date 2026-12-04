/**
 * src/mock/api/field.js
 * 字段配置 mock 接口（5 条）：列表/增/改/删 + 整体重排，仅管理员可写。
 */
import Mock from 'mockjs'
import { db, save } from '../db/index.js'
import { canManageFields } from '@/utils/permissions'
import { uid } from '@/utils/id'
import { fail, ok } from '@/utils/response.js'

// 第一版只服务任务字段；类型保持最小可用集合
const TYPES = ['text', 'textarea', 'number', 'date', 'select']

import { getCurrentUser } from '../services/auth.js'

/**
 * 写接口的统一管理员校验。
 *
 * @returns {object|null} 非管理员时返回可直接作为响应体的 403 包（{ code, data, msg }）；
 *                       管理员返回 null，调用方 `if (denied) return denied` 即可。
 */
const requireAdmin = () => {
  const user = getCurrentUser()
  if (!canManageFields(user)) {
    return { code: 403, data: null, msg: '只有管理员可以修改字段配置' }
  }
  return null
}

/**
 * 取字段配置数组，缺失或类型不对时就地初始化成空数组。
 *
 * @returns {Array<object>} db.fields 的引用（不是副本），调用方可以直接增删改。
 */
const fieldsOf = () => (Array.isArray(db.fields) ? db.fields : (db.fields = []))

/**
 * 规范化单选字段的选项列表：转字符串、去首尾空格、去空值、去重。
 *
 * @param {Array} options 原始选项，允许非数组（返回空数组）。
 * @returns {Array<string>} 清洗后的选项数组。
 */
const normalizeOptions = (options) =>
  Array.isArray(options)
    ? [...new Set(options.map((x) => String(x).trim()).filter(Boolean))]
    : []

/**
 * 按 order 升序返回字段配置的副本。
 *
 * @returns {Array<object>} 排好序的新数组，原 db.fields 顺序不受影响。
 */
const sortedFields = () => [...fieldsOf()].sort((a, b) => a.order - b.order)

/**
 * 校验字段定义是否合法（新增与编辑共用）。
 *
 * 规则：名称非空；类型必须在 TYPES 内；单选字段至少一个选项；
 * 同一 targetType（task / project）内不允许重名，但任务字段与项目字段是两个命名空间，可以同名。
 *
 * @param {object} body 待校验的字段定义。
 * @param {string} [excludeId] 编辑时传入自身 id，避免和自己判重。
 * @returns {string} 合法返回空字符串；不合法返回错误文案。
 */
const validate = (body, excludeId) => {
  const label = String(body.label || '').trim()
  if (!label) return '字段名称不能为空'
  if (body.type && !TYPES.includes(body.type)) return '字段类型不合法'
  if (body.type === 'select' && !normalizeOptions(body.options).length) {
    return '单选字段至少需要一个选项'
  }
  // 任务字段和项目字段是两个命名空间，允许同名；同一对象内不允许重名
  const targetType = body.targetType === 'project' ? 'project' : 'task'
  const duplicated = fieldsOf().some(
    (f) => f.id !== excludeId && f.targetType === targetType && f.label === label
  )
  if (duplicated) return '已存在同名字段'
  return ''
}

// ——— 列表：支持 targetType / enabled 过滤 ———
/**
 * GET /api/fields
 * 字段配置列表：支持 ?targetType=（task / project）与 ?enabled=1（只看启用中）过滤。
 *
 * 结果按 order 升序返回；任务字段和项目字段的 order 各自从 0 开始，所以过滤后会再排一次。
 * 只读接口，不做权限校验。
 *
 * @param {object} options Mock.js 注入的请求对象，含 url / body。
 * @returns {object} 统一响应包 { code, data, msg }，data 为字段配置数组。
 */
Mock.mock(/\/api\/fields(\?.*)?$/, 'get', (options) => {
  const url = new URL(options.url, 'http://localhost')
  const targetType = url.searchParams.get('targetType')
  const enabled = url.searchParams.get('enabled')
  let list = sortedFields()
  if (targetType) list = list.filter((f) => f.targetType === targetType)
  if (enabled === '1') list = list.filter((f) => f.enabled)
  // 过滤后再按 order 排一次：两种对象的 order 各自从 0 开始
  list = [...list].sort((a, b) => a.order - b.order)
  return ok(list)
})

// ——— 排序：整体重排（必须注册在通用 PUT 之前，否则会被 /fields/:id 抢先匹配） ———
/**
 * PUT /api/fields/reorder
 * 整体重排字段顺序：按传入的 id 数组下标依次写入 order，未出现在数组里的字段保持原值。
 *
 * 只有管理员可以操作。路由注册在通用 /fields/:id 之前，否则会被那条规则抢先匹配。
 *
 * @param {object} options Mock.js 注入的请求对象，body 含 { ids: [字段 id 按新顺序排列] }。
 * @returns {object} 统一响应包 { code, data, msg }，data 为重排后的完整字段列表（按 order 升序）。
 * @sideEffect 修改 db.fields 各字段的 order 并 save()。
 */
Mock.mock('/api/fields/reorder', 'put', (options) => {
  const denied = requireAdmin()
  if (denied) return denied
  const body = JSON.parse(options.body)
  const ids = Array.isArray(body.ids) ? body.ids : []
  ids.forEach((id, index) => {
    const field = fieldsOf().find((f) => f.id === id)
    if (field) field.order = index
  })
  save()
  return ok(sortedFields())
})

// ——— 新增 ———
/**
 * POST /api/fields
 * 新增字段配置。
 *
 * 只有管理员可以操作；类型缺省 text，targetType 只认 'project'，其它值一律按 'task' 处理；
 * 非单选类型的 options 会被清空，enabled 缺省为启用。
 * order 只在同一 targetType 内累加（取当前最大值 +1），保证两类字段各自从 0 开始编号。
 *
 * @param {object} options Mock.js 注入的请求对象，body 含 label / type / targetType / required / options 等。
 * @returns {object} 统一响应包 { code, data, msg }，data 为新建的字段；校验失败返回 400。
 * @sideEffect 追加到 db.fields 并 save()。
 */
Mock.mock('/api/fields', 'post', (options) => {
  const denied = requireAdmin()
  if (denied) return denied
  const body = JSON.parse(options.body)
  const type = body.type || 'text'
  const error = validate({ ...body, type })
  if (error) return fail(400, error)

  const targetType = body.targetType === 'project' ? 'project' : 'task'
  // 排序只在同一作用对象内累加
  const maxOrder = fieldsOf()
    .filter((f) => f.targetType === targetType)
    .reduce((max, f) => Math.max(max, f.order ?? 0), -1)
  const field = {
    id: uid('field'),
    label: String(body.label).trim(),
    type,
    targetType,
    required: !!body.required,
    options: type === 'select' ? normalizeOptions(body.options) : [],
    description: String(body.description || '').trim(),
    enabled: body.enabled !== false,
    order: maxOrder + 1
  }
  fieldsOf().push(field)
  save()
  return ok(field)
})

// ——— 编辑 ———
/**
 * PUT /api/fields/:id
 * 编辑字段配置。
 *
 * 只有管理员可以操作；字段不存在返回 400。
 * 类型非法时静默回落到原类型；targetType 一律沿用旧值，不允许通过编辑把任务字段改成项目字段；
 * 非单选类型的 options 会被清空；最后整体走一次 validate（重名会排除自身）。
 *
 * @param {object} options Mock.js 注入的请求对象，url 末段为字段 id，body 为部分更新字段。
 * @returns {object} 统一响应包 { code, data, msg }，data 为更新后的字段定义。
 * @sideEffect 替换 db.fields 中对应项并 save()。
 */
Mock.mock(/\/api\/fields\/[\w-]+$/, 'put', (options) => {
  const denied = requireAdmin()
  if (denied) return denied
  const id = options.url.split('/').pop()
  const idx = fieldsOf().findIndex((f) => f.id === id)
  if (idx === -1) return fail(400, '字段不存在')

  const body = JSON.parse(options.body)
  const old = fieldsOf()[idx]
  const next = { ...old, ...body }
  next.type = TYPES.includes(next.type) ? next.type : old.type
  next.label = String(next.label || '').trim()
  next.required = !!next.required
  next.enabled = next.enabled !== false
  next.description = String(next.description || '').trim()
  next.options = next.type === 'select' ? normalizeOptions(next.options) : []
  next.targetType = old.targetType

  const error = validate(next, id)
  if (error) return fail(400, error)

  fieldsOf()[idx] = next
  save()
  return ok(next)
})

// ——— 删除：只删定义，任务里已填的值保留但不再展示 ———
/**
 * DELETE /api/fields/:id
 * 删除字段定义。
 *
 * 只有管理员可以操作；字段不存在返回 400。
 * 只删定义本身，任务 / 项目里已经填过的值保留在 extra 中，只是表单不再展示。
 * 删除后统一重排 order，避免出现空洞。
 *
 * @param {object} options Mock.js 注入的请求对象，url 末段为字段 id。
 * @returns {object} 统一响应包 { code, data: null, msg }。
 * @sideEffect 覆盖 db.fields 并重排 order，最后 save()。
 */
Mock.mock(/\/api\/fields\/[\w-]+$/, 'delete', (options) => {
  const denied = requireAdmin()
  if (denied) return denied
  const id = options.url.split('/').pop()
  const exists = fieldsOf().some((f) => f.id === id)
  if (!exists) return fail(400, '字段不存在')
  db.fields = fieldsOf().filter((f) => f.id !== id)
  // 删除后重排，避免出现空洞
  sortedFields().forEach((f, index) => {
    f.order = index
  })
  save()
  return ok(null)
})