<template>
  <el-dialog v-model="visible" title="发送预览确认" width="800px" top="5vh" @close="emit('close')">
    <el-alert type="warning" :closable="false" style="margin-bottom:12px">
      请确认以下 {{ emailList.length }} 封邮件无误后，点击"确认发送"
    </el-alert>
    <el-table :data="emailList" border stripe max-height="450">
      <el-table-column type="index" label="#" width="50" />
      <el-table-column prop="contractNo" label="合同号" width="130" />
      <el-table-column prop="customerName" label="客户名" width="120" />
      <el-table-column prop="to" label="收件人" min-width="180" />
      <el-table-column prop="subject" label="标题" min-width="200" show-overflow-tooltip />
      <el-table-column prop="attachmentName" label="附件" width="180" show-overflow-tooltip>
        <template #default="{ row }">
          <el-tag v-if="row.attachmentSpecs && row.attachmentSpecs.length > 1" size="small" type="success" style="margin-right:4px">{{ row.attachmentSpecs.length }}个附件</el-tag>
          <span>{{ row.attachmentName }}</span>
        </template>
      </el-table-column>
    </el-table>
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" @click="onConfirm">🚀 确认发送</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  modelValue: Boolean,
  emailList: { type: Array, default: () => [] }
})
const emit = defineEmits(['update:modelValue', 'close', 'confirm'])

const visible = computed({
  get: () => props.modelValue,
  set: (val) => emit('update:modelValue', val)
})

function onConfirm() {
  visible.value = false
  emit('confirm')
}
</script>
