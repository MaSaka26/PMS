/**
 * src/utils/response.js
 * mock 统一响应包 ok / fail（code/data/msg）。
 */
// mock 接口统一响应包
/**
 * 构造 mock 接口的成功响应。
 *
 * @param {any} data 业务数据，删除类接口可传 null。
 * @returns {{code: number, data: any, msg: string}} 统一响应体，code 固定 200。
 */
export const ok = (data) => ({ code: 200, data, msg: 'success' })
/**
 * 构造 mock 接口的失败响应。
 *
 * 响应拦截器把 code !== 200 的包转成 reject(new Error(msg))，所以 msg 必须能直接给用户看。
 *
 * @param {number} code 业务错误码，如 400 / 403 / 404。
 * @param {string} msg 错误文案。
 * @returns {{code: number, data: null, msg: string}} 统一响应体，data 恒为 null。
 */
export const fail = (code, msg) => ({ code, data: null, msg })
