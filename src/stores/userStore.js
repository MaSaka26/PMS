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

export const useUserStore = defineStore("user", () => {
  // 刷新后从 localStorage 恢复 token
  const token = ref(localStorage.getItem(TOKEN_KEY) || "");
  const userInfo = ref(null);

  // 是否已登录
  const isLogged = computed(() => !!token.value);

  // 首次 useUserStore() 创建 store 时恢复 userInfo（刷新页面 / 直接访问受保护路由时），
  // 不是模块求值时执行；用一个 promise 让调用方可以 await 等数据到位
  // redirect=false：由调用方自行决定跳转（路由守卫），避免"store 已跳、守卫又跳"的重复导航
  let restorePromise = null;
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
        if (redirect && current.meta?.public !== true && current.path !== "/login") {
          router.push({
            path: "/login",
            query: { redirect: current.fullPath || "/project/board" },
          });
        }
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
  const logoutUser = (showMessage = true) => {
    token.value = "";
    userInfo.value = null;
    localStorage.removeItem(TOKEN_KEY);
    if (showMessage) ElMessage.success("已退出登录");
    router.push("/login");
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