/**
 * src/constants/status.js
 * 项目/任务状态与优先级常量、中文标签。界面步骤条、筛选器、配色都从这里取。
 */
export const PROJECT_STATUS = {
  DRAFT: 'draft',
  PLANNING: 'planning',
  ACTIVE: 'active',
  ACCEPTING: 'accepting',
  ITERATING: 'iterating',
  ARCHIVED: 'archived',
}

export const PROJECT_STATUS_LABEL = {
  draft: '项目立项',
  planning: '项目规划',
  active: '任务执行',
  accepting: '任务验收',
  iterating: '项目迭代/收尾',
  archived: '项目归档',
}

export const PRIORITY = {
  LOW: '低',
  MEDIUM: '中',
  HIGH: '高',
}

export const PRIORITY_ORDER = Object.values(PRIORITY)

export const TASK_STATUS_LABEL = {
  todo: '待办',
  doing: '进行中',
  done: '待验收',
  accepted: '已验收',
  canceled: '已取消',
}

// 状态筛选项：由标签派生，改文案时筛选器自动同步
export const TASK_STATUS_OPTIONS = Object.entries(TASK_STATUS_LABEL).map(([value, label]) => ({
  value,
  label,
}))
