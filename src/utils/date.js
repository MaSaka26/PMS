/**
 * src/utils/date.js
 * 统一日期口径：todayLocal 用本地时区生成 YYYY-MM-DD（避免 UTC 差一天），nowISO 给事件打 UTC 时间戳。
 */
// 全项目统一的日期口径：本地日期（YYYY-MM-DD），避免 UTC 截断在东八区 00:00–08:00 多算一天逾期。
// 时间戳事件仍用 ISO UTC；这里只处理「哪一天」的语义。

// 本地日期（YYYY-MM-DD），和表单、逾期徽标保持一致
/**
 * 取本地时区的日期字符串（YYYY-MM-DD）。
 *
 * 全项目「今天是哪天」的唯一口径：表单默认值、逾期徽标、任务创建时间都走它，
 * 避免 toISOString() 按 UTC 截断，在东八区 00:00–08:00 多算/少算一天。
 *
 * @param {Date} [date] 要格式化的日期，默认当前时间；传参主要方便测试。
 * @returns {string} 形如 2026-12-04 的本地日期。
 */
export const todayLocal = (date = new Date()) => {
    const p = (n) => String(n).padStart(2, '0')
    return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}

// ISO 时间戳：事件必须带时分秒，否则时间线里分不清先后
/**
 * 取当前时刻的 ISO 字符串，用于给事件打时间戳。
 *
 * @returns {string} UTC ISO 时间，如 2026-12-04T02:10:00.000Z。
 * @note 与 todayLocal 口径不同：这里记录「几点几分」用于排序，判断「哪一天」一律用 todayLocal。
 */
export const nowISO = () => new Date().toISOString()
