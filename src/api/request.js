/**
 * src/api/request.js
 * 唯一 axios 实例：baseURL /api、5 秒超时；请求拦截器先 await ensureMock() 等 mock 装好再放行，并注入 Bearer token；响应拦截器按 code===200 解包。
 */
import axios from "axios";
import { ensureMock } from "./mockGate";
import { TOKEN_KEY } from '@/constants/user'

const request = axios.create({
  baseURL: "/api",
  timeout: 5000,
});

/**
 * 请求拦截器：先等 mock 数据层就绪，再补上登录 token。
 *
 * mockjs 会劫持 XMLHttpRequest，必须在本项目发出第一个请求之前完成安装，
 * 否则该请求会打到真实网络并 404；真实后端模式下 ensureMock 是空操作。
 *
 * @param {object} config axios 请求配置。
 * @returns {Promise<object>} 处理后的配置。
 * @sideEffect 读取 localStorage 中的 token，写入 Authorization 头。
 */
request.interceptors.request.use(
  async (config) => {
    // 模拟数据层是异步 chunk，必须等它装好 XMLHttpRequest 再放行，
    // 否则这个请求会打到真实网络并返回 404。真实后端模式这里是空操作。
    await ensureMock();
    const token = localStorage.getItem(TOKEN_KEY)
    if (token) {
      config.headers['Authorization'] = `Bearer ${token}`
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  },
);

/**
 * 响应拦截器：按 code === 200 解包，业务失败转成 rejected promise。
 *
 * @param {object} response axios 响应，data 为 mock 的统一响应包。
 * @returns {any} 成功时直接返回业务 data，调用方拿到的就是数据本身而非响应包。
 * @throws {Error} code 非 200 时抛出响应里的 msg，调用方在 catch 里可直接展示。
 */
request.interceptors.response.use(
  (response) => {
    const { code, data, msg } = response.data;
    if (code === 200) {
      return data;
    }
    return Promise.reject(new Error(msg || "请求失败"));
  },
  (error) => Promise.reject(error),
);

export default request;