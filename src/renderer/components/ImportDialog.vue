<template>
  <el-dialog v-model="visible" title="导入合同信息" width="500px" @close="$emit('close')">
    <div style="margin-bottom:12px;text-align:center">
      <el-button type="primary" @click="selectFile">📂 选择文件</el-button>
      <span v-if="filePath" style="margin-left:10px;color:#666;font-size:13px">{{ fileName }}</span>
    </div>
    <div style="color:#999;font-size:13px;margin-bottom:8px">
      支持 .xlsx / .csv，表头需包含：合同号、客户名、账期、邮箱
    </div>
    <template #footer>
      <el-button @click="$emit('close')">取消</el-button>
      <el-button type="primary" @click="doImport" :disabled="!filePath">导入</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ref, computed } from 'vue'
import { ElMessage } from 'element-plus'

const props = defineProps({ modelValue: Boolean })
const emit = defineEmits(['update:modelValue', 'close', 'imported'])
const visible = computed({
  get: () => props.modelValue,
  set: (val) => emit('update:modelValue', val)
})
const filePath = ref(null)
const fileName = ref('')

// Use Electron dialog via IPC instead of el-upload (which uses browser File API, no path)
async function selectFile() {
  const path = await window.api.selectBillFile()
  if (path) {
    filePath.value = path
    fileName.value = path.split('\\').pop()
  }
}

async function doImport() {
  if (!filePath.value) return
  const result = await window.api.importContracts(filePath.value)
  ElMessage.success(`成功导入 ${result.imported} 条合同信息`)
  emit('imported')
  emit('close')
}
</script>
