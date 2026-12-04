/**
 * src/mock/api/user.js
 * 登录 mock 接口（2 条）：/api/login 校验账号密码发 token，/api/info 返回当前用户。
 */
import Mock from 'mockjs'
import { authenticate, getCurrentUser } from '../services/auth.js'
import { ok } from '@/utils/response.js'

// 登录：账号密码来自 users，身份与状态来自 members
/**
 * POST /api/login
 * 登录：用用户表里的账号密码换一个 token。
 *
 * 账号密码来自 users，身份与启用状态来自 members；账号或密码错误、账号已停用等情况
 * 由 authenticate 直接给出对应的 code / msg，这里原样透传，不做二次包装。
 * token 只是用 id + 时间戳拼出来的字符串（mock 环境不需要真正的 JWT），由前端存入 localStorage。
 *
 * @param {object} options Mock.js 注入的请求对象，body 含 { username, password }。
 * @returns {object} 成功时统一响应包 { code: 200, data: { token, user }, msg }；
 *                   失败时返回 authenticate 给出的 { code, data: null, msg }。
 * @sideEffect 无（不写 db）。
 */
Mock.mock('/api/login', 'post', (options) => {
  const body = JSON.parse(options.body)
  const result = authenticate(body.username, body.password)
  if (!result.user) {
    return { code: result.code, data: null, msg: result.msg }
  }
  // 用 id 当 token（mock 不需要 JWT）
  const token = `token_${result.user.id}_${Date.now()}`
  return ok({ token, user: result.user })
})

// 获取当前用户信息（已停用 / token 失效返回 401）
/**
 * GET /api/info
 * 获取当前登录用户信息：路由守卫用它校验 token 是否仍然有效。
 *
 * 账号已停用、token 失效或查不到对应成员时统一返回 401，前端据此清 token 并退回登录页。
 * 该处理函数不读取请求对象，所以没有 options 参数。
 *
 * @returns {object} 成功时统一响应包 { code: 200, data: 当前用户, msg }；失效时 { code: 401, data: null, msg }。
 * @sideEffect 无（不写 db）。
 */
Mock.mock('/api/info', 'get', () => {
  const user = getCurrentUser()
  if (!user) {
    return { code: 401, data: null, msg: '账号已停用或登录已失效' }
  }
  return ok(user)
})
