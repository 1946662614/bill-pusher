<!--
  模板配置页 — 自定义邮件标题、正文、附件名模板，支持实时预览
  可用变量：{合同号} {客户名} {账期} {年} {月} {日} {当前时间}
  同时配置发送策略（单独/合并）和发送间隔
-->
<template>
  <div style="max-width:700px">
    <h2 style="margin-bottom:20px">邮件模板配置</h2>

    <el-alert type="info" :closable="false" style="margin-bottom:16px">
      可用变量：<code>{合同号}</code> <code>{客户名}</code> <code>{账期}</code>
      <code>{年}</code> <code>{月}</code> <code>{日}</code> <code>{当前时间}</code>
    </el-alert>

    <el-form :model="form" label-width="120px">
      <el-form-item label="邮件标题模板">
        <el-input v-model="form.subject" placeholder="{客户名} - {账期} 账单通知" />
      </el-form-item>
      <el-form-item label="邮件正文模板">
        <el-input v-model="form.body" type="textarea" :rows="5" placeholder="输入邮件正文..." />
      </el-form-item>
      <el-form-item label="附件文件名模板">
        <el-input v-model="form.attachmentName" placeholder="{合同号}_{账期}_账单" />
      </el-form-item>
      <el-form-item label="发送策略">
        <el-radio-group v-model="form.sendMode">
          <el-radio value="separate">每个合同号单独发送</el-radio>
          <el-radio value="merged">同一客户多合同号合并发送</el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="发送间隔(秒)">
        <el-input-number v-model="form.sendDelay" :min="0" :max="30" />
        <span style="margin-left:8px;color:#999">避免SMTP限流，0表示无间隔</span>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="saveTemplate">💾 保存模板</el-button>
      </el-form-item>
    </el-form>

    <h3 style="margin-top:30px">预览效果</h3>
    <el-card style="margin-top:10px">
      <p><strong>标题：</strong>{{ previewSubject }}</p>
      <p><strong>附件名：</strong>{{ previewAttachmentName }}.xlsx</p>
      <p><strong>正文：</strong></p>
      <pre style="white-space:pre-wrap;background:#f5f5f5;padding:10px;border-radius:4px">{{ previewBody }}</pre>
    </el-card>
  </div>
</template>

<script setup>
import { reactive, computed, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { useAppStore } from '../stores/app'

const store = useAppStore()
const form = reactive({
  subject: '',
  body: '',
  attachmentName: '',
  sendMode: 'separate',
  sendDelay: 2
})

onMounted(async () => {
  await store.loadSettings()
  form.subject = store.templateConfig.subject
  form.body = store.templateConfig.body
  form.attachmentName = store.templateConfig.attachmentName
  form.sendMode = store.sendMode
  form.sendDelay = store.sendDelay
})

function renderPreview(tpl) {
  const now = new Date()
  return tpl
    .replaceAll('{合同号}', 'HT-2024-001')
    .replaceAll('{客户名}', '示例客户')
    .replaceAll('{账期}', '2025-01')
    .replaceAll('{年}', String(now.getFullYear()))
    .replaceAll('{月}', String(now.getMonth() + 1).padStart(2, '0'))
    .replaceAll('{日}', String(now.getDate()).padStart(2, '0'))
    .replaceAll('{当前时间}', now.toLocaleString('zh-CN'))
}

const previewSubject = computed(() => renderPreview(form.subject))
const previewBody = computed(() => renderPreview(form.body))
const previewAttachmentName = computed(() => renderPreview(form.attachmentName))

async function saveTemplate() {
  store.templateConfig.subject = form.subject
  store.templateConfig.body = form.body
  store.templateConfig.attachmentName = form.attachmentName
  store.sendMode = form.sendMode
  store.sendDelay = form.sendDelay
  await window.api.saveSettings({
    template_subject: form.subject,
    template_body: form.body,
    template_attachment_name: form.attachmentName,
    send_mode: form.sendMode,
    send_delay: String(form.sendDelay)
  })
  ElMessage.success('模板配置已保存')
}
</script>
