// src/views/task/composables/useTaskFlowActions.js
// 任务看板的状态流转、驳回/重开、阻塞、取消/恢复与删除。
import { ElMessage, ElMessageBox } from 'element-plus'
import { useTaskStore } from '@/stores/taskStore'
import { useUserStore } from '@/stores/userStore'
import { canDeleteTask } from '@/utils/permissions'

/**
 * 任务流转与终止类动作。
 *
 * @param {object} options
 * @param {import('vue').Ref<string>} options.currentProjectId 当前项目 id。
 * @param {import('vue').ComputedRef<object|null>} options.currentProject 当前项目。
 * @param {import('vue').ComputedRef<boolean>} options.canReviewCurrentProject 是否有验收/管理权限。
 * @param {(task: object) => boolean} options.canOperateTask 是否可提交/阻塞/解阻。
 * @param {(task: object) => boolean} options.canCancelTask 是否可取消。
 * @param {import('vue').Ref<boolean>} options.canceledOpen 已取消折叠区展开状态。
 */
export function useTaskFlowActions({
    currentProjectId,
    currentProject,
    canReviewCurrentProject,
    canOperateTask,
    canCancelTask,
    canceledOpen
}) {
    const taskStore = useTaskStore()
    const userStore = useUserStore()

    const advanceTask = async (task) => {
        let next = null
        let verb = ''
        if (task.status === 'doing') {
            if (!canOperateTask(task)) {
                ElMessage.warning('只有任务负责人、项目负责人或管理员可以提交验收')
                return
            }
            if (task.blocked) {
                try {
                    await ElMessageBox.confirm(
                        `该任务仍处于阻塞状态（原因：${task.blockedReason || '未填写'}）。\n提交验收将自动解除阻塞，是否继续？`,
                        '提交验收',
                        { type: 'warning', confirmButtonText: '解除并提交', cancelButtonText: '取消' }
                    )
                } catch {
                    return
                }
                try {
                    await taskStore.unblockTask(task.id, currentProjectId.value)
                } catch (error) {
                    ElMessage.error(error.message || '解除阻塞失败，请稍后重试')
                    return
                }
            }
            next = 'done'
            verb = '已提交验收'
        } else if (task.status === 'done') {
            if (!canReviewCurrentProject.value) {
                ElMessage.warning('只有项目负责人或管理员可以验收')
                return
            }
            next = 'accepted'
            verb = '已验收通过'
        }
        if (!next) return
        try {
            await taskStore.moveColumn(task.id, next, currentProjectId.value)
            ElMessage.success(`「${task.title}」${verb}`)
        } catch (error) {
            ElMessage.error(error.message || '状态更新失败')
        }
    }

    const rejectTask = async (task) => {
        if (!canReviewCurrentProject.value) {
            ElMessage.warning('只有项目负责人或管理员可以驳回')
            return
        }
        let reason = ''
        try {
            const { value } = await ElMessageBox.prompt(
                `确定将任务「${task.title}」驳回到"进行中"吗？请填写驳回原因：`,
                '驳回任务',
                {
                    confirmButtonText: '确认驳回',
                    cancelButtonText: '取消',
                    inputPlaceholder: '例如：主图尺寸不符合规范',
                    inputValidator: (val) => (val && val.trim() ? true : '驳回原因不能为空'),
                    inputType: 'textarea'
                }
            )
            reason = value.trim()
        } catch {
            return
        }
        try {
            await taskStore.moveColumn(task.id, 'doing', currentProjectId.value, { reason })
            ElMessage.success(`「${task.title}」已驳回，执行人需重新提交`)
        } catch (error) {
            ElMessage.error(error.message || '驳回失败')
        }
    }

    const reopenTask = async (task) => {
        if (!canReviewCurrentProject.value) {
            ElMessage.warning('只有项目负责人或管理员可以重开任务')
            return
        }
        let reason = ''
        try {
            const { value } = await ElMessageBox.prompt(
                `重开「${task.title}」后，任务会退回"进行中"重新处理。请填写重开原因：`,
                '重开已验收任务',
                {
                    confirmButtonText: '确认重开',
                    cancelButtonText: '取消',
                    inputPlaceholder: '例如：验收后回归发现缺陷 / 需求变更',
                    inputValidator: (val) => (val && val.trim() ? true : '重开原因不能为空'),
                    inputType: 'textarea'
                }
            )
            reason = value.trim()
        } catch {
            return
        }
        try {
            await taskStore.moveColumn(task.id, 'doing', currentProjectId.value, { reason })
            ElMessage.success(`「${task.title}」已重开，退回进行中`)
        } catch (error) {
            ElMessage.error(error.message || '重开失败')
        }
    }

    const blockHandler = async (task) => {
        if (!canOperateTask(task)) {
            ElMessage.warning('只有任务负责人、项目负责人或管理员可以标记阻塞')
            return
        }
        let reason = ''
        try {
            const { value } = await ElMessageBox.prompt(
                `标记「${task.title}」为阻塞后，任务仍在当前泳道，但会带阻塞标记。请填写阻塞原因：`,
                '标记阻塞',
                {
                    confirmButtonText: '标记阻塞',
                    cancelButtonText: '取消',
                    inputPlaceholder: '例如：等待后端订单接口联调',
                    inputValidator: (val) => (val && val.trim() ? true : '阻塞原因不能为空'),
                    inputType: 'textarea'
                }
            )
            reason = value.trim()
        } catch {
            return
        }
        try {
            await taskStore.blockTask(task.id, reason, currentProjectId.value)
            ElMessage.success('已标记阻塞')
        } catch (error) {
            ElMessage.error(error.message || '标记阻塞失败')
        }
    }

    const unblockHandler = async (task) => {
        if (!canOperateTask(task)) {
            ElMessage.warning('只有任务负责人、项目负责人或管理员可以解除阻塞')
            return
        }
        try {
            await taskStore.unblockTask(task.id, currentProjectId.value)
            ElMessage.success('已解除阻塞')
        } catch (error) {
            ElMessage.error(error.message || '解除阻塞失败')
        }
    }

    const cancelHandler = async (task) => {
        if (!canCancelTask(task)) {
            ElMessage.warning('只有项目负责人、管理员或任务创建人可以取消任务')
            return
        }
        let reason = ''
        try {
            const { value } = await ElMessageBox.prompt(
                `取消「${task.title}」后任务会进入"已取消"，不再计入完成率。请填写取消原因：`,
                '取消任务',
                {
                    confirmButtonText: '确认取消',
                    cancelButtonText: '再想想',
                    inputPlaceholder: '例如：需求已砍 / 与其它任务重复',
                    inputValidator: (val) => (val && val.trim() ? true : '取消原因不能为空'),
                    inputType: 'textarea'
                }
            )
            reason = value.trim()
        } catch {
            return
        }
        try {
            await taskStore.cancelTask(task.id, reason, currentProjectId.value)
            ElMessage.success(`「${task.title}」已取消`)
        } catch (error) {
            ElMessage.error(error.message || '取消失败')
        }
    }

    const restoreHandler = async (task) => {
        if (!canReviewCurrentProject.value) {
            ElMessage.warning('只有项目负责人或管理员可以恢复任务')
            return
        }
        try {
            await taskStore.restoreTask(task.id, currentProjectId.value)
            ElMessage.success(`「${task.title}」已恢复到待办`)
            canceledOpen.value = true
        } catch (error) {
            ElMessage.error(error.message || '恢复失败')
        }
    }

    const removeTask = async (task) => {
        if (!canDeleteTask(userStore.userInfo, currentProject.value)) {
            ElMessage.warning('只有项目负责人或管理员可以删除任务')
            return
        }
        try {
            await ElMessageBox.confirm(
                `删除会把「${task.title}」从看板移除，且不可恢复。\n\n如果只是不做了，请改用「取消任务」：任务会进入「已取消」区，之后可以恢复。`,
                '删除任务',
                {
                    type: 'warning',
                    confirmButtonText: '仍然删除',
                    cancelButtonText: '再想想'
                }
            )
        } catch {
            return
        }
        try {
            await taskStore.removeTask(task.id, currentProjectId.value)
            ElMessage.success('任务已删除')
        } catch (error) {
            ElMessage.error(error.message || '删除失败')
        }
    }

    return {
        advanceTask,
        rejectTask,
        reopenTask,
        blockHandler,
        unblockHandler,
        cancelHandler,
        restoreHandler,
        removeTask
    }
}
