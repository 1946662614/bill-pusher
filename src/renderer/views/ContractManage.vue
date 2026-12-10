<!--
  合同号管理页 — 合同信息的增删改查、批量导入/导出、批量修改账期
-->
<template>
  <div>
    <div style="display:flex;justify-content:space-between;margin-bottom:16px">
      <h2 style="margin:0">合同号管理</h2>
      <div>
        <el-button type="warning" @click="showBatchPeriod = true">📅 批量修改账期</el-button>
        <el-button type="success" @click="showImport = true">📥 批量导入</el-button>
        <el-button @click="exportContracts">📤 导出</el-button>
        <el-button type="primary" @click="showDialog(null)">➕ 新增合同</el-button>
      </div>
    </div>

    <div style="margin-bottom:12px; display:flex; gap:8px">
      <el-input
        v-model="searchText"
        placeholder="搜索合同号或客户名..."
        clearable
        style="width:300px"
        @keyup.enter="doSearch"
      />
      <el-button type="primary" @click="doSearch">🔍 搜索</el-button>
    </div>

    <el-table :data="filteredContracts" border stripe style="width:100%">
      <el-table-column prop="contract_no" label="合同号" width="160" />
      <el-table-column prop="customer_name" label="客户名" width="160" />
      <el-table-column prop="billing_period" label="账期" width="120" />
      <el-table-column prop="email" label="收件邮箱" min-width="200" />
      <el-table-column label="推送" width="80" align="center">
        <template #default="{ row }">
          <el-switch :model-value="!!row.enabled" @change="toggleRow(row)" />
        </template>
      </el-table-column>
      <el-table-column label="操作" width="160" align="center">
        <template #default="{ row }">
          <el-button size="small" @click="showDialog(row)">编辑</el-button>
          <el-button size="small" type="danger" @click="deleteRow(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="dialogVisible" :title="editingId ? '编辑合同' : '新增合同'" width="480px">
      <el-form :model="form" label-width="80px">
        <el-form-item label="合同号">
          <el-input v-model="form.contract_no" />
        </el-form-item>
        <el-form-item label="客户名">
          <el-input v-model="form.customer_name" />
        </el-form-item>
        <el-form-item label="账期">
          <el-input v-model="form.billing_period" placeholder="如 2025-01" />
        </el-form-item>
        <el-form-item label="邮箱">
          <el-input v-model="form.email" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="save">保存</el-button>
      </template>
    </el-dialog>

    <!-- 批量修改账期 -->
    <el-dialog v-model="showBatchPeriod" title="批量修改账期" width="400px">
      <el-form label-width="80px">
        <el-form-item label="新账期">
          <el-input v-model="newPeriod" placeholder="如 2025-07" />
        </el-form-item>
      </el-form>
      <div style="color:#999;font-size:13px">将把所有 {{ store.contracts.length }} 条合同的账期统一修改为上述值</div>
      <template #footer>
        <el-button @click="showBatchPeriod = false">取消</el-button>
        <el-button type="primary" @click="doBatchPeriod">确认修改</el-button>
      </template>
    </el-dialog>

    <ImportDialog v-model="showImport" @close="showImport = false" @imported="store.loadContracts()" />
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useAppStore } from '../stores/app'
import ImportDialog from '../components/ImportDialog.vue'

const store = useAppStore()
const dialogVisible = ref(false)
const editingId = ref(null)
const showImport = ref(false)
const showBatchPeriod = ref(false)
const newPeriod = ref('')
const searchText = ref('')
const searchQuery = ref('')
const form = reactive({ contract_no: '', customer_name: '', billing_period: '', email: '' })

const filteredContracts = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return store.contracts
  return store.contracts.filter(c =>
    c.contract_no.toLowerCase().includes(q) ||
    c.customer_name.toLowerCase().includes(q)
  )
})

function doSearch() {
  searchQuery.value = searchText.value
}

async function exportContracts() {
  const savedPath = await window.api.exportContracts()
  if (savedPath) {
    ElMessage.success(`合同信息已导出到: ${savedPath}`)
  }
}

onMounted(() => store.loadContracts())

function showDialog(row) {
  if (row) {
    editingId.value = row.id
    Object.assign(form, row)
  } else {
    editingId.value = null
    form.contract_no = ''
    form.customer_name = ''
    form.billing_period = ''
    form.email = ''
  }
  dialogVisible.value = true
}

async function save() {
  await window.api.saveContract({
    id: editingId.value,
    contract_no: form.contract_no,
    customer_name: form.customer_name,
    billing_period: form.billing_period,
    email: form.email,
    enabled: 1
  })
  ElMessage.success('保存成功')
  dialogVisible.value = false
  await store.loadContracts()
}

async function deleteRow(row) {
  try {
    await ElMessageBox.confirm(`确定删除合同 ${row.contract_no}？`, '确认', { type: 'warning' })
  } catch (_) {
    return  // 用户取消删除
  }
  await window.api.deleteContract(row.id)
  ElMessage.success('已删除')
  await store.loadContracts()
}

async function toggleRow(row) {
  const newVal = row.enabled ? 0 : 1
  await window.api.toggleContract(row.id, newVal)
  await store.loadContracts()
}

async function doBatchPeriod() {
  if (!newPeriod.value.trim()) {
    ElMessage.warning('请输入新账期')
    return
  }
  try {
    await ElMessageBox.confirm(
      `确定将所有 ${store.contracts.length} 条合同的账期改为「${newPeriod.value}」？`,
      '确认批量修改',
      { type: 'warning' }
    )
  } catch (_) {
    return  // 用户取消批量修改
  }
  for (const c of store.contracts) {
    await window.api.saveContract({
      id: c.id,
      contract_no: c.contract_no,
      customer_name: c.customer_name,
      billing_period: newPeriod.value,
      email: c.email,
      enabled: c.enabled
    })
  }
  ElMessage.success(`已更新 ${store.contracts.length} 条合同的账期为「${newPeriod.value}」`)
  showBatchPeriod.value = false
  newPeriod.value = ''
  await store.loadContracts()
}
</script>
