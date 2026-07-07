<!--
  SMTP 配置页 — 设置发件邮箱服务器信息，支持连接测试
-->
<template>
  <div style="max-width:600px">
    <h2 style="margin-bottom:20px">SMTP 邮件配置</h2>
    <el-form :model="form" label-width="100px">
      <el-form-item label="SMTP服务器">
        <el-input v-model="form.host" placeholder="如 smtp.qq.com" />
      </el-form-item>
      <el-form-item label="端口">
        <el-input v-model="form.port" placeholder="465" />
      </el-form-item>
      <el-form-item label="SSL加密">
        <el-select v-model="form.secure" style="width:100%">
          <el-option label="开启 (SSL)" value="true" />
          <el-option label="关闭" value="false" />
        </el-select>
      </el-form-item>
      <el-form-item label="发件邮箱">
        <el-input v-model="form.user" placeholder="admin@company.com" />
      </el-form-item>
      <el-form-item label="授权码/密码">
        <el-input v-model="form.pass" type="password" show-password placeholder="SMTP授权码" />
      </el-form-item>
      <el-form-item label="发件人名称">
        <el-input v-model="form.senderName" placeholder="XX公司财务部" />
      </el-form-item>
      <el-form-item>
        <el-button type="success" @click="testSmtp">🔍 测试连接</el-button>
        <el-button type="primary" @click="saveSmtp">💾 保存配置</el-button>
      </el-form-item>
    </el-form>
  </div>
</template>

<script setup>
import { reactive, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { useAppStore } from '../stores/app'

const store = useAppStore()
const form = reactive({ ...store.smtpConfig })

onMounted(async () => {
  await store.loadSettings()
  Object.assign(form, store.smtpConfig)
})

async function testSmtp() {
  const result = await window.api.testSmtp({ ...form })
  if (result.success) {
    ElMessage.success('SMTP连接测试成功！')
  } else {
    ElMessage.error(`连接失败: ${result.error}`)
  }
}

async function saveSmtp() {
  Object.assign(store.smtpConfig, form)
  await window.api.saveSettings({
    smtp_host: form.host,
    smtp_port: form.port,
    smtp_secure: form.secure,
    smtp_user: form.user,
    smtp_pass: form.pass,
    smtp_sender_name: form.senderName
  })
  ElMessage.success('SMTP配置已保存')
}
</script>
