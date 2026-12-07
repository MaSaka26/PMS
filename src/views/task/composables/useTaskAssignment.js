// src/views/task/composables/useTaskAssignment.js
// 任务看板的指派与认领动作，权限判断集中在这里。
import { computed, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useMemberStore } from '@/stores/memberStore'
import { useTaskStore } from '@/stores/taskStore'
import { useUserStore } from '@/stores/userStore'
import { isProjectMember } from '@/utils/permissions'

/**
 * 任务指派 / 认领。
 *
 * @param {object} options
 * @param {import('vue').Ref<string>} options.currentProjectId 当前项目 id。
 * @param {import('vue').ComputedRef<object|null>} options.currentProject 当前项目。
 * @param {import('vue').ComputedRef<boolean>} options.canReviewCurrentProject 是否有验收/管理权限。
 * @param {(task: object) => Array<object>} options.pendingDepsOfTask 查询未完成前置任务。
 */
export function useTaskAssignment({
    currentProjectId,
    currentProject,
    canReviewCurrentProject,
    pendingDepsOfTask
}) {
    const taskStore = useTaskStore()
    const memberStore = useMemberStore()
    const userStore = useUserStore()

    const canClaimThisProject = computed(() =>
        isProjectMember(userStore.userInfo, currentProject.value)
    )

    const assignVisible = ref(false)
    const assigningTask = ref(null)

    const canAssignTask = (task) =>
        task.status === 'todo' && !task.assignee && canReviewCurrentProject.value

    const openAssign = (task) => {
        if (!canReviewCurrentProject.value) {
            ElMessage.warning('只有项目负责人或管理员可以指派任务')
            return
        }
        assigningTask.value = task
        assignVisible.value = true
    }

    const confirmAssign = async (memberId) => {
        const task = assigningTask.value
        if (!task) return
        let forceStart = false
        const pending = pendingDepsOfTask(task)
        if (pending.length) {
            try {
                await ElMessageBox.confirm(
                    `前置任务尚未完成：${pending.map((t) => t.title).join('、')}。\n指派后任务会直接开工，请确认顺序风险。`,
                    '前置任务未完成',
                    { type: 'warning', confirmButtonText: '仍然指派', cancelButtonText: '取消' }
                )
            } catch {
                return
            }
            forceStart = true
        }
        try {
            await taskStore.updateTask(
                task.id,
                { assignee: memberId, forceStart },
                currentProjectId.value
            )
            ElMessage.success(`已指派给${memberStore.memberName(memberId)}`)
            assignVisible.value = false
            assigningTask.value = null
        } catch (error) {
            ElMessage.error(error.message || '指派失败')
        }
    }

    const claimTask = async (task) => {
        const currentUserId = userStore.userInfo?.id
        if (!currentUserId) {
            ElMessage.warning('请先登录')
            return
        }
        if (!canClaimThisProject.value) {
            ElMessage.warning('你不是该项目的成员，无法认领')
            return
        }
        let forceStart = false
        const pending = pendingDepsOfTask(task)
        if (pending.length) {
            try {
                await ElMessageBox.confirm(
                    `前置任务尚未完成：${pending.map((t) => t.title).join('、')}。\n强制认领后仍可继续，但请确认顺序风险。`,
                    '前置任务未完成',
                    { type: 'warning', confirmButtonText: '强制认领', cancelButtonText: '取消' }
                )
            } catch {
                return
            }
            forceStart = true
        }
        try {
            await taskStore.claimTask(task.id, currentUserId, currentProjectId.value, forceStart)
            ElMessage.success(`已认领「${task.title}」，任务自动启动`)
        } catch (error) {
            ElMessage.error(error.message || '认领失败')
        }
    }

    return {
        canClaimThisProject,
        canAssignTask,
        assignVisible,
        assigningTask,
        openAssign,
        confirmAssign,
        claimTask
    }
}
