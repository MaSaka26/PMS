/**
 * src/mock/utils/date.js
 * 兼容层：把 mock 内部旧 import 路径转发到 src/utils/date.js。
 */
// 兼容层：mock 内部模块的历史 import 路径，统一转发到 src/utils/date.js
export { todayLocal, nowISO } from '@/utils/date.js'
