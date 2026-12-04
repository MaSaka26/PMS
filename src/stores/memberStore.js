/**
 * src/stores/memberStore.js
 * 成员列表全局缓存与幂等初始化(initMembers)，并提供增删改；userStore 和多个页面共享同一份数据。
 */
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { createIdempotentLoader } from '@/utils/async'
import {
    getMemberList as fetchMemberList,
    createMember as createMemberApi,
    updateMember as updateMemberApi,
    deleteMember as deleteMemberApi
} from '@/api/member'
import { useUserStore } from '@/stores/userStore'

/**
 * 成员 store：全局共享的成员列表缓存（幂等初始化），并提供增删改。
 *
 * 成员列表是全局唯一来源：userStore 恢复登录用户信息时，姓名 / 角色 / 岗位 / 启用状态都取自这里的
 * members 数据；成员管理页与各业务页共用同一份缓存，改动后需要调用方自行 refreshMembers。
 *
 * @returns {object} 含 memberList、initMembers、refreshMembers、memberName 与增删改方法的 store。
 */
export const useMemberStore = defineStore('member', () => {
    const memberList = ref([])
    const userStore = useUserStore()

    // 幂等初始化锁：确保全局只发一次拉取请求
    // 并发调用共享一次拉取；完成后释放，允许后续显式刷新
    /**
     * 拉取并缓存成员列表（幂等）。
     *
     * @returns {Promise<Array<object>>} 成员数组。
     * @sideEffect 覆盖 memberList；并发调用共享同一次请求。
     */
    const initMembers = createIdempotentLoader(async () => {
        memberList.value = (await fetchMemberList()) || []
        return memberList.value
    })

    // 强制全量刷新（成员管理页增删改后可调用）
    /**
     * 强制全量刷新成员列表（不经过幂等锁，可重复调用）。
     *
     * @returns {Promise<Array<object>>} 最新成员数组。
     * @sideEffect 覆盖 memberList。
     */
    const refreshMembers = async () => {
        memberList.value = (await fetchMemberList()) || []
        return memberList.value
    }

    // id -> 姓名（项目卡片、下拉都用）
    /**
     * 按 id 取成员姓名。
     *
     * @param {string} id 成员 id。
     * @returns {string} 姓名；空 id 返回「未指定」，缓存里查不到返回「已删除成员」。
     * @note 只查已缓存的 memberList，不会触发请求。
     */
    const memberName = (id) => {
        if (!id) return '未指定'
        return memberList.value.find((m) => m.id === id)?.name || '已删除成员'
    }

    // 新增：乐观更新
    /**
     * 新增成员。
     *
     * @param {object} data 成员表单数据（name / role / position / email，可选 username / password）。
     * @returns {Promise<object>} 新建出来的成员（列表接口会额外带 username）。
     * @sideEffect 追加到 memberList 末尾；若表单带 username / password，接口会同时开通登录账号。
     */
    const addMember = async (data) => {
        const member = await createMemberApi(data)
        memberList.value.push(member)
        return member
    }

    // 编辑：乐观更新
    /**
     * 编辑成员。
     *
     * @param {string} id 成员 id。
     * @param {object} data 需要更新的字段（含 role / active 等身份相关字段）。
     * @returns {Promise<object>} 更新后的成员。
     * @sideEffect 就地替换 memberList 中的同一 id 项；若改的是当前登录用户，会再调 restoreUserInfo 让角色 / 停用状态立即生效。
     */
    const editMember = async (id, data) => {
        const updated = await updateMemberApi(id, data)
        const idx = memberList.value.findIndex((m) => m.id === id)
        if (idx !== -1) memberList.value[idx] = updated
        // 改的是自己：立即刷新当前用户，角色 / 停用状态马上生效
        if (userStore.userInfo?.id === id) {
            await userStore.restoreUserInfo()
        }
        return updated
    }

    // 删除
    /**
     * 删除成员。
     *
     * @param {string} id 成员 id。
     * @returns {Promise<void>}
     * @sideEffect 从 memberList 移除该项；若删的是当前登录用户，会再调 restoreUserInfo 刷新登录态
     *   （接口本身禁止删除 / 停用自己，这里是兜底）。
     */
    const removeMember = async (id) => {
        await deleteMemberApi(id)
        memberList.value = memberList.value.filter((m) => m.id !== id)
        if (userStore.userInfo?.id === id) {
            await userStore.restoreUserInfo()
        }
    }

    return {
        memberList,
        initMembers,
        refreshMembers,
        memberName,
        addMember,
        editMember,
        removeMember
    }
})