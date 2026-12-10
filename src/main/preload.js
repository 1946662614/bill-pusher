/**
 * 预加载脚本 — 安全的 IPC 通信桥接（v2）
 * 渲染进程只能调用这里暴露的方法。
 */

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('api', {
  // 启动数据 / 数据目录
  getBootstrap: () => ipcRenderer.invoke('get-bootstrap'),
  openDataDir: () => ipcRenderer.invoke('open-data-dir'),

  // 合同
  getContracts: () => ipcRenderer.invoke('get-contracts'),
  getContractsSummary: (period) => ipcRenderer.invoke('get-contracts-summary', period),
  getContractDetail: (contractNo, period) => ipcRenderer.invoke('get-contract-detail', contractNo, period),
  createContract: (data) => ipcRenderer.invoke('create-contract', data),
  updateContract: (id, data) => ipcRenderer.invoke('update-contract', id, data),
  saveContract: (contract) => ipcRenderer.invoke('save-contract', contract),
  deleteContract: (id) => ipcRenderer.invoke('delete-contract', id),
  toggleContract: (id, enabled) => ipcRenderer.invoke('toggle-contract', id, enabled),
  importContracts: (filePath) => ipcRenderer.invoke('import-contracts', filePath),
  exportContracts: (period) => ipcRenderer.invoke('export-contracts', period),

  // 账单导入
  selectBillFiles: () => ipcRenderer.invoke('select-bill-files'),
  parseBillFiles: (filePaths) => ipcRenderer.invoke('parse-bill-files', filePaths),
  commitImport: (rows) => ipcRenderer.invoke('commit-import', rows),
  getImportBatches: () => ipcRenderer.invoke('get-import-batches'),
  getImportBatch: (id) => ipcRenderer.invoke('get-import-batch', id),
  undoImportBatch: (id) => ipcRenderer.invoke('undo-import-batch', id),
  exportImportBatch: (id) => ipcRenderer.invoke('export-import-batch', id),

  // 兼容旧账单接口
  selectBillFile: () => ipcRenderer.invoke('select-bill-file'),
  parseBill: (filePath) => ipcRenderer.invoke('parse-bill', filePath),

  // 账单维护
  updateBill: (id, data) => ipcRenderer.invoke('update-bill', id, data),
  voidBill: (id) => ipcRenderer.invoke('void-bill', id),
  getBillVersions: (id) => ipcRenderer.invoke('get-bill-versions', id),

  // 工作台 / 发送
  getDashboard: (period) => ipcRenderer.invoke('get-dashboard', period),
  getSendCandidates: (period, tab) => ipcRenderer.invoke('get-send-candidates', period, tab),
  previewSend: (payload) => ipcRenderer.invoke('preview-send', payload),
  sendBills: (payload) => ipcRenderer.invoke('send-bills', payload),
  sendSingle: (payload) => ipcRenderer.invoke('send-single', payload),
  sendEmails: (emailList) => ipcRenderer.invoke('send-emails', emailList), // 兼容旧接口
  testSmtp: (config) => ipcRenderer.invoke('test-smtp', config),
  resendEmail: (data) => ipcRenderer.invoke('resend-email', data),

  // 发送日志
  getLogs: (filters) => ipcRenderer.invoke('get-logs', filters),
  exportLogs: (filters) => ipcRenderer.invoke('export-logs', filters),

  // 模板
  getTemplates: () => ipcRenderer.invoke('get-templates'),
  saveTemplate: (data) => ipcRenderer.invoke('save-template', data),
  deleteTemplate: (id) => ipcRenderer.invoke('delete-template', id),
  setDefaultTemplate: (id) => ipcRenderer.invoke('set-default-template', id),
  duplicateTemplate: (id) => ipcRenderer.invoke('duplicate-template', id),

  // SMTP 账号
  getSmtpAccounts: () => ipcRenderer.invoke('get-smtp-accounts'),
  saveSmtpAccount: (data) => ipcRenderer.invoke('save-smtp-account', data),
  deleteSmtpAccount: (id) => ipcRenderer.invoke('delete-smtp-account', id),
  setDefaultSmtp: (id) => ipcRenderer.invoke('set-default-smtp', id),
  testSmtpAccount: (id) => ipcRenderer.invoke('test-smtp-account', id),

  // 设置
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
  getParseRules: () => ipcRenderer.invoke('get-parse-rules'),
  saveParseRules: (rules) => ipcRenderer.invoke('save-parse-rules', rules),

  // 其他
  exportUnmatched: (items) => ipcRenderer.invoke('export-unmatched', items),
  logError: (msg, data) => ipcRenderer.invoke('log-error', msg, data),
  logInfo: (msg, data) => ipcRenderer.invoke('log-info', msg, data),
  getLogPath: () => ipcRenderer.invoke('get-log-path')
})
