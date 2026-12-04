/**
 * src/views/project/composables/buildTemplateDraft.js
 * 把项目模板（字段+任务清单+相对日期+依赖）转成可提交的项目草稿。
 */
// 把项目结构提取成「项目模板」草稿：任务按计划开始日排序并计算相对偏移
import { todayLocal } from '@/utils/date'
// 计算两个 YYYY-MM-DD 日期相差的天数（都按本地零点解析，避免时区误差）
const diffDays = (a, b) =>
    Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 86400000)

/**
 * 把项目当前的任务结构提取成可提交的模板草稿。
 *
 * 只纳入未取消的任务，按计划开始日（缺失时退回创建时间）排序；以项目开始日为基准日期，
 * 算出每条任务的相对天偏移与工期，依赖关系只在被纳入的任务之间保留。
 *
 * @param {object} params 参数对象。
 * @param {object} params.project 源项目，取标题、类型、优先级、描述、字段与开始日。
 * @param {Array<object>} params.tasks 项目下的任务列表。
 * @param {Array<object>} [params.enabledProjectFields] 项目未显式配置字段时，用启用的项目字段兜底。
 * @returns {object|null} 模板草稿；没有可纳入的任务时返回 null。
 */
export function buildTemplateDraft({ project, tasks, enabledProjectFields = [] }) {
    const list = (tasks || []).filter((t) => t.status !== 'canceled')
    if (!list.length) return null

    const sorted = [...list].sort((a, b) => {
        const sa = a.plannedStart || a.createdAt || ''
        const sb = b.plannedStart || b.createdAt || ''
        if (sa !== sb) return sa < sb ? -1 : 1
        return (a.createdAt || '') < (b.createdAt || '') ? -1 : 1
    })

    const base =
        project.startDate ||
        sorted[0]?.plannedStart ||
        sorted[0]?.createdAt ||
        todayLocal()

    const included = new Set(list.map((t) => t.id))
    const keyOf = (id) => `t_${id}`

    return {
        name: `${project.title}模板`,
        projectType: project.type || '',
        priority: project.priority || '中',
        description: project.desc || '',
        fieldIds: Array.isArray(project.fieldIds)
            ? [...project.fieldIds]
            : enabledProjectFields.map((f) => f.id),
        enabled: true,
        tasks: sorted.map((t) => {
            const start = t.plannedStart || t.createdAt || base
            return {
                key: keyOf(t.id),
                title: t.title,
                description: t.desc || '',
                priority: t.priority || '中',
                startOffset: Math.max(0, diffDays(base, start)),
                duration: t.dueDate ? Math.max(1, diffDays(start, t.dueDate) + 1) : 1,
                dependsOn: (t.dependsOn || [])
                    .filter((id) => included.has(id))
                    .map(keyOf)
            }
        })
    }
}