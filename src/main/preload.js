const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('api', {
  // 合同管理
  getContracts: () => ipcRenderer.invoke('get-contracts'),
  saveContract: (contract) => ipcRenderer.invoke('save-contract', contract),
  deleteContract: (id) => ipcRenderer.invoke('delete-contract', id),
  importContracts: (filePath) => ipcRenderer.invoke('import-contracts', filePath),
  toggleContract: (id, enabled) => ipcRenderer.invoke('toggle-contract', id, enabled),

  // 账单
  selectBillFile: () => ipcRenderer.invoke('select-bill-file'),
  parseBill: (filePath) => ipcRenderer.invoke('parse-bill', filePath),

  // 发送
  sendEmails: (emailList) => ipcRenderer.invoke('send-emails', emailList),
  testSmtp: (config) => ipcRenderer.invoke('test-smtp', config),
  resendEmail: (data) => ipcRenderer.invoke('resend-email', data),

  // 日志
  getLogs: (filters) => ipcRenderer.invoke('get-logs', filters),
  exportLogs: (filters) => ipcRenderer.invoke('export-logs', filters),

  // 配置
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),

  // 导出未匹配
  exportUnmatched: (items) => ipcRenderer.invoke('export-unmatched', items),

  // 日志
  logError: (msg, data) => ipcRenderer.invoke('log-error', msg, data),
  logInfo: (msg, data) => ipcRenderer.invoke('log-info', msg, data),
  getLogPath: () => ipcRenderer.invoke('get-log-path')
})
