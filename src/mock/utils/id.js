/**
 * src/mock/utils/id.js
 * 兼容层：把 mock 内部旧 import 路径转发到 src/utils/id.js。
 */
// 兼容层：历史 import 路径，统一转发到 src/utils/id.js
export { uid, idOf, idBeforeTail } from '@/utils/id.js'
