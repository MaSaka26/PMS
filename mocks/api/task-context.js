// mocks/api/task-context.js
// 任务写操作的统一上下文：取任务 + 所属项目，并做软删除与归档守卫。
import { db } from '../db/index.js'
import { guardProject } from '@/domain/task-rules.js'
import { fail } from '@/utils/response.js'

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
export const taskContext = (id) => {
    const task = db.tasks.find((t) => t.id === id)
    if (!task || task.deletedAt) return { error: fail(404, '任务不存在') }
    const project = db.projects.find((p) => p.id === task.projectId)
    const error = guardProject(project)
    return error ? { error } : { task, project }
}
