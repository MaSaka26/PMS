/**
 * src/utils/due.js
 * 日期紧急度：diffDays 按本地零点算天数差，getDueLevel 按 overdue/urgent/soon/safe 分级，逾期判定唯一口径。
 */
const DAY = 24 * 60 * 60 * 1000

// YYYY-MM-DD → 本地零点，避免 new Date('YYYY-MM-DD') 被按 UTC 解析导致差一天
/**
 * 把 YYYY-MM-DD 解析成「本地零点」的 Date。
 *
 * @param {string} str 日期字符串，如 2026-12-04。
 * @returns {Date} 对应当天 00:00 的本地时间。
 * @note 不能直接用 new Date('YYYY-MM-DD')（会按 UTC 解析，东八区差一天）；缺月/日时按 1 兜底。
 */
const parseLocalDate = (str) => {
    const [y, m, d] = String(str).split('-').map(Number)
    return new Date(y, (m || 1) - 1, d || 1)
}

// 距截止日期的天数：今天为 0，昨天为 -1，明天为 1
/**
 * 计算距截止日期还有几天（两边都对齐到本地零点，不受时分秒影响）。
 *
 * @param {string} dueDate 截止日期，YYYY-MM-DD。
 * @param {Date} [today] 基准日期，默认现在；传参便于测试固定「今天」。
 * @returns {number} 今天为 0，昨天为 -1，明天为 1。
 */
export const diffDays = (dueDate, today = new Date()) => {
    const due = parseLocalDate(dueDate)
    const base = new Date(today.getFullYear(), today.getMonth(), today.getDate())
    return Math.round((due.getTime() - base.getTime()) / DAY)
}

// 截止紧急度：
//   ≥5 天        绿「轻」
//   3~4 天       黄「缓」
//   0~2 天       红「急」
//   <0 天        亮红→深红渐变「逾」+ 扩散阴影
// 已验收 / 已取消 / 无截止日期 → 不展示
/**
 * 把截止日期折算成紧急度徽标（逾 / 急 / 缓 / 轻）。
 *
 * 阈值：≥5 天「轻」、3~4 天「缓」、0~2 天「急」、<0 天「逾」；
 * 逾期判定全站只认这里，页面徽标与「我的任务」统计共用同一口径。
 *
 * @param {string} dueDate 截止日期，YYYY-MM-DD。
 * @param {string} [status] 任务/里程碑状态；accepted、canceled 视为已终结，不展示徽标。
 * @param {Date} [today] 基准日期，默认现在。
 * @returns {{level: string, char: string, days: number, text: string}|null} 无截止日期或已终结时返回 null。
 */
export const getDueLevel = (dueDate, status, today = new Date()) => {
    if (!dueDate) return null
    if (status === 'accepted' || status === 'canceled') return null

    const days = diffDays(dueDate, today)

    if (days < 0) {
        return { level: 'overdue', char: '逾', days, text: `已逾期 ${-days} 天` }
    }
    if (days <= 2) {
        return { level: 'urgent', char: '急', days, text: days === 0 ? '今天到期' : `距截止 ${days} 天` }
    }
    if (days <= 4) {
        return { level: 'soon', char: '缓', days, text: `距截止 ${days} 天` }
    }
    return { level: 'safe', char: '轻', days, text: `距截止 ${days} 天` }
}
