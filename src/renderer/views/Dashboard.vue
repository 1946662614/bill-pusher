<!--
  推送面板 — 系统核心页面
  流程：选择账单 → 校验匹配 → 勾选合同 → 预览 → 一键发送
-->
<template>
  <div>
    <h2 style="margin-bottom:16px">📊 账单推送面板</h2>

    <!-- 操作区 -->
    <el-card style="margin-bottom:16px">
      <el-row :gutter="16" align="middle">
        <el-col :span="8">
          <el-button type="primary" size="large" @click="selectBill" :disabled="sending">
            📂 选择账单文件
          </el-button>
          <span v-if="store.billFilePath" style="margin-left:10px;color:#666;font-size:13px">
            {{ store.billFilePath.split('\\').pop() }}
          </span>
        </el-col>
        <el-col :span="16">
          <el-space>
            <span style="font-size:14px">匹配: <b>{{ matchCount }}</b> 条</span>
            <span style="font-size:14px;color:#e6a23c">缺信息: <b>{{ missingInfoCount }}</b></span>
            <span style="font-size:14px;color:#f56c6c">缺账单: <b>{{ missingBillCount }}</b></span>
            <el-button size="small" @click="doMatch" :disabled="!store.billFilePath" :loading="matching">
              🔍 校验匹配
            </el-button>
            <el-button
              size="small"
              type="warning"
              @click="exportUnmatched"
              :disabled="store.unmatchedItems.length === 0"
            >
              📥 导出未匹配清单
            </el-button>
          </el-space>
        </el-col>
      </el-row>
    </el-card>

    <!-- 匹配结果 -->
    <el-card>
      <template #header>
        <div style="display:flex;justify-content:space-between;align-items:center">
          <div style="display:flex;align-items:center;gap:8px">
            <span>匹配结果</span>
            <el-input v-model="dashboardSearch" placeholder="搜索合同号或客户名..." clearable size="small" style="width:220px" />
          </div>
          <el-select v-model="matchFilter" size="small" style="width:160px">
            <el-option label="全部" value="all" />
            <el-option label="已匹配" value="matched" />
            <el-option label="缺信息 (账单有)" value="missing_info" />
            <el-option label="缺账单 (库有)" value="missing_bill" />
          </el-select>
        </div>
      </template>

      <el-table :data="filteredResults" border stripe style="width:100%" max-height="400" @selection-change="handleSelectionChange" ref="tableRef">
        <el-table-column type="selection" width="45" />
        <el-table-column label="状态" width="80" align="center">
          <template #default="{ row }">
            <el-tag :type="row.matched ? 'success' : 'warning'" size="small">
              {{ row.matched ? '✓ 匹配' : '⚠ 未匹配' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="sheetName" label="Sheet名称" width="180" />
        <el-table-column prop="contractNo" label="合同号" width="160" />
        <el-table-column prop="customerName" label="客户名" width="150" />
        <el-table-column prop="billingPeriod" label="账期" width="120" />
        <el-table-column prop="email" label="收件邮箱" min-width="200" />
        <el-table-column prop="error" label="备注" width="200" show-overflow-tooltip />
      </el-table>

      <div style="margin-top:16px;text-align:right">
        <el-button
          type="primary"
          size="large"
          @click="showPreview"
          :disabled="selectedCount === 0 || sending"
        >
          🚀 预览并发送 ({{ previewCount }}封)
        </el-button>
      </div>
    </el-card>

    <!-- 发送进度 -->
    <el-dialog v-model="sending" title="正在发送..." width="500px" :close-on-click-modal="false" :show-close="false">
      <el-progress :percentage="sendProgress" :status="sendProgress === 100 ? 'success' : ''" />
      <div style="margin-top:10px;color:#666">{{ sendStatusText }}</div>
      <div v-if="sendProgress === 100" style="margin-top:10px">
        <p>✅ 成功: {{ sendResult.success }} 封</p>
        <p v-if="sendResult.failed > 0" style="color:#f56c6c">❌ 失败: {{ sendResult.failed }} 封</p>
      </div>
      <template #footer>
        <el-button v-if="sendProgress === 100" type="primary" @click="sending = false">关闭</el-button>
      </template>
    </el-dialog>

    <PreviewDialog
      v-model="previewVisible"
      :emailList="previewEmailList"
      @close="previewVisible = false"
      @confirm="doSend"
    />
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { useAppStore } from '../stores/app'
import PreviewDialog from '../components/PreviewDialog.vue'

const store = useAppStore()

const matching = ref(false)
const sending = ref(false)
const previewVisible = ref(false)
const matchFilter = ref('all')
const previewEmailList = ref([])
const sendProgress = ref(0)
const sendStatusText = ref('')
const sendResult = ref({ success: 0, failed: 0 })
const selectedRows = ref([])
const dashboardSearch = ref('')

const matchCount = computed(() => store.matchResults.filter(r => r.matched).length)
const missingInfoCount = computed(() => store.matchResults.filter(r => !r.matched && r.unmatchedType === 'missing_info').length)
const missingBillCount = computed(() => store.matchResults.filter(r => !r.matched && r.unmatchedType === 'missing_bill').length)
const selectedCount = computed(() => selectedRows.value.filter(r => r.matched && r.enabled !== false).length)
// 实际待发送邮件数：合并模式下同一客户多合同号只算一封
const previewCount = computed(() => {
  const enabled = selectedRows.value.filter(r => r.matched && r.enabled !== false)
  if (store.sendMode !== 'merged') return enabled.length
  return new Set(enabled.map(r => `${r.email}||${r.customerName}`)).size
})

function handleSelectionChange(rows) {
  selectedRows.value = rows
}

const filteredResults = computed(() => {
  let list = store.matchResults
  if (matchFilter.value === 'matched') list = list.filter(r => r.matched)
  if (matchFilter.value === 'missing_info') list = list.filter(r => !r.matched && r.unmatchedType === 'missing_info')
  if (matchFilter.value === 'missing_bill') list = list.filter(r => !r.matched && r.unmatchedType === 'missing_bill')
  const q = dashboardSearch.value.trim().toLowerCase()
  if (q) {
    list = list.filter(r =>
      (r.contractNo || '').toLowerCase().includes(q) ||
      (r.customerName || '').toLowerCase().includes(q)
    )
  }
  return list
})

onMounted(async () => {
  await store.loadContracts()
  await store.loadSettings()
})

async function selectBill() {
  const filePath = await window.api.selectBillFile()
  if (!filePath) return
  store.billFilePath = filePath
  await doMatch()
}

async function doMatch() {
  if (!store.billFilePath) {
    ElMessage.warning('请先选择账单文件')
    return
  }
  matching.value = true
  try {
    const sheets = await window.api.parseBill(store.billFilePath)
    store.billSheets = sheets
    await store.loadContracts()

    const results = []
    const unmatched = []

    for (const sheet of sheets) {
      if (!sheet.contractNo) {
        results.push({
          sheetName: sheet.sheetName,
          contractNo: '',
          customerName: '',
          billingPeriod: '',
          email: '',
          matched: false,
          unmatchedType: 'missing_info',
          error: sheet.error || '无法识别合同号'
        })
        unmatched.push({ contractNo: '', customerName: '', sheetName: sheet.sheetName, reason: 'A4单元格无法解析合同号', type: 'missing_info' })
        continue
      }
      const contract = store.contracts.find(c => c.contract_no === sheet.contractNo)
      if (contract) {
        results.push({
          sheetName: sheet.sheetName,
          contractNo: contract.contract_no,
          customerName: contract.customer_name,
          billingPeriod: contract.billing_period,
          email: contract.email,
          matched: true,
          enabled: !!contract.enabled,
          error: contract.enabled ? '' : '已禁用推送'
        })
      } else {
        results.push({
          sheetName: sheet.sheetName,
          contractNo: sheet.contractNo,
          customerName: sheet.customerName || '',
          billingPeriod: '',
          email: '',
          matched: false,
          unmatchedType: 'missing_info',
          error: '合同号未在信息库中找到'
        })
        unmatched.push({
          contractNo: sheet.contractNo,
          customerName: sheet.customerName || '',
          sheetName: sheet.sheetName,
          reason: '合同号未在信息库中找到',
          type: 'missing_info'
        })
      }
    }

    // 信息库中启用但账单中不存在的合同号
    const billContractNos = new Set(sheets.filter(s => s.contractNo).map(s => s.contractNo))
    for (const c of store.contracts) {
      if (c.enabled && !billContractNos.has(c.contract_no)) {
        results.push({
          sheetName: '',
          contractNo: c.contract_no,
          customerName: c.customer_name,
          billingPeriod: c.billing_period,
          email: c.email,
          matched: false,
          unmatchedType: 'missing_bill',
          error: '账单文件中不存在此合同号'
        })
        unmatched.push({
          contractNo: c.contract_no,
          customerName: c.customer_name,
          sheetName: '',
          reason: '账单文件中不存在此合同号的sheet',
          type: 'missing_bill'
        })
      }
    }

    store.matchResults = results
    store.unmatchedItems = unmatched
  } catch (err) {
    ElMessage.error(`解析账单失败: ${err.message}`)
  } finally {
    matching.value = false
  }
}

async function exportUnmatched() {
  let items = store.unmatchedItems
  // 如果当前筛选了某个具体类型，只导出该类型
  if (matchFilter.value === 'missing_info') {
    items = items.filter(i => i.type === 'missing_info')
  } else if (matchFilter.value === 'missing_bill') {
    items = items.filter(i => i.type === 'missing_bill')
  }
  // pinia 响应式 Proxy 无法通过 IPC 结构化克隆（An object could not be cloned），先转为纯对象
  const plainItems = JSON.parse(JSON.stringify(items))
  const savedPath = await window.api.exportUnmatched(plainItems)
  if (savedPath) {
    ElMessage.success(`未匹配清单已导出到: ${savedPath}`)
  }
}

function renderTpl(tpl, data) {
  const now = new Date()
  return tpl
    .replaceAll('{合同号}', data.contractNo || '')
    .replaceAll('{客户名}', data.customerName || '')
    .replaceAll('{账期}', data.billingPeriod || '')
    .replaceAll('{年}', String(now.getFullYear()))
    .replaceAll('{月}', String(now.getMonth() + 1).padStart(2, '0'))
    .replaceAll('{日}', String(now.getDate()).padStart(2, '0'))
    .replaceAll('{当前时间}', now.toLocaleString('zh-CN'))
}

function buildEmailList() {
  const tpl = store.templateConfig
  const enabled = selectedRows.value.filter(r => r.matched && r.enabled !== false)
  console.log('[buildEmailList] selected rows:', selectedRows.value.length, 'enabled:', enabled.length)
  console.log('[buildEmailList] sendMode:', store.sendMode, 'billFilePath:', store.billFilePath)

  if (enabled.length === 0) {
    console.log('[buildEmailList] no enabled contracts')
    return []
  }

  if (store.sendMode === 'merged') {
    // 按「收件邮箱 + 客户名」分组：同一客户的多个合同号合并为一封邮件、多个附件；
    // 不同客户即使共用同一邮箱也不会被错误合并
    const groups = {}
    for (const r of enabled) {
      const key = `${r.email}||${r.customerName}`
      if (!groups[key]) groups[key] = []
      groups[key].push(r)
    }
    const list = []
    for (const rows of Object.values(groups)) {
      const r0 = rows[0]
      const email = r0.email
      const allNos = rows.map(r => r.contractNo).join(',')
      const allPeriods = [...new Set(rows.map(r => r.billingPeriod).filter(Boolean))].join(',')
      // 合并邮件的 {合同号}/{账期} 占位符渲染全部合同号与去重后的账期
      const mergedData = { ...r0, contractNo: allNos, billingPeriod: allPeriods }
      // 同一客户内若模板渲染出相同附件名（如模板未含 {合同号}），追加序号避免覆盖
      const usedNames = new Set()
      const specs = rows.map(r => {
        const base = renderTpl(tpl.attachmentName, r)
        let name = base
        let seq = 2
        while (usedNames.has(name)) {
          name = `${base}(${seq})`
          seq++
        }
        usedNames.add(name)
        return { sheetName: r.sheetName, attachmentName: name }
      })
      list.push({
        contractNo: allNos,
        customerName: r0.customerName,
        to: email,
        subject: renderTpl(tpl.subject, mergedData),
        body: renderTpl(tpl.body, mergedData),
        attachmentName: specs.map(s => s.attachmentName).join('、'),
        attachmentSpecs: specs,
        billFilePath: store.billFilePath,
        sheetName: rows[0].sheetName,
        sheetNames: rows.map(r => r.sheetName)
      })
    }
    console.log('[buildEmailList] merged list:', list.length, 'items')
    return list
  }

  const list = enabled.map(r => {
    const attachmentName = renderTpl(tpl.attachmentName, r)
    return {
      contractNo: r.contractNo,
      customerName: r.customerName,
      to: r.email,
      subject: renderTpl(tpl.subject, r),
      body: renderTpl(tpl.body, r),
      attachmentName,
      attachmentSpecs: [{ sheetName: r.sheetName, attachmentName }],
      billFilePath: store.billFilePath,
      sheetName: r.sheetName
    }
  })
  console.log('[buildEmailList] separate list:', list.length, 'items')
  return list
}

function showPreview() {
  try {
    console.log('[showPreview] called')
    previewEmailList.value = buildEmailList()
    console.log('[showPreview] emailList length:', previewEmailList.value.length)
    if (previewEmailList.value.length === 0) {
      ElMessage.warning('没有可发送的邮件（请检查合同是否已启用且匹配成功）')
      return
    }
    previewVisible.value = true
    console.log('[showPreview] previewVisible set to true')
  } catch (err) {
    console.error('[showPreview] ERROR:', err.message, err.stack)
    window.api.logError('showPreview failed', { message: err.message, stack: err.stack })
    ElMessage.error('生成预览失败: ' + err.message)
  }
}

async function doSend() {
  try {
    console.log('[doSend] called')
    previewVisible.value = false
    sending.value = true
    sendProgress.value = 0
    sendResult.value = { success: 0, failed: 0 }

    const emailList = buildEmailList()
    console.log('[doSend] emailList length:', emailList.length)
    sendStatusText.value = `正在发送 0 / ${emailList.length}...`

    const results = await window.api.sendEmails({
      smtpConfig: { ...store.smtpConfig },
      emailList: JSON.parse(JSON.stringify(emailList)),
      delayMs: store.sendDelay * 1000
    })

    sendResult.value = {
      success: results.filter(r => r.status === 'success').length,
      failed: results.filter(r => r.status === 'failed').length
    }
    sendProgress.value = 100
    sendStatusText.value = '发送完成'

    if (sendResult.value.failed === 0) {
      ElMessage.success(`全部发送成功！共 ${sendResult.value.success} 封`)
    } else {
      ElMessage.warning(`发送完成：成功 ${sendResult.value.success} 封，失败 ${sendResult.value.failed} 封`)
    }
  } catch (err) {
    console.error('[doSend] ERROR:', err.message, err.stack)
    window.api.logError('doSend failed', { message: err.message, stack: err.stack })
    ElMessage.error('发送失败: ' + err.message)
    sending.value = false
  }
}
</script>
