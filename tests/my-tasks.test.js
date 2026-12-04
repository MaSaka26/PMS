import test from 'node:test'
import assert from 'node:assert/strict'
import { tasksAssignedToMe, isTaskOverdue } from '../src/utils/my-tasks.js'

const me = { id: 'u1' }
const task = (over) => ({ id: 'x', status: 'todo', dueDate: '2026-11-01', ...over })
const rows = (arr) => arr.map((t) => ({ task: t, projectId: 'p1' }))

test('我的任务默认排除已验收，可显式包含', () => {
    const tasks = rows([
        task({ id: 'mine', assignee: 'u1' }),
        task({ id: 'mine-done', assignee: 'u1', status: 'accepted' }),
        task({ id: 'others', assignee: 'u2' }),
        task({ id: 'unclaimed', assignee: null, createdBy: 'u1' }),
        task({ id: 'mine-canceled', assignee: 'u1', status: 'canceled' })
    ])
    // 默认是“我的待办”：已验收不算
    assert.deepEqual(tasksAssignedToMe(tasks, me).map(t => t.id), ['mine'])
    // 页面需要查看历史时显式包含已验收
    assert.deepEqual(
        tasksAssignedToMe(tasks, me, { includeAccepted: true }).map(t => t.id),
        ['mine', 'mine-done']
    )
    assert.deepEqual(tasksAssignedToMe(tasks, { id: 'u2' }).map(t => t.id), ['others'])
    assert.deepEqual(tasksAssignedToMe(tasks, null), [])
})

test('逾期判定按截止日期，已验收不算逾期', () => {
    assert.equal(isTaskOverdue(task({ dueDate: '2020-01-01' })), true)
    assert.equal(isTaskOverdue(task({ dueDate: '2020-01-01', status: 'accepted' })), false)
    assert.equal(isTaskOverdue(task({ dueDate: '' })), false)
})
