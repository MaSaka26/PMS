<script setup>
// src/views/milestone/MilestoneBoard.vue
// 里程碑看板：单选一个项目，横轴时间看计划工期，状态由子任务汇总，只读。
import MilestoneFormDialog from './components/MilestoneFormDialog.vue'
import { useMilestoneBoard } from './composables/useMilestoneBoard'

const {
    loading,
    projectId,
    keyword,
    statusFilter,
    selected,
    childrenVisible,
    formVisible,
    editingMilestone,
    projects,
    canManage,
    all,
    lanes,
    isMatched,
    matchedCount,
    timeline,
    COL_W,
    STATUS_COLOR,
    TASK_STATUS_LABEL,
    planEnd,
    barStyle,
    deadlineLeft,
    taskCount,
    doneCount,
    projectName,
    ownerName,
    isOverdue,
    draggingChildren,
    openDetail,
    locateTask,
    closeDetail,
    openCreate,
    openEdit,
    submitMilestone,
    removeMilestone,
    memberStore
} = useMilestoneBoard()
</script>


<template>
  <div class="ms-page" v-loading="loading" :style="{ visibility: loading ? 'hidden' : 'visible' }">
    <div class="ms-head">
      <div>
        <h2>里程碑看板</h2>
        <p>横轴是时间，纵轴是单个项目的里程碑；色块长度是计划工期，颜色是状态，白色竖线是承诺截止。点色块看子任务。</p>
      </div>
      <div class="ms-head-actions">
        <el-button v-if="canManage" type="primary" @click="openCreate">新建里程碑</el-button>
      </div>
    </div>

    <div class="ms-toolbar">
      <span class="ms-project-label">项目</span>
      <el-select v-model="projectId" placeholder="选择项目" style="width: 220px">
        <el-option v-for="p in projects" :key="p.id" :label="p.title + (p.status === 'archived' ? '（已归档）' : '')" :value="p.id" />
      </el-select>
      <el-input v-model="keyword" clearable placeholder="搜索里程碑" style="width: 220px" />
      <el-radio-group v-model="statusFilter">
        <el-radio-button value="all">全部</el-radio-button>
        <el-radio-button value="todo">规划中</el-radio-button>
        <el-radio-button value="doing">进行中</el-radio-button>
        <el-radio-button value="done">待验收</el-radio-button>
        <el-radio-button value="accepted">已验收</el-radio-button>
      </el-radio-group>
      <span class="ms-count">显示 {{ matchedCount }} / {{ lanes.length }} 条里程碑（筛选只隐藏内容，不改变坐标轴）</span>
    </div>

    <div class="timeline-legend">
      <span v-for="(color, st) in STATUS_COLOR" :key="st" class="legend-item">
        <i :style="{ background: color }"></i>{{ TASK_STATUS_LABEL[st] || st }}
      </span>
      <span class="legend-item"><i class="deadline-swatch"></i>承诺截止</span>
      <span class="legend-item"><i class="today-swatch"></i>今天</span>
    </div>

    <div v-if="all.length && timeline.days.length" class="timeline-card">
      <div class="timeline-scroll">
        <div class="timeline-grid" :style="{ gridTemplateColumns: '220px repeat(' + timeline.days.length + ', ' + COL_W + 'px)' }">
          <div class="tl-corner" style="grid-column:1;grid-row:1">里程碑 / 时间</div>

          <div v-for="(d, di) in timeline.days" :key="d.date" class="tl-date" :class="{ 'is-today': d.isToday }"
            :style="{ gridColumn: (di + 2) + '', gridRow: '1' }">
            <span>{{ d.label }}</span><small>周{{ d.weekday }}</small>
          </div>

          <template v-for="(m, mi) in lanes" :key="m.id">
            <div class="tl-name" :class="{ 'is-filtered': !isMatched(m) }" :style="{ gridColumn: '1', gridRow: (mi + 2) + '' }" @click="openDetail(m)">
              <div class="tl-name-title"><el-icon><Flag /></el-icon>{{ m.title }}</div>
              <div class="tl-name-sub">{{ doneCount(m) }}/{{ taskCount(m) }} 子任务 · {{ ownerName(m.owner) }} · 工期 {{ m.duration || 1 }} 天</div>
            </div>
            <div v-for="d in timeline.days" :key="m.id + d.date" class="tl-cell" :class="{ 'is-today': d.isToday, 'is-filtered': !isMatched(m) }" :style="{ gridColumn: timeline.days.indexOf(d) + 2 + '', gridRow: (mi + 2) + '' }"></div>
            <div class="tl-bar-wrap" :class="{ 'is-filtered': !isMatched(m) }" :style="{ gridColumn: '2 / span ' + timeline.days.length, gridRow: (mi + 2) + '' }">
              <div class="tl-bar" :style="barStyle(m)" @click="openDetail(m)" :title="m.title + '（计划工期 ' + (m.duration || 1) + ' 天）'">
                <span class="tl-bar-text">{{ m.title }}</span>
                <el-tag v-if="isOverdue(m)" type="danger" size="small" class="tl-overdue">逾期</el-tag>
              </div>
              <div class="tl-deadline" :style="{ left: deadlineLeft(m) }" :title="'承诺截止：' + (m.commitment?.dueDate || m.dueDate || '—')"></div>
            </div>
          </template>

          <div v-if="timeline.todayIndex >= 0" class="tl-today-line"
            :style="{ gridColumn: (timeline.todayIndex + 2) + '', gridRow: '2 / span ' + lanes.length }"></div>
        </div>
      </div>
    </div>
    <el-empty v-else-if="!loading" description="没有符合条件的里程碑" />

    <el-drawer v-model="childrenVisible" :title="selected?.title + ' · 详情'" size="480px">
      <template v-if="selected">
        <div class="ms-detail-meta">
          <p>{{ selected.desc }}</p>
          <p>状态：<span :style="{ color: STATUS_COLOR[selected.status] || STATUS_COLOR.todo }">{{ TASK_STATUS_LABEL[selected.status] || selected.status }}</span> · {{ doneCount(selected) }}/{{ taskCount(selected) }} 子任务已完成</p>
          <p>计划：{{ selected.startDate || '—' }} 起，工期 {{ selected.duration || 1 }} 天，计划结束 {{ planEnd(selected) }}</p>
          <p>承诺截止：{{ (selected.commitment?.dueDate || selected.dueDate) || '—' }}</p>
          <p v-if="isOverdue(selected)" class="ms-warn"><el-icon><WarningFilled /></el-icon> 里程碑已逾期，下面标红的子任务拖慢了进度：</p>
        </div>
        <div class="child-title">子任务（点「看板定位」跳到对应卡片）</div>
        <div class="child-list">
          <div v-for="t in draggingChildren" :key="t.id" class="child-row" :class="{ 'is-dragging': t.dragging }">
            <div class="child-info">
              <div class="child-name">{{ t.title }}</div>
              <div class="child-meta">
                {{ TASK_STATUS_LABEL[t.status] || t.status }} · 截止 {{ t.dueDate || '—' }}
                <span v-if="t.days !== null && t.days < 0" class="child-overdue">逾期 {{ -t.days }} 天</span>
              </div>
            </div>
            <el-button link type="primary" size="small" @click="locateTask(t)">看板定位</el-button>
          </div>
        </div>
        <el-empty v-if="!draggingChildren.length" description="这个里程碑下还没有子任务" />
        <div v-if="canManage" class="drawer-foot">
          <el-button type="primary" plain size="small" @click="openEdit(selected)">编辑里程碑</el-button>
          <el-button type="danger" plain size="small" @click="removeMilestone(selected)">删除里程碑</el-button>
        </div>
      </template>
    </el-drawer>

    <MilestoneFormDialog v-model="formVisible" :milestone="editingMilestone" :members="memberStore.memberList" @submit="submitMilestone" />
  </div>
