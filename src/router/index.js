// src/router/index.js
// 11 条 Hash 路由与登录守卫：全部组件懒加载；未登录跳 /login，token 存在时校验 /info，白名单只放行登录页。
import { createRouter, createWebHashHistory } from "vue-router"
import { TOKEN_KEY } from "@/constants/user";

const router = createRouter({
  // GitHub Pages 不支持服务端回退，使用 Hash 路由避免刷新 404
  history: createWebHashHistory(),
  routes: [
    // 登录页 —— 独立路由，不走 layout 包裹
    {
      path: "/login",
      name: "Login",
      component: () => import("@/views/Login/index.vue"),
      meta: { title: "登录", public: true },
    },
    {
      path: "/",
      component: () => import("@/layout/index.vue"),
      redirect: "/project/board",
      meta: { title: "项目管理后台" },
      children: [
        // 三个看板都是 layout 下的一级路由（此前是父路由的 children）
        {
          path: "project/board",
          name: "ProjectBoard",
          component: () => import("@/views/project/ProjectBoard.vue"),
          meta: { title: "项目看板" },
        },
        {
          path: "task/board",
          name: "TaskBoard",
          component: () => import("@/views/task/TaskBoard.vue"),
          meta: { title: "任务看板" },
        },
        {
          path: "milestone/board",
          name: "MilestoneBoard",
          component: () => import("@/views/milestone/MilestoneBoard.vue"),
          meta: { title: "里程碑看板" },
        },

        // 我的任务独立成一级：跨项目，与看板不是同一层东西
        {
          path: "mine",
          name: "TaskMine",
          component: () => import("@/views/task/mine.vue"),
          meta: { title: "我的任务" },
        },
        // 项目详情：归档项目与普通项目共用同一路由，按项目状态判断只读
        {
          path: "project/:id",
          name: "ProjectDetail",
          component: () => import("@/views/project/ProjectDetail.vue"),
          meta: { title: "项目详情" },
        },
        {
          path: "field",
          name: "Field",
          component: () => import("@/views/field/index.vue"),
          meta: { title: "字段配置" },
        },
        {
          path: "template",
          name: "Template",
          component: () => import("@/views/template/index.vue"),
          meta: { title: "项目模板" },
        },
        {
          path: "member",
          name: "Member",
          component: () => import("@/views/member/index.vue"),
          meta: { title: "成员管理" },
        },
      ],
    },
    // 兜底：未匹配到的路由跳 /login
    { path: "/:pathMatch(.*)*", redirect: "/login" },
  ],
});

// 全局守卫：未登录 → 去登录页（带 redirect 回来）
// 已登录 但 访问 /login → 跳回 /project/board
// token 变化后调用 /info 校验，账号被停用 / 失效时立即退回登录页
let verifiedToken = "";
/**
 * 全局前置守卫：决定本次导航是放行、重定向还是取消。
 *
 * 分支顺序：
 * 1. 公开路由（meta.public，目前只有 /login）：已登录还去登录页就跳回 /project/board，否则放行；
 * 2. 没有 token：拦回登录页，并把原地址写进 query.redirect，登录后可回跳；
 * 3. token 与上一次校验通过的 token 不同（首次进入、换账号、token 被改写）：动态导入 userStore，
 *    优先用它已缓存的 userInfo，没有再走 /info 校验；校验失败就清空 verifiedToken 并退回登录页；
 * 4. 其余情况直接放行。
 *
 * @param {object} to 目标路由对象，含 path / fullPath / meta。
 * @returns {Promise<boolean|object|string>} true 放行；路由对象或路径字符串表示重定向（返回重定向即取消当前导航）。
 * @sideEffect 读取 localStorage 中的 token；首次校验时可能触发 store 的 /info 请求。
 */
router.beforeEach(async (to) => {
  const token = localStorage.getItem(TOKEN_KEY) || "";

  // 公开路由（/login）
  if (to.meta.public) {
    if (token && to.path === "/login") {
      return "/project/board";
    }
    return true;
  }

  // 非公开路由：必须登录
  if (!token) {
    return {
      path: "/login",
      query: { redirect: to.fullPath },
    };
  }

  if (token !== verifiedToken) {
    // 动态导入 store：userStore 静态 import 了 router，顶层再 import 会形成循环依赖。
    // 复用 store 的 /info 请求，避免守卫与 store 初始化各发一次。
    const { useUserStore } = await import("@/stores/userStore");
    const userStore = useUserStore();
    const user =
      userStore.userInfo ||
      (await userStore.restoreUserInfo({ redirect: false }));

    if (!user) {
      verifiedToken = "";
      // 不调用 router.push：直接返回重定向以取消当前导航，避免与 store 内部跳转并发
      return {
        path: "/login",
        query: { redirect: to.fullPath },
      };
    }
    verifiedToken = token;
  }

  return true;
});

// 每次路由切换后更新浏览器标题：<无空格前缀>|<页面名>
/**
 * 全局后置钩子：每次导航完成后更新浏览器标签页标题。
 *
 * 有 meta.title 时拼成「PMS项目管理系统|页面名」，没有标题时只显示系统名。
 *
 * @param {object} to 已完成导航的目标路由对象。
 * @returns {void}
 * @sideEffect 修改 document.title。
 */
router.afterEach((to) => {
  document.title = to.meta.title ? `PMS项目管理系统|${to.meta.title}` : 'PMS项目管理系统'
});

export default router;
