/**
 * src/mock/db/seed/seedData.js
 * 种子装配：SEED_VERSION=19，按内容指纹判定重置，聚合 projects/milestones/tasks/members/users 为 defaultData。
 */
import { seedProjects } from './projects.js'
import { seedMilestones, seedTasks } from './tasks.js'
import { members, users } from './members.js'

// 版本 19：所有种子项目补齐里程碑结构，任务挂到所属里程碑；
// 版本 18：移除 git 种子生成器，开发者 u5 与「PMS 开发记录」项目日期写死；
// 版本 17：里程碑增加独立的「计划工期 duration」，时间线按工期画横条；
// 版本 16 起里程碑已是从任务表拆出的独立 milestones 实体，每条提交的信息保留在里程碑上。
export const SEED_VERSION = 19

// 比对键：只有「种子内容」参与，不含 seedVersion 本身。
// 用户自己改的数据（新建任务、改状态）不在这里，所以不会因为用户操作触发重置。
const SIGNATURE_PAYLOAD = {
    projects: seedProjects,
    tasks: seedTasks,
    milestones: seedMilestones,
    members,
    users,
}

// djb2：足够区分内容差异，且不引第三方依赖（浏览器与 node 里行为一致）
/**
 * 计算种子内容指纹（djb2）。
 *
 * 只用来判断「种子源码是否变了」，不用于安全场景；相同输入必然得到相同结果，
 * 因此浏览器与 node 里算出的值一致。
 *
 * @param {any} value 任意可 JSON 序列化的值。
 * @returns {string} 36 进制指纹字符串。
 * @note 序列化顺序敏感：调整对象里的键顺序也会让指纹变化（同样会触发一次重置，属预期行为）。
 */
function hashSeed(value) {
    const text = JSON.stringify(value)
    let hash = 5381
    for (let i = 0; i < text.length; i++) {
        hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0
    }
    return (hash >>> 0).toString(36)
}

export const SEED_SIGNATURE = hashSeed(SIGNATURE_PAYLOAD)

// 判定是否要把本地数据整份丢掉重来。
// 抽成纯函数放在这里（而不是散在 db/index.js 的 load 里）是为了能被 node:test 覆盖：
// load() 依赖 localStorage，测试里跑不起来，但这条判定本身不碰存储。
// 方向是单向的：只认「代码比本地新」，本地比代码新（拿到缓存的旧 bundle）绝不能刷。
/**
 * 判断本地数据是否需要整份重置为种子数据。
 *
 * 单向判定：只认「本地版本比代码旧」或「版本相同但种子内容指纹不同」，
 * 本地版本比代码新时一律返回 false —— 那是浏览器缓存了旧 bundle，重置会用旧种子抹掉新数据。
 *
 * @param {object|null} data 从 localStorage 读出的数据库快照。
 * @returns {boolean} true 表示应丢弃本地数据、回到 defaultData。
 * @note 纯函数，不读写存储，便于单测；指纹只算种子内容，用户自己改的数据不参与。
 */
export function shouldResetSeed(data) {
    if (!data || !data.seedVersion) return true
    if (data.seedVersion < SEED_VERSION) return true
    // 版本号撞车（不同分支用过同一个数字）时，数字比不出差异，只能比内容指纹
    return data.seedVersion === SEED_VERSION && data.seedSignature !== SEED_SIGNATURE
}

export const defaultData = {
    seedVersion: SEED_VERSION,
    seedSignature: SEED_SIGNATURE,
    projects: seedProjects,
    tasks: seedTasks,
    milestones: seedMilestones,
    fields: [],
    templates: [],
    members,
    users,
}