</template>

<style scoped lang="scss">
.ms-page { padding: 18px; }
.ms-head { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 14px;
  h2 { margin: 0 0 4px; font-size: 20px; }
  p { margin: 0; color: #909399; font-size: 13px; }
}
.ms-toolbar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
.ms-count { color: #909399; font-size: 12px; margin-left: auto; }
.ms-project-label { font-size: 13px; color: #606266; }
.timeline-legend { display: flex; gap: 14px; align-items: center; margin-bottom: 10px; font-size: 12px; color: #6b7280; }
.legend-item { display: inline-flex; align-items: center; gap: 5px;
  i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
  .deadline-swatch { background: #fff; border-left: 2px solid #303133; width: 2px; height: 12px; border-radius: 0; }
  .today-swatch { background: transparent; border-left: 2px dashed #f56c6c; width: 2px; height: 12px; border-radius: 0; }
}
.timeline-card { background: #fff; border: 1px solid #e8eaef; border-radius: 12px; overflow: hidden; }
.timeline-scroll { overflow: auto; max-height: calc(100vh - 260px); }
.timeline-grid { display: grid; position: relative; min-height: 200px; width: max-content; }
.tl-corner, .tl-date { position: sticky; top: 0; z-index: 5; height: 40px; display: flex; align-items: center; justify-content: center; background: #f7f8fa; border-bottom: 1px solid #e8eaef; border-right: 1px solid #eef0f4; font-size: 12px; }
.tl-corner { left: 0; z-index: 8; justify-content: flex-start; padding-left: 12px; color: #909399; }
.tl-date { flex-direction: column; gap: 0; line-height: 1.25; color: #4b5563;
  small { color: #c0c4cc; font-size: 9px; }
  &.is-today { color: #f56c6c; font-weight: 700; background: #fff8f8; }
}
.tl-name { position: sticky; left: 0; z-index: 4; height: 40px; padding: 0 10px; display: flex; flex-direction: column; justify-content: center; gap: 2px; background: #fff; border-bottom: 1px solid #f2f3f5; border-right: 1px solid #e8eaef; cursor: pointer;
  &:hover { background: #f5f9ff; }
}
.tl-name-title { display: flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 600; color: #1f2430; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tl-name-sub { font-size: 10px; color: #9ca3af; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tl-cell { height: 40px; border-bottom: 1px solid #f2f3f5; border-right: 1px solid #fafafa;
  &.is-today { background: #fffafa; }
}
.tl-bar-wrap { position: relative; pointer-events: none; z-index: 2; }
.tl-bar { position: absolute; top: 7px; height: 26px; border-radius: 8px; display: flex; align-items: center; justify-content: center; gap: 6px; color: #fff; font-size: 11px; font-weight: 600; cursor: pointer; pointer-events: auto; box-shadow: 0 4px 10px -4px rgba(0,0,0,.35); transition: transform .15s, box-shadow .15s;
  &:hover { transform: translateY(-1px); box-shadow: 0 8px 16px -6px rgba(0,0,0,.45); }
}
.tl-bar-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tl-overdue { flex: none; }
.tl-deadline { position: absolute; top: 4px; height: 32px; width: 2px; background: #303133; opacity: .85; pointer-events: none; }
.tl-today-line { border-left: 2px dashed #f56c6c; z-index: 3; pointer-events: none; }
.ms-detail-meta { margin-bottom: 12px; font-size: 13px; p { margin: 4px 0; } }
.ms-warn { color: #f56c6c; display: flex; align-items: center; gap: 4px; }
.child-title { font-size: 12px; color: #909399; margin: 10px 0 6px; }
.child-list { display: flex; flex-direction: column; gap: 6px; }
.child-row { display: flex; align-items: center; justify-content: space-between; padding: 8px 10px; border: 1px solid #e8eaef; border-radius: 8px; background: #fff;
  &.is-dragging { border-color: #fecdd3; background: #fff8f8; }
}
.child-name { font-size: 13px; font-weight: 500; }
.child-meta { font-size: 11px; color: #909399; margin-top: 2px; }
.child-overdue { color: #f56c6c; margin-left: 6px; }
.drawer-foot { margin-top: 16px; text-align: right; display: flex; justify-content: flex-end; gap: 8px; }
.ms-head-actions { display: flex; align-items: center; gap: 8px; }
/* 筛选只隐藏内容，坐标轴保持不变 */
.tl-name.is-filtered { opacity: .35; }
.tl-cell.is-filtered { background: #fafafa; }
.tl-bar-wrap.is-filtered { visibility: hidden; }
</style>
