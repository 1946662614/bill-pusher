<!--
  账单自动推送系统 — 根组件
  布局：左侧深色导航栏 + 右侧内容区
  使用 Element Plus 的 el-container / el-aside / el-menu 实现
-->
<template>
  <el-container style="height: 100vh">
    <!-- 左侧导航栏 -->
    <el-aside width="200px" style="background: #304156; display: flex; flex-direction: column">
      <div style="padding: 20px; color: #fff; font-size: 16px; text-align: center">
        账单推送系统
      </div>

      <!-- 导航菜单，router 属性让菜单项自动跳转路由 -->
      <el-menu
        :default-active="currentRoute"
        background-color="#304156"
        text-color="#bfcbd9"
        active-text-color="#409eff"
        router
        style="flex:1"
      >
        <el-menu-item index="/dashboard">   <span>📊 推送面板</span>   </el-menu-item>
        <el-menu-item index="/contracts">   <span>📋 合同号管理</span> </el-menu-item>
        <el-menu-item index="/templates">   <span>📝 模板配置</span>   </el-menu-item>
        <el-menu-item index="/smtp">        <span>⚙️ SMTP配置</span>  </el-menu-item>
        <el-menu-item index="/logs">        <span>📜 发送日志</span>   </el-menu-item>
      </el-menu>

      <!-- 底部开发者信息 -->
      <div style="padding: 16px 12px; color: #8b9bb4; font-size: 12px; text-align: center; border-top: 1px solid #4a5568; line-height: 1.6">
        账单自动推送系统 v1.0<br/>
        Developer: Henry
      </div>
    </el-aside>

    <!-- 右侧主内容区，由 <router-view> 动态渲染当前页面 -->
    <el-main style="padding: 20px; background: #f0f2f5">
      <router-view />
    </el-main>
  </el-container>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
const route = useRoute()
// 当前激活的路由路径，用于菜单高亮
const currentRoute = computed(() => route.path)
</script>
