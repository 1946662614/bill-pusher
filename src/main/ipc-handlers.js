const { ipcMain, dialog } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')
const XLSX = require('xlsx')
const db = require('./database')
const { parseBill } = require('./excel-parser')
const { extractSheet } = require('./excel-extractor')
const { sendMail, createSender, testConnection } = require('./smtp-sender')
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
    // 每批发送使用独立临时目录，避免与并发重发互相删除附件
    const tempDir = path.join(os.tmpdir(), `bill-pusher-send-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
    fs.mkdirSync(tempDir, { recursive: true })
    // 整批复用同一个 SMTP 连接，避免快速新建连接被服务器限流
    let sender = null

    try {
      if (emailList.length) sender = createSender(smtpConfig)
      for (let i = 0; i < emailList.length; i++) {
        const item = emailList[i]
        // 附件规格：优先使用结构化 attachmentSpecs（合并发送时含多个 sheet），
        // 兼容旧字段 sheetName / sheetNames[0]（单独发送）
        const specs = (Array.isArray(item.attachmentSpecs) && item.attachmentSpecs.length)
          ? item.attachmentSpecs
          : [{
              sheetName: item.sheetName || (item.sheetNames && item.sheetNames[0]) || '',
              attachmentName: item.attachmentName || ''
            }]
        const cleanName = n => String(n || '').replace(/\.xlsx$/i, '')

        logger.info('ipc', `send-emails [${i + 1}/${emailList.length}]`, {
          contractNo: item.contractNo, to: item.to, subject: item.subject, attachments: specs.length
        })

        // 逐个提取附件，任一失败则整封记为失败（保证合并发送的附件完整性）
        const attachments = []
        let extractError = ''
        for (const spec of specs) {
          try {
            const r = extractSheet(item.billFilePath, spec.sheetName, tempDir, spec.attachmentName)
            if (!r.success) {
              extractError = `附件提取失败(${spec.sheetName}): ${r.error}`
              break
            }
            attachments.push({ filename: r.fileName, path: r.filePath })
          } catch (err) {
            extractError = `附件提取异常(${spec.sheetName}): ${err.message}`
            break
          }
        }

        const logBase = {
          contract_no: item.contractNo, customer_name: item.customerName,
          recipient: item.to, subject: item.subject,
          attachment: specs.map(s => cleanName(s.attachmentName)).join('、'),
          bill_file_path: item.billFilePath,
          sheet_name: specs[0].sheetName,
          body: item.body || '',
          sheet_names: JSON.stringify(specs.map(s => s.sheetName)),
          attachment_names: JSON.stringify(specs.map(s => cleanName(s.attachmentName)))
        }

        if (extractError) {
          logger.error('ipc', 'extract failed', { error: extractError })
          db.addSendLog({ ...logBase, status: 'failed', error_msg: extractError })
          results.push({ ...item, status: 'failed', error: extractError })
          continue
        }

        const sendResult = await sender.send({
          to: item.to, subject: item.subject, text: item.body, attachments
        })

        logger.info('ipc', `send result [${i + 1}]`, {
          success: sendResult.success, error: sendResult.error, messageId: sendResult.messageId
        })

        db.addSendLog({
          ...logBase,
          status: sendResult.success ? 'success' : 'failed',
          error_msg: sendResult.error || ''
        })

        results.push({
          ...item,
          status: sendResult.success ? 'success' : 'failed',
          error: sendResult.error || '',
          messageId: sendResult.messageId || '',
          response: sendResult.response || ''
        })

        if (delayMs > 0 && i < emailList.length - 1) {
          await new Promise(resolve => setTimeout(resolve, delayMs))
        }
      }
    } finally {
      try { if (sender) sender.close() } catch (_) {}
      try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch (_) {}
    }

    const successCount = results.filter(r => r.status === 'success').length
    logger.info('ipc', `send-emails DONE`, { total: results.length, success: successCount, failed: results.length - successCount })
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
    // 每次重发使用独立临时目录，避免并发重发互相删除附件
    const tempDir = path.join(os.tmpdir(), `bill-pusher-resend-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
    try {
      logger.info('ipc', 'resend-email', { id: logEntry.id, contract_no: logEntry.contract_no, bill_path: logEntry.bill_file_path })

      if (!smtpConfig || !smtpConfig.host) {
        return { success: false, error: 'SMTP未配置', message: '请先在SMTP配置页设置发件邮箱' }
      }

      const billPath = logEntry.bill_file_path
      if (!billPath || !fs.existsSync(billPath)) {
        logger.warn('ipc', 'resend-email: bill file not found', { billPath })
        return { success: false, error: 'BILL_FILE_MISSING', message: '账单文件不存在，请在推送面板重新选择账单后发送' }
      }

      // 解析附件规格：优先使用合并发送保存的 JSON 数组，兼容旧日志（单 sheet）
      const cleanName = n => String(n || '').replace(/\.xlsx$/i, '')
      let specs = []
      try {
        const names = logEntry.attachment_names ? JSON.parse(logEntry.attachment_names) : null
        const sheets = logEntry.sheet_names ? JSON.parse(logEntry.sheet_names) : null
        if (Array.isArray(names) && Array.isArray(sheets) && names.length && names.length === sheets.length) {
          specs = sheets.map((s, idx) => ({ sheetName: s, attachmentName: names[idx] }))
        }
      } catch (_) { /* JSON 损坏时回退到单 sheet 字段 */ }
      if (!specs.length) {
        if (!logEntry.sheet_name) {
          return { success: false, error: 'MISSING_SHEET', message: '缺少sheet名称，无法重发' }
        }
        specs = [{ sheetName: logEntry.sheet_name, attachmentName: logEntry.attachment }]
      }

      fs.mkdirSync(tempDir, { recursive: true })
      const attachments = []
      for (const spec of specs) {
        let r
        try {
          r = extractSheet(billPath, spec.sheetName, tempDir, spec.attachmentName)
        } catch (err) {
          r = { success: false, error: err.message }
        }
        if (!r.success) {
          const errMsg = `重发-附件提取失败(${spec.sheetName}): ${r.error}`
          db.addSendLog({
            contract_no: logEntry.contract_no, customer_name: logEntry.customer_name,
            recipient: logEntry.recipient, subject: logEntry.subject,
            attachment: specs.map(s => cleanName(s.attachmentName)).join('、'),
            bill_file_path: billPath, sheet_name: specs[0].sheetName,
            body: logEntry.body || '',
            sheet_names: JSON.stringify(specs.map(s => s.sheetName)),
            attachment_names: JSON.stringify(specs.map(s => cleanName(s.attachmentName))),
            status: 'failed', error_msg: errMsg
          })
          return { success: false, error: errMsg }
        }
        attachments.push({ filename: r.fileName, path: r.filePath })
      }

      const sendResult = await sendMail(smtpConfig, {
        to: logEntry.recipient,
        subject: logEntry.subject,
        text: logEntry.body || '',  // 重发保留原邮件正文
        attachments
      })

      db.addSendLog({
        contract_no: logEntry.contract_no, customer_name: logEntry.customer_name,
        recipient: logEntry.recipient, subject: logEntry.subject,
        attachment: specs.map(s => cleanName(s.attachmentName)).join('、'),
        bill_file_path: billPath, sheet_name: specs[0].sheetName,
        body: logEntry.body || '',
        sheet_names: JSON.stringify(specs.map(s => s.sheetName)),
        attachment_names: JSON.stringify(specs.map(s => cleanName(s.attachmentName))),
        status: sendResult.success ? 'success' : 'failed',
        error_msg: sendResult.error ? `重发失败: ${sendResult.error}` : ''
      })

      return sendResult
    } catch (err) {
      logger.error('ipc', 'resend-email crashed', { message: err.message, stack: err.stack })
      return { success: false, error: err.message }
    } finally {
      try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch (_) {}
    }
  })

  // === 获取日志路径 ===
  ipcMain.handle('get-log-path', () => {
    return logger.getLogPath()
  })
}

module.exports = { registerHandlers }
