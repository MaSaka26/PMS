<script setup>
// src/layout/components/aside.vue
// 侧栏：一级菜单（项目看板/里程碑/任务看板/成员），随路由高亮。
import { computed, inject } from 'vue'
import { useRoute } from 'vue-router'
import {
    Folder, User,
    Location, Odometer
} from '@element-plus/icons-vue'

const { isCollapse } = inject('layout')
const route = useRoute()

// 看板类一级菜单统一高亮到 /xxx/board；项目详情归到项目看板
const activeMenu = computed(() => {
    const parts = route.path.split('/').filter(Boolean)
    if (parts[0] === 'project' && parts.length >= 2 && parts[1] !== 'board') {
        return '/project/board'
    }
    return route.path
})

// 菜单和 router 里的路由一一对应，全部为一级直达项
const menus = [
    // 一级菜单直接进看板，不再展开二级下拉
    { path: '/project/board', title: '项目管理', icon: Folder },
    { path: '/milestone/board', title: '里程碑管理', icon: Location },
    { path: '/task/board', title: '任务管理', icon: Odometer },
    { path: '/member', title: '成员管理', icon: User },
]
</script>

<template>
    <!-- router 属性：点击菜单自动跳转到 index 对应的路径 -->
    <el-menu class="aside-menu" :default-active="activeMenu" :collapse="isCollapse" router>
        <template v-for="item in menus" :key="item.path">
            <el-menu-item :index="item.path">
                <el-icon>
                    <component :is="item.icon" />
                </el-icon>
                <template #title>
                    <span class="menu-title">{{ item.title }}</span>
                </template>
            </el-menu-item>
        </template>
    </el-menu>
</template>

<style scoped>
.aside-menu {
    height: 100%;
    border-right: none;
}

.menu-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.llline {
    height: 8px;
    background: #ffffff;
    font-size: 10px;
}
</style>
