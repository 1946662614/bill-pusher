import { defineStore } from 'pinia'

export const useAppStore = defineStore('app', {
  state: () => ({
    contracts: [],
    billFilePath: null,
    billSheets: [],
    matchResults: [],
    unmatchedItems: [],
    smtpConfig: {
      host: '',
      port: '465',
      secure: 'true',
      user: '',
      pass: '',
      senderName: ''
    },
    templateConfig: {
      subject: '{客户名} - {账期} 账单通知',
      body: '{客户名}，您好！\n\n附件为本期（{账期}）账单，请查收。\n\n如有疑问请联系我们。',
      attachmentName: '{合同号}_{账期}_账单'
    },
    sendMode: 'separate',
    sendDelay: 2
  }),

  actions: {
    async loadContracts() {
      this.contracts = await window.api.getContracts()
    },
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
      if (settings.template_subject) {
        this.templateConfig.subject = settings.template_subject
      }
      if (settings.template_body) {
        this.templateConfig.body = settings.template_body
      }
      if (settings.template_attachment_name) {
        this.templateConfig.attachmentName = settings.template_attachment_name
      }
      if (settings.send_mode) {
        this.sendMode = settings.send_mode
      }
      if (settings.send_delay) {
        this.sendDelay = Number(settings.send_delay)
      }
    }
  }
})
