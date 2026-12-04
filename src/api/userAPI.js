/**
 * src/api/userAPI.js
 * 登录相关接口：login / info，全部走 request。router 守卫与 userStore 都调它。
 */
// api/userAPI.js
import request from './request'

// 登录
/**
 * 登录：校验账号密码，成功后返回 token 与用户信息。
 *
 * @param {{username: string, password: string}} data 登录表单。
 * @returns {Promise<{token: string, user: object}>} token 由调用方自行写入 localStorage。
 */
export function login(data){
    return request({
        url:'/login',
        method:'post',
        data
    })
}

// 获取用户信息
/**
 * 拉取当前登录用户信息。
 *
 * @returns {Promise<object>} 当前用户对象。
 * @note 账号已停用或 token 失效时接口返回 401，拦截器会转成 reject，调用方需处理。
 */
export function getInfo(){
    return request({
        url:'/info',
        method:'get'
    })
}
