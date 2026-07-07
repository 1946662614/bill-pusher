/**
 * 预加载脚本 — 安全的 IPC 通信桥接
 * 
 * 通过 contextBridge 向渲染进程暴露有限的安全 API，
 * 渲染进程只能调用这里列出的方法，无法直接访问 Node.js 或 Electron 主进程。
 * 
 * 如需新增功能，在这里添加新的 IPC 通道即可。
 */

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('api', {
  // ========== 合同管理 ==========
  getContracts: () => ipcRenderer.invoke('get-contracts'),
  saveContract: (contract) => ipcRenderer.invoke('save-contract', contract),
  deleteContract: (id) => ipcRenderer.invoke('delete-contract', id),
  importContracts: (filePath) => ipcRenderer.invoke('import-contracts', filePath),
  toggleContract: (id, enabled) => ipcRenderer.invoke('toggle-contract', id, enabled),
  exportContracts: () => ipcRenderer.invoke('export-contracts'),

  // ========== 账单处理 ==========
  selectBillFile: () => ipcRenderer.invoke('select-bill-file'),
  parseBill: (filePath) => ipcRenderer.invoke('parse-bill', filePath),

  // ========== 邮件发送 ==========
  sendEmails: (emailList) => ipcRenderer.invoke('send-emails', emailList),  // 批量发送
  testSmtp: (config) => ipcRenderer.invoke('test-smtp', config),
  resendEmail: (data) => ipcRenderer.invoke('resend-email', data),          // 单独重发

  // ========== 发送日志 ==========
  getLogs: (filters) => ipcRenderer.invoke('get-logs', filters),
  exportLogs: (filters) => ipcRenderer.invoke('export-logs', filters),

  // ========== 系统配置 ==========
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),

  // ========== 导出未匹配清单 ==========
  exportUnmatched: (items) => ipcRenderer.invoke('export-unmatched', items),

  // ========== 日志与调试 ==========
  logError: (msg, data) => ipcRenderer.invoke('log-error', msg, data),
  logInfo: (msg, data) => ipcRenderer.invoke('log-info', msg, data),
  getLogPath: () => ipcRenderer.invoke('get-log-path')
})
