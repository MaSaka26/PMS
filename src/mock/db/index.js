/**
 * src/mock/db/index.js
 * 内存数据库 + localStorage 持久化：按 seedVersion+指纹决定是否重置，db 对象供所有 mock 接口读写，save 统一写盘并在失败时提示。
 */
import { defaultData, shouldResetSeed } from './seed/seedData.js'
import { ElMessage } from 'element-plus'
import { configureDomain } from '@/domain/services.js'

// 写盘失败不能静默：localStorage 满 / 隐私模式禁用 / 配额超限都会抛异常。
// 以前 26 处 save() 无处 catch，用户点了「保存」看到成功提示但刷新后全丢。
let storageFailed = false

/**
 * 把整份内存数据库写入 localStorage。
 *
 * 这是全项目唯一的写盘入口：mock 接口改完 db 后统一调用 save()，最终都会走到这里。
 * 写盘失败不能静默——localStorage 配额已满、浏览器隐私模式禁用存储、或序列化异常时，
 * 用户会看到「保存成功」但刷新后数据全丢，所以这里必须提示一次。
 *
 * @param {object} data 完整的数据库快照（projects / tasks / milestones / fields / templates / members / users）。
 * @returns {boolean} 写入成功返回 true；失败返回 false，并已经向用户弹出错误提示。
 * @sideEffect 写入 localStorage[STORAGE_KEY]；失败时调用 ElMessage.error 与 console.error。
 * @note storageFailed 用来防止连续写盘失败时重复弹窗，只在第一次失败时提示。
 */
const persist = (data) => {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
        storageFailed = false
        return true
    } catch (error) {
        if (!storageFailed) {
            storageFailed = true
            ElMessage.error('本地数据保存失败，请检查浏览器存储权限或空间（本次改动可能不会保留）')
        }
        console.error('[mock] localStorage 写入失败', error)
        return false
    }
}

const STORAGE_KEY = 'pm_mock_db'

/**
 * 深拷贝一份普通 JSON 数据。
 *
 * 种子数据、localStorage 读出的数据都只包含字符串、数字、布尔、数组和普通对象，
 * 用 JSON 序列化做深拷贝足够；这里刻意不引入 structuredClone，避免旧浏览器兼容问题。
 *
 * @template T
 * @param {T} value 要复制的数据。
 * @returns {T} 与入参结构相同、但引用完全独立的新对象。
 * @note 不支持 Date、undefined、函数、Map/Set 等非 JSON 值；当前数据模型不使用这些类型。
 */
function clone(value) {
    return JSON.parse(JSON.stringify(value))
}

/**
 * 从 localStorage 加载数据库；没有数据或需要重置时回退到种子数据。
 *
 * 加载顺序：
 * 1. 没有本地数据 → 直接返回一份种子副本，不写盘（首次 save 时再落盘）。
 * 2. 有本地数据但 shouldResetSeed 判定需要重置 → 用种子覆盖并立即写盘。
 * 3. 数据兼容性修补：补 milestones、补空 tasks、把「待办 + 有负责人」规范成进行中、
 *    给老成员补默认岗位和 active 字段。
 * 4. JSON 解析失败或数据结构异常 → 兜底返回种子副本，避免页面白屏。
 *
 * @returns {object} 可直接供所有 mock 接口读写的数据库对象。
 * @sideEffect 可能调用 persist() 写盘；不会修改传入的种子常量（每次都先 clone）。
 */
function load() {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return clone(defaultData)
    try {
        const data = JSON.parse(raw)
        // 什么时候整份重置（演示项目，不做迁移脚本）：
        // 1. 从没存过 / 没有版本号；
        // 2. 版本号比代码旧 —— 只认「代码更新」这个方向，反过来（本地比代码新，多见于
        //    浏览器拿到缓存里的旧 bundle）绝不能刷，否则会用旧种子把新数据抹掉；
        // 3. 版本号相同但种子内容指纹不同 —— 这就是撞号的兜底：不同分支用过同一个
        //    版本号时数字没法区分，只能比内容。
        // 注意：指纹只算种子源码，用户自己改的数据不参与，所以日常操作不会触发重置。
        // 判定逻辑在 seed/seedData.js 的 shouldResetSeed()，那边有单测覆盖。
        if (shouldResetSeed(data)) {
            const fresh = clone(defaultData)
            persist(fresh)
            return fresh
        }
        // 老数据没有 milestones 字段：补一份种子（方案 A 新增实体）
        if (!Array.isArray(data.milestones)) {
            data.milestones = clone(defaultData.milestones)
            persist(data)
        }
        // tasks 为空（用户删光了所有种子任务），也重新 seed 一份
        if (!Array.isArray(data.tasks) || data.tasks.length === 0) {
            data.tasks = clone(defaultData.tasks)
            persist(data)
        }
        // 规则修正：待办 = 无人负责。历史遗留的“待办 + 负责人”自动视为已开工
        let normalized = false
        for (const t of data.tasks) {
            if (t.status === 'todo' && t.assignee) {
                t.status = 'doing'
                normalized = true
            }
        }
        // 老数据没有岗位字段：给种子成员补一个默认岗位（用户主动清空的不再覆盖）
        const defaultPositions = { u1: '总经理', u2: '项目经理', u3: '前端工程师' }
        for (const m of data.members || []) {
            if (m.position === undefined && defaultPositions[m.id]) {
                m.position = defaultPositions[m.id]
                normalized = true
            }
            // 老数据默认启用
            if (m.active === undefined) {
                m.active = true
                normalized = true
            }
        }
        if (normalized) persist(data)
        return data
    } catch {
        return clone(defaultData)
    }
}

export const db = load()

// 把存储与当前用户注入 domain 层：纯规则不依赖 mock，副作用仍由这里提供
configureDomain({ db, save: () => persist(db) })

/**
 * 保存当前内存数据库。
 *
 * 所有 mock 写接口在修改 db 后都应调用它；调用方不需要关心 localStorage 细节。
 *
 * @returns {boolean} 写盘成功返回 true；失败返回 false（persist 内部已提示用户）。
 * @sideEffect 把当前 db 序列化后写入 localStorage。
 */
export const save = () => persist(db)
