# PMS Lite · 精简版项目管理系统

> 一个零后端的项目管理演示系统，主线只有一条：**项目 → 任务 → 验收 → 阶段推进 → 里程碑**。数据存在浏览器本地，打开就能用。

## 这个系统做什么

从立项到归档，系统围绕五件事展开：

- **项目**：建项目、配成员和起止日期，阶段由任务进度自动推导，只进不退。
- **任务**：四泳道看板，认领 → 执行 → 提交验收 → 验收，支持驳回、重开、取消、恢复和前置依赖。
- **我的任务**：跨项目收件箱，逾期告警条 + 四张轻重缓急卡 + 归属 tab。
- **里程碑**：按项目分组的泳道看板，状态由子任务汇总，支持延期下钻。
- **配置**：自定义字段和项目模板，需求变化改配置不改代码。

数据层保留完整的状态变更留痕（`logEvent` / `task.events`），页面只展示推动主线所需的信息。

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
| `#/project/:id` | 项目详情 | 任务 / 里程碑 / 成员三个 tab |
| `#/task/board` | 任务看板 | 待办 / 进行中 / 待验收 / 已验收四泳道 + 已取消区 |
| `#/mine` | 我的任务 | 默认只看指派给我的未完成任务，已验收可通过状态筛选查看 |
| `#/milestone/board` | 里程碑看板 | 单项目视图，横轴时间，色块长度是计划工期 |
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

验收 / 驳回 / 重开只有项目负责人或管理员能做（`canReviewTask`）；取消要填原因；归档项目下所有写操作拒绝（`guardProject`）。`logEvent` 是全系统唯一的事件写入口，任何 handler 都不能直接 `task.events.push`。

### 前置依赖

`DEP_SATISFIED = new Set(["done", "accepted"])`：前置进入待验收即视为交付完成。`validateDependencies` 校验同项目、非自身、无环；`pendingDepsOf` 给出尚未满足的前置。

### 项目阶段自动推导

`deriveProjectStage`（`src/domain/project-status.js`）按未取消任务只进不退：`draft → planning → active → accepting → iterating`。有里程碑的项目优先按里程碑汇总；归档状态不走自动推导。

### 里程碑

里程碑是独立实体，不是任务。状态由子任务汇总：全 accepted 得 accepted；有 done 得 done；有 doing 得 doing；全 todo 得 todo（见 `src/domain/milestone.js` 的 `deriveMilestoneStatus`）。接口不允许手改 status。`milestoneDelayDetails` 在承诺逾期时下钻出拖慢进度的子任务。

### 逾期口径

`src/utils/due.js` 是唯一口径：`diffDays` 按本地零点算；`getDueLevel` 分级为 `<0 overdue`（已逾期 N 天）/ `≤2 urgent`（今天到期或 1–2 天）/ `≤4 soon` / `else safe`；已验收、已取消、无截止日期不展示。四张缓急卡就是这套分级的映射：`overdue+urgent → 立即处理`、`soon → 计划安排`、`其余 → 有空再做`。

### 我的任务

`tasksAssignedToMe`（`src/utils/my-tasks.js`）默认只算指派给当前用户、未取消且未验收的任务；页面需要看历史时传 `includeAccepted: true`，已验收仍可通过状态筛选查看。逾期是其中过截止日的子集。侧栏徽标使用默认口径，不把已验收算进待办数。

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

数据存在浏览器 `localStorage` 的 `pm_mock_db`，一人一份；没有后端。`SEED_VERSION = 19`（`src/mock/db/seed/seedData.js`），种子版本号变低或同版本内容指纹不一致时整份重置，没有迁移脚本。历史数据里有 `todo` 却带负责人的任务会被自动规范成 `doing`。

mock 不再静态导入：`src/api/mockGate.js` 判断 `DEV || VITE_USE_MOCK === "true"` 后异步加载；`src/api/request.js` 的拦截器先 `await ensureMock()` 再放行，避免 mockjs 还没装好 XHR 时请求打到真实网络。`.env.production` 里 `VITE_USE_MOCK=true` 让 GitHub Pages 演示站可用；接真实后端时改成 false 即可。

## 构建产物（实测）

`npm run build` 后 `node scripts/measure-dist.mjs` 的结果：

- FIRST PAINT（index.html 里 script + modulepreload + stylesheet）：**1,074,576 B raw / 303,597 B gzip**
- 全产物 TOTAL：**1,501,916 B raw / 450,212 B gzip**
- 按依赖分块：`v-element` / `v-vendor` / `v-axios` / `v-mock`
- 构建时 rolldown 会对 mockjs 内的 direct eval 报警告，这是 mockjs 自带的，不是错误

## 已知边界

四条硬边界，使用前必须知道：

1. **数据只在浏览器 localStorage**（`pm_mock_db`），换浏览器或清缓存就没了，不能多人协作。
2. **发版会重置数据**：`SEED_VERSION` 变化或种子指纹不一致时整份清空，没有迁移脚本。
3. **明文密码 + 可伪造 token**：账号密码写在种子里，token 由前端生成，只适合演示。
4. **线上仍是 mock**：`.env.production` 里 `VITE_USE_MOCK=true`，没有真实后端。

上线前必须补服务端：数据进数据库、服务端签发凭证、接口鉴权。当前定位是演示系统，不冒充可协作的生产系统。

## 完整演讲台词

见同目录的 [`SPEECH.md`](SPEECH.md)：按 8 分钟演讲拆段，含逐页点击台词、字段清单、业务流、设计思路与预设问答。
