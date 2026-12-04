/**
 * src/utils/id.js
 * uid 前缀+时间戳随机 id，以及 idOf / idBeforeTail 从 mock 的 URL 里解析资源 id。
 */
// 通用 id / URL 解析工具，domain 与 mock 共用
/**
 * 生成带前缀的临时 id。
 *
 * @param {string} [prefix] id 前缀，默认 id；用实体类型当前缀便于日志里看清对象。
 * @returns {string} 形如 task_1733278200000_42（时间戳 + 三位随机数）。
 * @note 只服务于 mock 数据，不保证极端并发下绝对唯一。
 */
export function uid(prefix = 'id') {
    return `${prefix}_${Date.now()}_${Math.floor(Math.random() * 1000)}`
}

// /api/tasks/task_1 → task_1
/**
 * 从 mock 请求 URL 里取末段资源 id。
 *
 * @param {string} url 形如 /api/tasks/task_1?x=1 的请求地址。
 * @returns {string} 末段 id，如 task_1（查询串会被丢弃）。
 */
export const idOf = (url) => url.split('?')[0].split('/').pop()

// /api/tasks/task_1/claim → task_1
/**
 * 取 URL 的「倒数第二段」，用于 /tasks/:id/claim 这类子操作路由。
 *
 * @param {string} url 形如 /api/tasks/task_1/claim 的请求地址。
 * @returns {string} 资源 id，如 task_1。
 */
export const idBeforeTail = (url) =>
    url.split('?')[0].split('/').filter(Boolean).slice(-2)[0]
