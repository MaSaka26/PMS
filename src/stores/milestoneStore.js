/**
 * src/stores/milestoneStore.js
 * 里程碑缓存（projectId 维度）与增删改，提供 refreshProject 让任务变更后重拉。
 */
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { createKeyedIdempotentLoader } from '@/utils/async'
import { getMilestones as fetchMilestones, getMilestone as fetchMilestone, createMilestone as createMilestoneApi, updateMilestone as updateMilestoneApi, deleteMilestone as deleteMilestoneApi } from '@/api/milestone'

/**
 * 里程碑 store：以 id 为键缓存里程碑，支持全量 / 按项目幂等加载、详情与增删改。
 *
 * @returns {object} 含 milestoneMap、milestoneDetail、加载与增删改方法的 store。
 */
export const useMilestoneStore = defineStore('milestone', () => {
  const milestoneMap = ref({})
  const milestoneDetail = ref(null)

  // 按 projectId 隔离：空串代表全量，具体 id 代表单个项目。
  // 用 keyed loader 而不是单 pending 版本，避免并发拉两个项目时互相顶掉返回结果。
  /**
   * 加载里程碑并合并进 milestoneMap。
   *
   * 同一个 key 并发调用共享一次请求，结束后释放锁可再次刷新。
   *
   * @param {string} [projectId=''] 项目 id；空字符串表示拉全量。
   * @returns {Promise<Array<object>>} 本次加载到的里程碑数组。
   * @sideEffect 按 id 写入 milestoneMap（只增改不删除，未返回的旧数据会留着）。
   */
  const load = createKeyedIdempotentLoader(async (projectId = '') => {
    const list = await fetchMilestones(projectId ? { projectId } : {}) || []
    for (const m of list) milestoneMap.value[m.id] = m
    return list
  })

  // 看板拉全量；详情页在任务变更后按项目重拉
  /**
   * 拉取全部里程碑（看板用）。
   *
   * @returns {Promise<Array<object>>} 全量里程碑。
   */
  const milestoneList = () => load('')

  /**
   * 按项目重新拉取里程碑（任务变更后调用，让工期 / 进度跟着更新）。
   *
   * @param {string} projectId 项目 id。
   * @returns {Promise<Array<object>>} 该项目的里程碑。
   * @sideEffect 结果合并进 milestoneMap。
   */
  const refreshProject = (projectId) => load(projectId)

  /**
   * 拉取单个里程碑详情。
   *
   * @param {string} id 里程碑 id。
   * @returns {Promise<object>} 详情数据（同时已写入 milestoneDetail）。
   * @sideEffect 覆盖 milestoneDetail。
   */
  const openDetail = async (id) => {
    milestoneDetail.value = await fetchMilestone(id)
    return milestoneDetail.value
  }
  /**
   * 新建里程碑。
   *
   * @param {object} data 里程碑表单数据（projectId / title / 工期等）。
   * @returns {Promise<object>} 新建出来的里程碑。
   * @sideEffect 写入 milestoneMap。
   */
  const addMilestone = async (data) => {
    const m = await createMilestoneApi(data)
    milestoneMap.value[m.id] = m
    return m
  }

  /**
   * 编辑里程碑。
   *
   * @param {string} id 里程碑 id。
   * @param {object} data 需要更新的字段。
   * @returns {Promise<object>} 接口返回的里程碑。
   * @sideEffect 与缓存中的旧对象合并后写回 milestoneMap（返回值字段不全时也不会丢字段）。
   */
  const editMilestone = async (id, data) => {
    const m = await updateMilestoneApi(id, data)
    milestoneMap.value[id] = { ...milestoneMap.value[id], ...m }
    return m
  }

  /**
   * 删除里程碑。
   *
   * @param {string} id 里程碑 id。
   * @returns {Promise<void>}
   * @sideEffect 从 milestoneMap 移除该项。
   */
  const removeMilestone = async (id) => {
    await deleteMilestoneApi(id)
    delete milestoneMap.value[id]
  }

  /**
   * 取某个项目下未删除的里程碑（从缓存过滤，不触发请求）。
   *
   * @param {string} projectId 项目 id。
   * @returns {Array<object>} 里程碑数组；缓存为空时返回空数组。
   */
  const ofProject = (projectId) => Object.values(milestoneMap.value).filter((m) => m.projectId === projectId && !m.deletedAt)

  /**
   * 按 id 取里程碑标题。
   *
   * @param {string} id 里程碑 id。
   * @returns {string} 标题；未加载或不存在返回空字符串。
   */
  const nameOf = (id) => milestoneMap.value[id]?.title || ''

  return { milestoneMap, milestoneDetail, milestoneList, refreshProject, openDetail, addMilestone, editMilestone, removeMilestone, ofProject, nameOf }
})
