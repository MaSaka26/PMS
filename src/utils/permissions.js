/**
 * src/utils/permissions.js
 * 全站唯一权限判定：admin/pm/member 全局角色与项目内 PM 授权分离，canManageProject / canReviewTask 等 21 个函数页面和 mock 共用。
 */
// 统一的权限判断：前端页面与 mock 接口共用同一份规则。
// 口径：role 是全局身份，PM 是项目内授权。canManageProject 只认 PM 字段，不认 role 字符串。
import { ROLE } from '@/constants/user'

/** 管理员判定：只看全局角色 role === admin。 */
export const isAdmin = (user) => user?.role === ROLE.ADMIN

/** 管理员或项目经理：只按全局角色判断，不含项目内的 PM 授权。 */
export const isManager = (user) => [ROLE.ADMIN, ROLE.PM].includes(user?.role)

/**
 * 判断用户是否为该项目成员。
 *
 * 只认 project.members 里的 id，与全局角色无关；管理员不一定在成员列表里，
 * 因此不能单独拿它当「有没有权限」的判据。
 *
 * @param {object} user 用户，需含 id。
 * @param {object} project 项目，需含 members 数组。
 * @returns {boolean} 在成员列表中返回 true；任一参数缺失返回 false。
 */
export const isProjectMember = (user, project) =>
    !!user && !!project && (project.members || []).includes(user.id)

// 项目负责人或管理员
/**
 * 能否管理该项目——编辑、删除、验收等敏感操作的总闸。
 *
 * @param {object} user 当前用户，需含 id / role。
 * @param {object} project 目标项目，需含 PM。
 * @returns {boolean} 全局管理员或该项目负责人返回 true。
 */
export const canManageProject = (user, project) =>
    isAdmin(user) || (!!project && project.PM === user?.id)

// 管理员 / 项目经理可创建项目
/** 建项目权限：等价于 isManager（管理员或项目经理）。 */
export const canCreateProject = (user) => isManager(user)

// 项目可见：管理员全局可见，其余看 PM 或成员
/**
 * 项目对当前用户是否可见。
 *
 * @param {object} user 当前用户。
 * @param {object} project 目标项目。
 * @returns {boolean} 管理员、项目负责人或项目成员返回 true。
 */
export const canViewProject = (user, project) =>
    isAdmin(user) || canManageProject(user, project) || isProjectMember(user, project)

// 建任务：管理员或项目成员
/** 建任务权限：管理员或项目成员（只有全局 PM 身份、但不在成员列表里的人不算）。 */
export const canCreateTask = (user, project) => isAdmin(user) || isProjectMember(user, project)

// 指派 / 改派：管理员或项目负责人
/** 指派 / 改派权限：等价于 canManageProject。 */
export const canAssignTask = (user, project) => canManageProject(user, project)

// 任务编辑：管理员 / 项目负责人 / 创建人 / 负责人
/**
 * 能否编辑任务内容。
 *
 * 三类人可改：管得了项目的人、任务的创建人、任务的负责人。
 *
 * @param {object} user 当前用户。
 * @param {object} project 任务所属项目。
 * @param {object} task 目标任务。
 * @returns {boolean} 可编辑返回 true。
 */
export const canEditTask = (user, project, task) =>
    canManageProject(user, project) ||
    task?.createdBy === user?.id ||
    task?.assignee === user?.id

// 任务删除：管理员 / 项目负责人
/** 删除任务权限：等价于 canManageProject，创建人没有删除权。 */
export const canDeleteTask = (user, project) => canManageProject(user, project)

// 验收 / 驳回 / 重开：管理员 / 项目负责人
/** 验收、驳回、重开权限：等价于 canManageProject，负责人不能自己验收自己。 */
export const canReviewTask = (user, project) => canManageProject(user, project)

// 提交验收 / 阻塞 / 解除阻塞：负责人本人、项目负责人或管理员
/**
 * 能否对任务做执行类操作（提交验收 / 标记阻塞 / 解除阻塞）。
 *
 * @param {object} user 当前用户。
 * @param {object} project 任务所属项目。
 * @param {object} task 目标任务。
 * @returns {boolean} 管理员、项目负责人或任务负责人本人返回 true。
 */
export const canOperateTask = (user, project, task) =>
    canManageProject(user, project) || task?.assignee === user?.id

// 取消任务：管理员 / 项目负责人 / 创建人
/**
 * 能否取消任务。
 *
 * @param {object} user 当前用户。
 * @param {object} project 任务所属项目。
 * @param {object} task 目标任务。
 * @returns {boolean} 管理员、项目负责人或任务创建人返回 true（负责人不能单方面取消）。
 */
export const canCancelTask = (user, project, task) =>
    canManageProject(user, project) || task?.createdBy === user?.id

// 字段配置只有管理员可以修改
/** 字段配置维护权限：仅管理员。 */
export const canManageFields = (user) => isAdmin(user)

// 模板由管理员 / 项目经理维护和使用
/** 模板维护权限：管理员或项目经理。 */
export const canManageTemplates = (user) => isManager(user)

// ——— 成员管理 ———
// 新增成员：管理员 / 项目经理
/** 新增成员权限：管理员或项目经理。 */
export const canCreateMember = (user) => isManager(user)

// 编辑成员：admin 改全部；pm 改自己或普通成员；普通成员只改自己
/**
 * 能否编辑某个成员的资料：admin 改全部，pm 改自己或普通成员，普通成员只改自己。
 *
 * @param {object} user 当前用户，需含 id / role。
 * @param {object} target 被编辑的成员，需含 id / role。
 * @returns {boolean} 可编辑返回 true；任一参数缺失返回 false。
 * @note 只管「能不能改资料」，改角色、启停、删号另有更严的判定（见下方）。
 */
export const canEditMember = (user, target) => {
    if (!user || !target) return false
    if (isAdmin(user)) return true
    if (isManager(user)) return user.id === target.id || target.role === ROLE.MEMBER
    return user.id === target.id
}

// 开通账号 / 改角色 / 启停 / 删除成员：仅管理员
/** 账号管理权限：仅管理员。 */
export const canManageAccount = (user) => isAdmin(user)
/** 修改角色权限：仅管理员。 */
export const canChangeRole = (user) => isAdmin(user)
/** 启用 / 停用成员权限：仅管理员。 */
export const canToggleMemberActive = (user) => isAdmin(user)
/** 删除成员权限：仅管理员。 */
export const canDeleteMember = (user) => isAdmin(user)
