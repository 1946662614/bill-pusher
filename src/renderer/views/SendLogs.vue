<!--
  发送日志页 — 查询历史发送记录，支持按条件筛选、导出、单独重发
-->
<template>
  <div>
    <h2 style="margin-bottom:16px">发送日志</h2>

    <el-form :inline="true" :model="filters" style="margin-bottom:16px">
      <el-form-item label="合同号">
        <el-input v-model="filters.contract_no" placeholder="模糊搜索" clearable />
      </el-form-item>
      <el-form-item label="状态">
        <el-select v-model="filters.status" clearable placeholder="全部">
          <el-option label="成功" value="success" />
          <el-option label="失败" value="failed" />
        </el-select>
      </el-form-item>
      <el-form-item label="日期从">
        <el-date-picker v-model="filters.date_from" type="date" value-format="YYYY-MM-DD" />
      </el-form-item>
      <el-form-item label="到">
        <el-date-picker v-model="filters.date_to" type="date" value-format="YYYY-MM-DD" />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="loadLogs">查询</el-button>
        <el-button @click="exportLogs">📥 导出</el-button>
      </el-form-item>
    </el-form>

    <el-table :data="logs" border stripe style="width:100%">
      <el-table-column prop="sent_at" label="发送时间" width="170" />
      <el-table-column prop="contract_no" label="合同号" width="150" />
      <el-table-column prop="customer_name" label="客户名" width="150" />
      <el-table-column prop="recipient" label="收件人" min-width="200" />
      <el-table-column prop="subject" label="邮件标题" min-width="200" show-overflow-tooltip />
      <el-table-column prop="attachment" label="附件" width="160" show-overflow-tooltip />
      <el-table-column label="状态" width="80" align="center">
        <template #default="{ row }">
          <el-tag :type="row.status === 'success' ? 'success' : 'danger'" size="small">
            {{ row.status === 'success' ? '成功' : '失败' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="error_msg" label="失败原因" width="200" show-overflow-tooltip />
      <el-table-column label="操作" width="100" align="center">
        <template #default="{ row }">
          <el-button size="small" type="warning" @click="resend(row)" :loading="resendingId === row.id">
            重发
          </el-button>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useAppStore } from '../stores/app'

const store = useAppStore()
const logs = ref([])
const resendingId = ref(null)
const filters = ref({
  contract_no: '',
  status: '',
  date_from: '',
  date_to: ''
})

onMounted(async () => {
  await store.loadSettings()
  loadLogs()
})

async function loadLogs() {
  logs.value = await window.api.getLogs({ ...filters.value })
}

async function exportLogs() {
  const savedPath = await window.api.exportLogs({ ...filters.value })
  if (savedPath) {
    ElMessage.success(`日志已导出到: ${savedPath}`)
  }
}

async function resend(row) {
  try {
    await ElMessageBox.confirm(
      `确定重新发送给 ${row.customer_name}（${row.recipient}）？`,
      '确认重发',
      { type: 'warning' }
    )
  } catch (_) {
    return  // 用户取消重发
  }
  resendingId.value = row.id
  try {
    // 表格行是 Vue 响应式 Proxy，无法直接通过 IPC 结构化克隆，先转成纯对象
    const logEntry = JSON.parse(JSON.stringify(row))
    const result = await window.api.resendEmail({
      smtpConfig: { ...store.smtpConfig },
      logEntry
    })
    if (result.success) {
      ElMessage.success('重发成功！')
    } else if (result.error === 'BILL_FILE_MISSING') {
      ElMessage.warning('原账单文件已不存在，请到推送面板重新选择账单后发送')
    } else {
      ElMessage.error('重发失败: ' + (result.error || '未知错误'))
    }
    await loadLogs()
  } catch (err) {
    ElMessage.error('重发失败: ' + (err.message || err))
  } finally {
    resendingId.value = null
  }
}
</script>
