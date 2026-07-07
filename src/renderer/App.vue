<template>
  <el-container style="height: 100vh">
    <el-aside width="200px" style="background: #304156; display: flex; flex-direction: column">
      <div style="padding: 20px; color: #fff; font-size: 16px; text-align: center">
        账单推送系统
      </div>
      <el-menu
        :default-active="currentRoute"
        background-color="#304156"
        text-color="#bfcbd9"
        active-text-color="#409eff"
        router
        style="flex:1"
      >
        <el-menu-item index="/dashboard">
          <span>📊 推送面板</span>
        </el-menu-item>
        <el-menu-item index="/contracts">
          <span>📋 合同号管理</span>
        </el-menu-item>
        <el-menu-item index="/templates">
          <span>📝 模板配置</span>
        </el-menu-item>
        <el-menu-item index="/smtp">
          <span>⚙️ SMTP配置</span>
        </el-menu-item>
        <el-menu-item index="/logs">
          <span>📜 发送日志</span>
        </el-menu-item>
      </el-menu>
      <div style="padding: 16px 12px; color: #8b9bb4; font-size: 12px; text-align: center; border-top: 1px solid #4a5568; line-height: 1.6">
        账单自动推送系统 v1.0<br/>
        Developer: Henry
      </div>
    </el-aside>
    <el-main style="padding: 20px; background: #f0f2f5">
      <router-view />
    </el-main>
  </el-container>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
const route = useRoute()
const currentRoute = computed(() => route.path)
</script>
