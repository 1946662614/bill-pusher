/**
 * Pinia 全局状态管理
 * 
 * 管理跨页面共享的数据：
 * - contracts:    合同信息缓存
 * - billFilePath: 当前选择的账单文件路径
 * - matchResults: 账单 sheet 与合同信息的匹配结果
 * - smtpConfig:   SMTP 发件配置
 * - templateConfig: 邮件模板（标题、正文、附件名）
 * - sendMode:     发送策略（separate 单独 / merged 合并）
 */

import { defineStore } from 'pinia'

export const useAppStore = defineStore('app', {
  state: () => ({
    contracts: [],          // 合同信息列表（从数据库加载）
    billFilePath: null,     // 当前选择的账单 Excel 文件路径
    billSheets: [],         // 账单解析结果 [{ sheetName, contractNo, customerName }]
    matchResults: [],       // 匹配结果（合同信息 + 账单 sheet 的关联数据）
    unmatchedItems: [],     // 未匹配清单（缺信息 / 缺账单）

    // SMTP 发件配置（初始为空，从数据库加载）
    smtpConfig: {
      host: '',
      port: '465',
      secure: 'true',
      user: '',
      pass: '',
      senderName: ''
    },

    // 邮件模板配置（初始为默认模板，从数据库加载后可覆盖）
    templateConfig: {
      subject: '{客户名} - {账期} 账单通知',
      body: '{客户名}，您好！\n\n附件为本期（{账期}）账单，请查收。\n\n如有疑问请联系我们。',
      attachmentName: '{合同号}_{账期}_账单'
    },

    sendMode: 'separate',   // 'separate' = 每个合同单独发 / 'merged' = 同客户合并发
    sendDelay: 2            // 发送间隔（秒），避免 SMTP 服务器限流
  }),

  actions: {
    /** 从数据库加载全部合同信息 */
    async loadContracts() {
      this.contracts = await window.api.getContracts()
    },

    /** 从数据库加载系统配置（SMTP、模板等）并填充到 state */
    async loadSettings() {
      const settings = await window.api.getSettings()
      if (settings.smtp_host) {
        this.smtpConfig = {
          host: settings.smtp_host || '',
          port: settings.smtp_port || '465',
          secure: settings.smtp_secure || 'true',
          user: settings.smtp_user || '',
          pass: settings.smtp_pass || '',
          senderName: settings.smtp_sender_name || ''
        }
      }
      if (settings.template_subject) this.templateConfig.subject = settings.template_subject
      if (settings.template_body) this.templateConfig.body = settings.template_body
      if (settings.template_attachment_name) this.templateConfig.attachmentName = settings.template_attachment_name
      if (settings.send_mode) this.sendMode = settings.send_mode
      if (settings.send_delay) this.sendDelay = Number(settings.send_delay)
    }
  }
})
