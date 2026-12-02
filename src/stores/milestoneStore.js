/**
 * src/stores/milestoneStore.js
 * 里程碑缓存（projectId 维度）与增删改，提供 refreshProject 让任务变更后重拉。
 */
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { createKeyedIdempotentLoader } from '@/utils/async'
import { getMilestones as fetchMilestones, getMilestone as fetchMilestone, createMilestone as createMilestoneApi, updateMilestone as updateMilestoneApi, deleteMilestone as deleteMilestoneApi } from '@/api/milestone'

export const useMilestoneStore = defineStore('milestone', () => {
  const milestoneMap = ref({})
  const milestoneDetail = ref(null)

  // 按 projectId 隔离：空串代表全量，具体 id 代表单个项目。
  // 用 keyed loader 而不是单 pending 版本，避免并发拉两个项目时互相顶掉返回结果。
  const load = createKeyedIdempotentLoader(async (projectId = '') => {
    const list = await fetchMilestones(projectId ? { projectId } : {}) || []
    for (const m of list) milestoneMap.value[m.id] = m
    return list
  })

  // 看板拉全量；详情页在任务变更后按项目重拉
  const milestoneList = () => load('')
  const refreshProject = (projectId) => load(projectId)

  const openDetail = async (id) => {
    milestoneDetail.value = await fetchMilestone(id)
    return milestoneDetail.value
  }
  const addMilestone = async (data) => {
    const m = await createMilestoneApi(data)
    milestoneMap.value[m.id] = m
    return m
  }
  const editMilestone = async (id, data) => {
    const m = await updateMilestoneApi(id, data)
    milestoneMap.value[id] = { ...milestoneMap.value[id], ...m }
    return m
  }
  const removeMilestone = async (id) => {
    await deleteMilestoneApi(id)
    delete milestoneMap.value[id]
  }
  const ofProject = (projectId) => Object.values(milestoneMap.value).filter((m) => m.projectId === projectId && !m.deletedAt)
  const nameOf = (id) => milestoneMap.value[id]?.title || ''

  return { milestoneMap, milestoneDetail, milestoneList, refreshProject, openDetail, addMilestone, editMilestone, removeMilestone, ofProject, nameOf }
})
