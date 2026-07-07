const { ipcMain, dialog } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')
const XLSX = require('xlsx')
const db = require('./database')
const { parseBill } = require('./excel-parser')
const { extractSheet } = require('./excel-extractor')
const { sendMail, testConnection } = require('./smtp-sender')
const logger = require('./logger')

function registerHandlers() {
  // === 合同管理 ===
  ipcMain.handle('get-contracts', () => {
    const result = db.getAllContracts()
    logger.info('ipc', 'get-contracts', { count: result.length })
    return result
  })

  ipcMain.handle('save-contract', (_e, contract) => {
    db.saveContract(contract)
    logger.info('ipc', 'save-contract', { contract_no: contract.contract_no })
    return { success: true }
  })

  ipcMain.handle('delete-contract', (_e, id) => {
    db.deleteContract(id)
    logger.info('ipc', 'delete-contract', { id })
    return { success: true }
  })

  ipcMain.handle('toggle-contract', (_e, id, enabled) => {
    db.toggleContract(id, enabled)
    logger.info('ipc', 'toggle-contract', { id, enabled })
    return { success: true }
  })

  ipcMain.handle('import-contracts', async (_e, filePath) => {
    const workbook = XLSX.readFile(filePath)
    const sheet = workbook.Sheets[workbook.SheetNames[0]]
    const rows = XLSX.utils.sheet_to_json(sheet)
    const data = rows.map(row => ({
      contract_no: String(row['合同号'] || row['contract_no'] || ''),
      customer_name: String(row['客户名'] || row['customer_name'] || ''),
      billing_period: String(row['账期'] || row['billing_period'] || ''),
      email: String(row['邮箱'] || row['email'] || '')
    })).filter(r => r.contract_no)
    const result = db.importContracts(data)
    logger.info('ipc', 'import-contracts', { imported: result.imported, total_rows: rows.length })
    return result
  })

  // === 账单 ===
  ipcMain.handle('select-bill-file', async () => {
    const result = await dialog.showOpenDialog({
      filters: [{ name: 'Excel文件', extensions: ['xlsx', 'xls'] }],
      properties: ['openFile']
    })
    if (result.canceled) return null
    logger.info('ipc', 'select-bill-file', { path: result.filePaths[0] })
    return result.filePaths[0]
  })

  ipcMain.handle('parse-bill', (_e, filePath) => {
    const sheets = parseBill(filePath)
    const ok = sheets.filter(s => s.contractNo).length
    logger.info('ipc', 'parse-bill', { total: sheets.length, parsed: ok, failed: sheets.length - ok })
    return sheets
  })

  // === 发送 ===
  ipcMain.handle('send-emails', async (_e, { smtpConfig, emailList, delayMs }) => {
    logger.info('ipc', 'send-emails START', { count: emailList.length, smtp: smtpConfig.host, delayMs })
    const results = []
    const tempDir = path.join(os.tmpdir(), 'bill-pusher-attachments')
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true })

    for (let i = 0; i < emailList.length; i++) {
      const item = emailList[i]
      logger.info('ipc', `send-emails [${i+1}/${emailList.length}]`, {
        contractNo: item.contractNo, to: item.to, subject: item.subject
      })

      const targetSheet = item.sheetName || (item.sheetNames && item.sheetNames[0])
      logger.info('ipc', 'extracting sheet', { sheet: targetSheet, output: item.attachmentName })

      const sheetResult = extractSheet(
        item.billFilePath,
        targetSheet,
        tempDir,
        item.attachmentName
      )

      if (!sheetResult.success) {
        logger.error('ipc', 'extract failed', { error: sheetResult.error })
        db.addSendLog({
          contract_no: item.contractNo, customer_name: item.customerName,
          recipient: item.to, subject: item.subject,
          attachment: item.attachmentName,
          bill_file_path: item.billFilePath,
          sheet_name: targetSheet,
          status: 'failed',
          error_msg: `附件提取失败: ${sheetResult.error}`
        })
        results.push({ ...item, status: 'failed', error: sheetResult.error })
        continue
      }

      const attachments = [{ filename: `${item.attachmentName}.xlsx`, path: sheetResult.filePath }]
      const sendResult = await sendMail(smtpConfig, {
        to: item.to, subject: item.subject, text: item.body, attachments
      })

      logger.info('ipc', `send result [${i+1}]`, { success: sendResult.success, error: sendResult.error })

      db.addSendLog({
        contract_no: item.contractNo, customer_name: item.customerName,
        recipient: item.to, subject: item.subject,
        attachment: item.attachmentName,
        bill_file_path: item.billFilePath,
        sheet_name: targetSheet,
        status: sendResult.success ? 'success' : 'failed',
        error_msg: sendResult.error || ''
      })

      results.push({
        ...item,
        status: sendResult.success ? 'success' : 'failed',
        error: sendResult.error || ''
      })

      if (delayMs > 0 && i < emailList.length - 1) {
        await new Promise(resolve => setTimeout(resolve, delayMs))
      }
    }

    const successCount = results.filter(r => r.status === 'success').length
    logger.info('ipc', `send-emails DONE`, { total: results.length, success: successCount, failed: results.length - successCount })

    fs.rmSync(tempDir, { recursive: true, force: true })
    return results
  })

  ipcMain.handle('test-smtp', async (_e, config) => {
    logger.info('ipc', 'test-smtp', { host: config.host, user: config.user })
    const result = await testConnection(config)
    logger.info('ipc', 'test-smtp result', result)
    return result
  })

  // === 日志 ===
  ipcMain.handle('get-logs', (_e, filters) => {
    const result = db.getSendLogs(filters)
    return result
  })

  ipcMain.handle('export-logs', async (_e, filters) => {
    const logs = db.getSendLogs(filters)
    const result = await dialog.showSaveDialog({
      filters: [{ name: 'Excel文件', extensions: ['xlsx'] }],
      defaultPath: `发送日志_${new Date().toISOString().slice(0, 10)}.xlsx`
    })
    if (result.canceled) return null
    const ws = XLSX.utils.json_to_sheet(logs)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '发送日志')
    XLSX.writeFile(wb, result.filePath)
    return result.filePath
  })

  // === 导出合同信息 ===
  ipcMain.handle('export-contracts', async () => {
    const contracts = db.getAllContracts()
    const result = await dialog.showSaveDialog({
      filters: [{ name: 'Excel文件', extensions: ['xlsx'] }],
      defaultPath: `合同信息_${new Date().toISOString().slice(0, 10)}.xlsx`
    })
    if (result.canceled) return null
    const data = contracts.map(c => ({
      '合同号': c.contract_no,
      '客户名': c.customer_name,
      '账期': c.billing_period,
      '邮箱': c.email,
      '启用推送': c.enabled ? '是' : '否'
    }))
    const ws = XLSX.utils.json_to_sheet(data)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '合同信息')
    XLSX.writeFile(wb, result.filePath)
    return result.filePath
  })

  // === 配置 ===
  ipcMain.handle('get-settings', () => db.getSettings())
  ipcMain.handle('save-settings', (_e, settings) => {
    db.saveSettings(settings)
    return { success: true }
  })

  // === 导出未匹配清单 ===
  ipcMain.handle('export-unmatched', async (_e, items) => {
    logger.info('ipc', 'export-unmatched', { count: items.length })
    const result = await dialog.showSaveDialog({
      filters: [{ name: 'Excel文件', extensions: ['xlsx'] }],
      defaultPath: `未匹配清单_${new Date().toISOString().slice(0, 10)}.xlsx`
    })
    if (result.canceled) return null
    const data = items.map(item => ({
      '类型': item.type === 'missing_info' ? '缺信息(账单有)' : '缺账单(库有)',
      '合同号': item.contractNo || '',
      '客户名': item.customerName || '',
      'Sheet名称': item.sheetName || '',
      '未匹配原因': item.reason || ''
    }))
    const ws = XLSX.utils.json_to_sheet(data)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '未匹配清单')
    XLSX.writeFile(wb, result.filePath)
    return result.filePath
  })

  // === 渲染进程日志 ===
  ipcMain.handle('log-error', (_e, msg, data) => {
    logger.error('renderer-ipc', msg, data)
  })

  ipcMain.handle('log-info', (_e, msg, data) => {
    logger.info('renderer-ipc', msg, data)
  })

  // === 重发 ===
  ipcMain.handle('resend-email', async (_e, { smtpConfig, logEntry }) => {
    try {
      logger.info('ipc', 'resend-email', { id: logEntry.id, contract_no: logEntry.contract_no, bill_path: logEntry.bill_file_path, sheet: logEntry.sheet_name })

      if (!smtpConfig || !smtpConfig.host) {
        return { success: false, error: 'SMTP未配置', message: '请先在SMTP配置页设置发件邮箱' }
      }

      const tempDir = path.join(os.tmpdir(), 'bill-pusher-resend')
      if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true })

      let billPath = logEntry.bill_file_path
      let sheetName = logEntry.sheet_name

      if (!billPath || !fs.existsSync(billPath)) {
        logger.warn('ipc', 'resend-email: bill file not found', { billPath })
        return { success: false, error: 'BILL_FILE_MISSING', message: '账单文件不存在，请在推送面板重新选择账单后发送' }
      }

      if (!sheetName) {
        return { success: false, error: 'MISSING_SHEET', message: '缺少sheet名称，无法重发' }
      }

      const sheetResult = extractSheet(billPath, sheetName, tempDir, logEntry.attachment)
      if (!sheetResult.success) {
        db.addSendLog({
          contract_no: logEntry.contract_no, customer_name: logEntry.customer_name,
          recipient: logEntry.recipient, subject: logEntry.subject,
          attachment: logEntry.attachment, bill_file_path: billPath,
          sheet_name: sheetName, status: 'failed',
          error_msg: `重发-附件提取失败: ${sheetResult.error}`
        })
        try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch (_) {}
        return { success: false, error: sheetResult.error }
      }

      const attachments = [{ filename: `${logEntry.attachment}.xlsx`, path: sheetResult.filePath }]
      const sendResult = await sendMail(smtpConfig, {
        to: logEntry.recipient,
        subject: logEntry.subject,
        text: '',
        attachments
      })

      db.addSendLog({
        contract_no: logEntry.contract_no, customer_name: logEntry.customer_name,
        recipient: logEntry.recipient, subject: logEntry.subject,
        attachment: logEntry.attachment, bill_file_path: billPath,
        sheet_name: sheetName,
        status: sendResult.success ? 'success' : 'failed',
        error_msg: sendResult.error ? `重发失败: ${sendResult.error}` : ''
      })

      try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch (_) {}
      return sendResult
    } catch (err) {
      logger.error('ipc', 'resend-email crashed', { message: err.message, stack: err.stack })
      return { success: false, error: err.message }
    }
  })

  // === 获取日志路径 ===
  ipcMain.handle('get-log-path', () => {
    return logger.getLogPath()
  })
}

module.exports = { registerHandlers }
