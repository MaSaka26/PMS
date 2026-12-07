// src/views/task/composables/useTaskBoardActions.js
// 任务看板动作聚合：共享依赖/权限，具体指派与流转拆到两个子 composable。
import { useTaskStore } from '@/stores/taskStore'
import { useUserStore } from '@/stores/userStore'
import {
    canCancelTask as canCancel,
    canOperateTask as canOperate
} from '@/utils/permissions'
import { useTaskAssignment } from './useTaskAssignment'
import { useTaskFlowActions } from './useTaskFlowActions'

// 待验收 / 已验收都视为前置任务已完成
const DEP_DONE = ['done', 'accepted']

/**
 * 任务看板的全部操作与权限判断。
 *
 * 页面只保留数据加载、筛选和弹窗状态，这里负责「能不能做」以及具体动作。
 */
export function useTaskBoardActions({
    currentProjectId,
    currentProject,
    canReviewCurrentProject,
    canceledOpen
}) {
    const taskStore = useTaskStore()
    const userStore = useUserStore()

    const canOperateTask = (task) => canOperate(userStore.userInfo, currentProject.value, task)
    const canCancelTask = (task) => canCancel(userStore.userInfo, currentProject.value, task)

    const projectTasks = () => taskStore.taskMap?.[currentProjectId.value] || []

    const pendingDepsOfTask = (task) => {
        const list = projectTasks()
        return (task.dependsOn || [])
            .map((id) => list.find((t) => t.id === id))
            .filter((t) => t && !DEP_DONE.includes(t.status))
    }

    const depsInfoOf = (task) => {
        const ids = task.dependsOn || []
        if (!ids.length) return null
        const list = projectTasks()
        const names = ids.map((id) => list.find((t) => t.id === id)?.title).filter(Boolean)
        return { total: ids.length, pending: pendingDepsOfTask(task).length, names }
    }

    const assignment = useTaskAssignment({
        currentProjectId,
        currentProject,
        canReviewCurrentProject,
        pendingDepsOfTask
    })

    const flow = useTaskFlowActions({
        currentProjectId,
        currentProject,
        canReviewCurrentProject,
        canOperateTask,
        canCancelTask,
        canceledOpen
    })

    return {
        canOperateTask,
        canCancelTask,
        depsInfoOf,
        ...assignment,
        ...flow
    }
}
