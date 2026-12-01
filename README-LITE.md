# PMS Lite · 精简版项目管理系统

> 这是从原版 PMS 分叉出来的**精简分支 `pms-lite`**，只保留一条能在台上讲清楚的主线：**项目 → 任务 → 验收 → 阶段推进 → 里程碑**。此分支不删除、不合并，独立存在。

## 和原版的区别

| 维度 | 原版 PMS | PMS Lite |
|---|---|---|
| 演示装饰 | 「正在查看」头像、DemoViewers 包装 | 全部删除 |
| 项目详情 | 概览 / 任务 / 动态 / 成员 / 里程碑多 tab + 下钻饼图 + 动态流 | 概览 / 任务 / 里程碑 / 成员四个 tab，概览是内联统计文字 |
| 任务详情 | 抽屉含完整事件时间线 | 抽屉只有详情、描述、依赖与操作入口 |
| 成员管理 | 停用成员时弹「负责人移交」对话框 | 停用即停用，不做移交流程 |
| 全局状态 | system store 管侧栏折叠 | layout 自己 provide/inject，store 删掉 |
| 图表依赖 | Highcharts 13（下钻饼图） | 依赖和打包产物里都没有 Highcharts |
| 代码体积 | src 约 95 个文件 | src 约 84 个文件，删除约 1,900 行 |

**保留没动的**：任务四泳道 + 状态机、项目阶段自动推导、里程碑按项目分组泳道、我的任务（逾期告警 + 四张缓急卡）、字段配置 + 项目模板、三角色权限、逾期徽标（`DueBadge.vue` 与 `utils/due.js`）、两个纯函数域模块（`domain/task-rules.js`、`domain/project-status.js`）。所有接口仍是 `/api` 形态的 axios 请求，mock 通过 `mockGate` 异步装载。

## 技术栈

| 类别 | 技术 |
|---|---|
| 框架 | Vue 3（`<script setup>`） |
| 路由 | Vue Router 5（Hash 模式，兼容 GitHub Pages） |
| 状态管理 | Pinia 4（setup stores） |
| UI | Element Plus 2（按需注册 42 个组件） |
| 数据模拟 | Mock.js + localStorage（`pm_mock_db`） |
| 构建 | Vite 8（rolldown）；Node `^22.18.0 || >=24.12.0` |

## 快速开始

```bash
cd PMS
npm install
npm run dev          # 打开终端提示的地址，默认 http://localhost:5173
npm test             # 45 条纯函数测试
npm run build        # 产物在 dist/
```

测试账号（种子里的明文密码，仅演示）：`admin/admin`（老板）、`pm/pm`（张经理）、`member/member`（李员工）、`agent/agent`（Agent，岗位 AI 执行者、角色仍是 member）。

## 页面与路由

共 11 条 Hash 路由，除登录页外都在 layout 下，全部懒加载；未登录跳 login，已登录带 token 时校验 `/info`，账号失效立即退回。

| 路由 | 页面 | 作用 |
|---|---|---|
| `#/login` | 登录 | 四个演示账号 |
| `#/project/board` | 项目看板 | 置顶 / 普通 / 归档三泳道，增删改与关闭归档 |
| `#/project/:id` | 项目详情 | 概览 / 任务 / 里程碑 / 成员四个 tab |
| `#/task/board` | 任务看板 | 待办 / 进行中 / 待验收 / 已验收四泳道 + 已取消区 |
| `#/mine` | 我的任务 | 逾期告警条 + 四张缓急卡 + 归属 tab |
| `#/milestone/board` | 里程碑看板 | 按项目分组泳道，时间轴 / 里程碑双坐标 |
| `#/field` | 字段配置 | 任务 / 项目两套命名空间，5 种类型 |
| `#/template` | 项目模板 | 字段 + 任务清单 + 相对日期 + 依赖 |
| `#/member` | 成员管理 | 管理员 / 项目经理 / 成员三泳道 |
| `#/` | 重定向 | → `#/project/board` |
| 其他 | 兜底 | → `#/login` |

## 核心业务规则

### 任务状态机

`ALLOWED_TRANSITIONS`（`src/domain/task-rules.js`）：

- `todo → doing`（认领 / 指派）、`todo → canceled`
- `doing → done`（提交验收）、`doing → canceled`
- `done → accepted`（验收）、`done → doing`（驳回）、`done → canceled`
- `accepted → doing`（重开）、`canceled → todo`（恢复）

验收 / 驳回 / 重开只有项目负责人或管理员能做（`canReviewTask`）；取消要填原因；归档项目下所有写操作拒绝（`guardProject`）。`logEvent` 是全系统唯一的事件写入口，任何 handler 都不能直接 `task.events.push`——精简版移除了事件展示 UI，但数据层仍完整保留。

