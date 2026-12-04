/**
 * src/stores/userStore.js
 * 登录态：token / userInfo、restoreUserInfo、login / logout；首次 useUserStore() 创建 store 时恢复登录态，router 与页面共用。
 */
import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { login as loginApi, getInfo } from "@/api/userAPI";
import router from "@/router";
import { ElMessage } from "element-plus";

// token 在 localStorage 的 key（和 request 拦截器、mock 保持一致）
import { TOKEN_KEY } from "@/constants/user";

/**
 * 登录态 store：token / userInfo 的唯一来源，router 守卫与页面共用。
 *
 * setup 函数本身即 store 定义：首次 useUserStore() 时创建实例并立即发起一次静默的
 * restoreUserInfo({ redirect: false })，刷新页面后不丢登录态；跳转由调用方（路由守卫）决定。
 *
 * @returns {object} 含 token、userInfo、isLogged、login、restoreUserInfo、logoutUser 的 store。
 * @sideEffect 创建时读取 localStorage[TOKEN_KEY]；有 token 时会请求 getInfo() 校验身份。
 */
export const useUserStore = defineStore("user", () => {
  // 刷新后从 localStorage 恢复 token
  const token = ref(localStorage.getItem(TOKEN_KEY) || "");
  const userInfo = ref(null);

  // 是否已登录
  const isLogged = computed(() => !!token.value);

  /**
   * 清空所有 Pinia 业务缓存并回到登录页。
   *
   * setup store 没有统一的 $reset，直接整页刷新最彻底：
   * 既能清空项目 / 任务 / 里程碑 / 成员等内存缓存，也能让仍在飞的请求随页面卸载失效，
   * 避免退出后换账号登录时看到上一个账号的数据。
   *
   * @param {string} [redirectPath=''] 登录后要跳回的路径；为空表示直接回登录页。
   * @returns {void}
   * @sideEffect router.replace('/login') 后调用 window.location.reload()；非浏览器环境跳过。
   */
  const reloadToLogin = (redirectPath = "") => {
    if (typeof window === "undefined") return;
    const target = redirectPath
      ? { path: "/login", query: { redirect: redirectPath } }
      : { path: "/login" };
    router.replace(target).finally(() => {
      window.location.reload();
    });
  };

  // 首次 useUserStore() 创建 store 时恢复 userInfo（刷新页面 / 直接访问受保护路由时），
  // 不是模块求值时执行；用一个 promise 让调用方可以 await 等数据到位
  // redirect=false：由调用方自行决定跳转（路由守卫），避免"store 已跳、守卫又跳"的重复导航
  let restorePromise = null;
  /**
   * 拉取并写入当前登录用户信息（刷新页面、直接访问受保护路由时用）。
   *
   * 并发调用共享同一个 promise，调用方可以 await 到数据到位；结束后释放，所以角色 / 停用状态
   * 变化后还能再次校验。返回的用户信息以 members 表为准（姓名、角色、岗位、启用状态）。
   *
   * @param {object} [options] 可选配置。
   * @param {boolean} [options.redirect=true] token 失效时是否跳登录页；路由守卫传 false 自行处理，避免重复导航。
   * @returns {Promise<object|null>} 成功返回用户信息；无 token、token 失效或账号停用返回 null。
   * @sideEffect 成功写 userInfo；失败清空 token / userInfo / localStorage，并按 redirect 跳 /login（带 redirect 查询参数）。
   */
  const restoreUserInfo = ({ redirect = true } = {}) => {
    if (restorePromise) return restorePromise;
    if (!token.value) {
      return Promise.resolve(null);
    }
    restorePromise = getInfo()
      .then((user) => {
        userInfo.value = user;
        return user;
      })
      .catch(() => {
        // token 失效 / 账号被停用：清掉登录态
        token.value = "";
        userInfo.value = null;
        localStorage.removeItem(TOKEN_KEY);
        const current = router.currentRoute.value;
        const redirectPath =
          redirect && current.meta?.public !== true && current.path !== "/login"
            ? current.fullPath || "/project/board"
            : "";
        reloadToLogin(redirectPath);
        return null;
      })
      .finally(() => {
        // 允许后续再次校验，角色 / 停用状态变化后才能刷新
        restorePromise = null;
      });
    return restorePromise;
  };
  // 创建 store 即执行；跳转交给路由守卫，避免与守卫的返回值重复导航
  restoreUserInfo({ redirect: false });

  // 登录：调 /login → 存 token → 拉 userInfo
  /**
   * 登录：校验账号密码，成功后写入 token 与用户信息并跳回来源页。
   *
   * @param {string} username 用户名。
   * @param {string} password 明文密码（mock 里直接与 users 表比对）。
   * @returns {Promise<object>} 登录成功的用户信息。
   * @sideEffect 写 localStorage[TOKEN_KEY]、弹欢迎提示、router.push 到 redirect 或 /project/board。
   * @note 账号停用由后端（mock）在校验阶段拦截并抛错，这里不做额外判断。
   */
  const login = async (username, password) => {
    const res = await loginApi({ username, password });
    // request.js 已经拆包，res 就是 { token, user }
    token.value = res.token;
    localStorage.setItem(TOKEN_KEY, res.token);
    userInfo.value = res.user;
    ElMessage.success(`欢迎回来，${res.user.name}`);
    // 跳回原目标页，没有的话去 /project/board
    const redirect = router.currentRoute.value.query.redirect || "/project/board";
    router.push(redirect);
    return res.user;
  };

  // 退出登录
  /**
   * 退出登录：清空登录态并整页刷新回登录页。
   *
   * @param {boolean} [showMessage=true] 是否弹「已退出登录」提示；token 失效被动登出时传 false。
   * @returns {void}
   * @sideEffect 删除 localStorage[TOKEN_KEY]，按需弹提示，router.replace('/login') 后整页刷新。
   * @note 整页刷新是为了清空所有 Pinia 业务缓存，避免换账号后看到上一个账号的数据。
   */
  const logoutUser = (showMessage = true) => {
    token.value = "";
    userInfo.value = null;
    localStorage.removeItem(TOKEN_KEY);
    if (showMessage) ElMessage.success("已退出登录");
    reloadToLogin();
  };

  return {
    token,
    userInfo,
    isLogged,
    login,
    restoreUserInfo,
    logoutUser,
  };
});