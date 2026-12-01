/**
 * src/mock/index.js
 * mock 总入口：import mockjs，注册 7 个业务 api 模块与 /api/ping，由 mockGate 动态加载。
 */
import Mock from 'mockjs'

// 各业务模块的 mock 在这里注册，main.js 只需要 import './mock'
import './api/member'
import './api/milestone'
import './api/field'
import './api/project'
import './api/task'
import './api/template'
import './api/user'

// 一个最小接口，验证 Mock 生效
Mock.mock('/api/ping', 'get', {
  code: 200,
  data: { message: 'pong', time: Mock.Random.datetime() },
  msg: 'success',
})

console.log('[mock] 已启动')