### 前置依赖

`DEP_SATISFIED = new Set(["done", "accepted"])`：前置进入待验收即视为交付完成。`validateDependencies` 校验同项目、非自身、无环；`pendingDepsOf` 给出尚未满足的前置。

### 项目阶段自动推导

`deriveProjectStage`（`src/domain/project-status.js`）按未取消任务只进不退：`draft → planning → active → accepting → iterating`。有里程碑的项目优先按里程碑汇总；归档状态不走自动推导。

### 里程碑

里程碑是独立实体，不是任务。状态由子任务汇总：全 accepted 得 accepted；有 done 得 done；有 doing 得 doing；全 todo 得 todo（见 `src/domain/milestone.js` 的 `deriveMilestoneStatus`）。接口不允许手改 status。`milestoneDelayDetails` 在承诺逾期时下钻出拖慢进度的子任务。

### 逾期口径

`src/utils/due.js` 是唯一口径：`diffDays` 按本地零点算；`getDueLevel` 分级为 `<0 overdue`（已逾期 N 天）/ `≤2 urgent`（今天到期或 1–2 天）/ `≤4 soon` / `else safe`；已验收、已取消、无截止日期不展示。四张缓急卡就是这套分级的映射：`overdue+urgent → 立即处理`、`soon → 计划安排`、`其余 → 有空再做`。

### 我的任务

`buildMyTaskBuckets`（`src/utils/my-tasks.js`）只算本人该做的三类：我负责的（未验收）、待我验收的（别人已提交）、我建的待认领；逾期是这三类里过截止日的子集，不是平级分类。侧栏徽标和页面共用这份口径。

### 权限

全局角色只有三种：admin / pm / member（agent 账号角色是 member）。`role` 是全局身份，PM 是项目内授权：`canManageProject` 只认 `project.PM`，不认 role 字符串。字段配置仅管理员；模板管理员和项目经理可维护；成员账号、角色、启停、删除仅管理员；验收 / 驳回 / 重开项目负责人或管理员；认领 / 提交 / 阻塞负责人本人或管理者。页面与 mock 接口共用 `src/utils/permissions.js`。

## 数据模型（概要）

- **project**：id / title / type / icon / desc / priority / PM / members / startDate / endDate / status / closedAt / events / extra（自定义字段）
- **task**：id / projectId / milestoneId / title / desc / priority / status / assignee / createdBy / createdAt / plannedStart / dueDate / dependsOn[] / blocked / events[] / extra
- **milestone**：id / projectId / code / title / desc / status（只读推导）/ owner / startDate / duration / dueDate / commitment / commitHashes[]
- **member / user**：id / name / role / position / active；user 另有 username / password（明文，演示用）
- **field**：id / targetType（task|project）/ label / type（text|textarea|number|date|select）/ required / options / enabled / order
- **template**：字段快照 + 任务清单 + 相对日期 + 模板内依赖

## 数据存哪、什么时候重置

数据存在浏览器 `localStorage` 的 `pm_mock_db`，一人一份；没有后端。`SEED_VERSION = 19`（`src/mock/db/seed/index.js`），种子版本号变低或同版本内容指纹不一致时整份重置，没有迁移脚本。历史数据里有 `todo` 却带负责人的任务会被自动规范成 `doing`。

mock 不再静态导入：`src/api/mockGate.js` 判断 `DEV || VITE_USE_MOCK === "true"` 后异步加载；`src/api/request.js` 的拦截器先 `await ensureMock()` 再放行，避免 mockjs 还没装好 XHR 时请求打到真实网络。`.env.production` 里 `VITE_USE_MOCK=true` 让 GitHub Pages 演示站可用；接真实后端时改成 false 即可。

## 构建产物（实测）

`npm run build` 后 `node scripts/measure-dist.mjs` 的结果：

- FIRST PAINT（index.html 里 script + modulepreload + stylesheet）：**1,074,576 B raw / 303,597 B gzip**
- 全产物 TOTAL：**1,501,916 B raw / 450,212 B gzip**
- 按依赖分块：`v-element` / `v-vendor` / `v-axios` / `v-mock`；Highcharts 已不在产物中
- 构建时 rolldown 会对 mockjs 内的 direct eval 报警告，这是 mockjs 自带的，不是错误

## 已知边界

和原版相同的四条上线硬伤仍然存在：数据只在 localStorage；发版重置；明文密码 + 可伪造 token；线上仍是 mock。这个是精简演示分支，不用于真实协作。详细背景见原版 README 的「上线前必读」。

## 完整演讲台词

见同目录的 [`SPEECH.md`](SPEECH.md)：按 8 分钟演讲拆段，含逐页点击台词、字段清单、业务流、设计思路与预设问答。
