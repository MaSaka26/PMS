/**
 * src/mock/services/auth.js
 * 账号认证：从 token 解析用户 id、密码校验、停用检查、getCurrentUser；domain 的当前用户注入也在这里。
 */
import { db } from '../db/index.js'
import { TOKEN_KEY } from '@/constants/user'
import { configureDomain } from '@/domain/services.js'

/**
 * 从 localStorage 的 token 中解析出用户 id。
 *
 * mock 的 token 形如 `token_<userId>_<时间戳>`，不是 JWT，所以只能按这个格式反解。
 *
 * @returns {string} 解析到的用户 id；没有 token 或格式不符时返回空字符串。
 */
const parseTokenUserId = () => {
  const token = localStorage.getItem(TOKEN_KEY) || ''
  const match = token.match(/^token_(.+)_\d+$/)
  return match ? match[1] : ''
}

/**
 * 按 id 查成员记录。
 *
 * @param {string} id 用户 / 成员 id。
 * @returns {object|null} 成员对象；不存在返回 null。
 */
const memberOf = (id) =>
  (db.members || []).find((member) => member.id === id) || null

/**
 * 按账号密码在 users 表里查找账号。
 *
 * @param {string} username 用户名。
 * @param {string} password 明文密码。
 * @returns {object|null} 命中的账号（含 password 字段，对外必须先经 toPublicUser 脱敏）；不匹配返回 null。
 */
const findByCredentials = (username, password) =>
  (db.users || []).find(
    (user) => user.username === username && user.password === password
  ) || null

// 用户信息以 members 为准：姓名、角色、岗位、启用状态
// member 可传入已查到的结果，避免同一请求里重复 find
/**
 * 把 users 记录转成对外可见的用户信息（去掉密码，身份字段以 members 为准）。
 *
 * 账号（users）只负责登录凭证，姓名 / 角色 / 岗位 / 启用状态都读 members；members 里没有对应记录时
 * 才回退到 users 上的字段，此时视为启用（active: true）。
 *
 * @param {object} user users 表中的账号记录。
 * @param {object|null} [member] 已查到的成员记录，可由调用方传入以避免重复查找。
 * @returns {object} 脱敏后的用户信息（不含 password）。
 */
const toPublicUser = (user, member = memberOf(user.id)) => {
  const { password: _pw, ...safe } = user
  return {
    ...safe,
    name: member?.name ?? user.name,
    role: member?.role ?? user.role,
    position: member?.position ?? '',
    active: member ? member.active !== false : true,
  }
}

// 账号密码校验 + 停用检查；返回 { user } 或 { code, msg }
/**
 * 校验账号密码，并检查对应成员是否被停用。
 *
 * @param {string} username 用户名。
 * @param {string} password 明文密码。
 * @returns {{user: object}|{code: number, msg: string}} 成功返回 { user }（已脱敏）；
 *   账号密码不匹配返回 { code: 401 }；成员被停用返回 { code: 403 }。
 * @note 停用状态以 members 为准：members 里没有该 id 的记录时不拦截。
 */
export const authenticate = (username, password) => {
  const user = findByCredentials(username, password)
  if (!user) return { code: 401, msg: '账号或密码错误' }
  const member = memberOf(user.id)
  if (member && member.active === false) {
    return { code: 403, msg: '账号已停用，请联系管理员' }
  }
  return { user: toPublicUser(user, member) }
}

// 当前登录用户；已停用或 token 无效时返回 null
/**
 * 取当前登录用户（从 localStorage 的 token 反解 id 再查表）。
 *
 * @returns {object|null} 脱敏后的用户信息；无 token、token 无效、账号不存在或成员已停用时返回 null。
 * @note 身份与停用状态以 members 为准；本函数只读，不会清理失效的 token。
 */
export const getCurrentUser = () => {
  const id = parseTokenUserId()
  if (!id) return null
  const user = (db.users || []).find((item) => item.id === id)
  if (!user) return null
  const member = memberOf(id)
  if (member && member.active === false) return null
  return toPublicUser(user, member)
}

// domain 层需要「当前用户」时用它；auth 依赖 db，等 db 加载完再注入，避免循环依赖
configureDomain({ getCurrentUser })
