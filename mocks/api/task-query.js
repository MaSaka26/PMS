// mocks/api/task-query.js
// 任务查询接口：列表与详情。
import Mock from 'mockjs'
import { db } from '../db/index.js'
import { stripEvents } from '@/domain/task-rules.js'
import { idOf } from '@/utils/id'
import { fail, ok } from '@/utils/response.js'

/**
 * GET /api/tasks
 * 任务列表：默认过滤掉软删除任务，可按 projectId 限定项目。
 *
 * 传 includeDeleted=1 时才把已删除任务一并返回（用于追溯）；返回体统一去掉事件数组，避免列表过重。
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

/**
 * GET /api/tasks/:id
 * 任务详情：返回任务本体 + 完整事件时间线。
 *
 * 事件按 at 字符串正序排列，只有详情接口会带 events。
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
