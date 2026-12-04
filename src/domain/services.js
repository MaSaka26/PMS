/**
 * src/domain/services.js
 * 依赖注入点。domain 纯函数不 import mock，由 mock 层 configureDomain 注入 db/当前用户/保存函数，测试可脱离浏览器跑。
 */
// domain 层不 import mock：存储、当前用户、持久化由使用方（mock 数据层）注入。
// 这样纯规则可以脱离 localStorage 单测，将来换真实后端也只需换适配器。

let current = null

/**
 * 注入 domain 层依赖的存储服务（db / getCurrentUser / save）。
 *
 * 由 mock 数据层在加载时调用；与已有注入项浅合并，允许只覆盖部分能力
 * （例如单测里只注入 db 与 getCurrentUser）。
 *
 * @param {object} services 要注入的服务集合，与现有注入项合并。
 * @sideEffect 覆盖模块级 current，影响此后所有 domain 调用的数据来源。
 */
export function configureDomain(services) {
    current = { ...(current || {}), ...services }
}

/**
 * 取出已注入的 domain 服务。
 *
 * @returns {object} 注入的服务集合（db / getCurrentUser / save 等）。
 * @throws {Error} 尚未注入时抛错——提前失败比后面读 undefined 更好定位。
 */
export function domainServices() {
    if (!current) throw new Error('[domain] 未注入存储服务：请先加载 mock 数据层')
    return current
}
