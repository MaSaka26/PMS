/**
 * src/api/userAPI.js
 * 登录相关接口：login / info，全部走 request。router 守卫与 userStore 都调它。
 */
// api/userAPI.js
import request from './request'

// 登录
export function login(data){
    return request({
        url:'/login',
        method:'post',
        data
    })
}

// 获取用户信息
export function getInfo(){
    return request({
        url:'/info',
        method:'get'
    })
}
