const { ipcMain, dialog, app, shell } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')
const XLSX = require('xlsx')
const db = require('./database')
const { parseBill, parseBillDetailed } = require('./excel-parser')
const { extractSheet } = require('./excel-extractor')
const { sendMail, createSender, testConnection } = require('./smtp-sender')
const logger = require('./logger')

function normalizeSmtp(input) {
  if (!input) return null
  return {
    host: input.host || '',
    port: input.port || 465,
    secure: input.secure === true || input.secure === 1 || input.secure === 'true' || input.secure === '1',
    user: input.user || '',
    pass: input.pass || '',
    senderName: input.senderName || input.sender_name || input.user || ''
  }
}

function resolveSmtp(input) {
  if (input && input.host && input.user) return normalizeSmtp(input)
  const account = db.getDefaultSmtpAccount()
  if (!account) return null
  return normalizeSmtp(account)
}

function resolveTemplate(templateId) {
  if (templateId) {
    const tpl = db.getTemplates().find(t => t.id === Number(templateId))
    if (tpl) return tpl
  }
  return db.getDefaultTemplate()
}

function cleanName(name) {
  return String(name || '').replace(/\.xlsx$/i, '')
}

/** 本地时区的当前账期 YYYY-MM（避免 toISOString 的 UTC 偏移） */
function localMonth() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** 单条账单的发送类型：补发/重发优先，其余沿用分组类型 */
function billSendType(bill, groupType) {
  if (bill.status === '待补发') return '补发'
  if (bill.status === '发送失败') return '重发'
  return groupType
}

/** 把 group 的附件从原账单文件提取到临时目录 */
function extractGroupAttachments(group, tempDir) {
  const attachments = []
  const sheetNames = []
  const attachmentNames = []
  for (const spec of group.attachments) {
    const sourcePath = spec.file_path
    if (!sourcePath || !fs.existsSync(sourcePath)) {
      return { success: false, error: `账单文件不存在: ${sourcePath || '未记录文件路径'}` }
    }
    if (!spec.sheet_name) {
      return { success: false, error: `缺少 Sheet 名称: ${spec.contract_no}` }
    }
    const r = extractSheet(sourcePath, spec.sheet_name, tempDir, spec.attachment_name)
    if (!r.success) {
      return { success: false, error: `附件提取失败(${spec.sheet_name}): ${r.error}` }
    }
    attachments.push({ filename: r.fileName, path: r.filePath })
    sheetNames.push(spec.sheet_name)
    attachmentNames.push(cleanName(spec.attachment_name || r.fileName))
  }
  return { success: true, attachments, sheetNames, attachmentNames }
}

async function sendGroups(groups, smtpConfig, delayMs = 0) {
  const tempDir = path.join(os.tmpdir(), `bill-pusher-send-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  fs.mkdirSync(tempDir, { recursive: true })
  const sender = createSender(smtpConfig)
  const results = []

  try {
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i]
      const extraction = extractGroupAttachments(group, tempDir)
      if (!extraction.success) {
        for (const bill of group.bills) {
          db.recordSend({
            bill, recipient: group.to, subject: group.subject, body: group.body,
            attachmentNames: [], sheetNames: [], status: 'failed', error: extraction.error,
            messageId: '', sendType: billSendType(bill, group.send_type)
          })
        }
        results.push({ ...group, status: 'failed', error: extraction.error })
        continue
      }

      const sendResult = await sender.send({
        to: group.to,
        subject: group.subject,
        text: group.body,
        attachments: extraction.attachments
      })

      for (const bill of group.bills) {
        db.recordSend({
          bill,
          recipient: group.to,
          subject: group.subject,
          body: group.body,
          attachmentNames: extraction.attachmentNames,
          sheetNames: extraction.sheetNames,
          status: sendResult.success ? 'success' : 'failed',
          error: sendResult.error || '',
          messageId: sendResult.messageId || '',
          sendType: billSendType(bill, group.send_type)
        })
      }
      results.push({ ...group, status: sendResult.success ? 'success' : 'failed', error: sendResult.error || '', messageId: sendResult.messageId || '' })

      if (delayMs > 0 && i < groups.length - 1) {
        await new Promise(resolve => setTimeout(resolve, delayMs))
      }
    }
  } finally {
    try { sender.close() } catch (_) {}
    try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch (_) {}
  }

  return results
}

function registerHandlers() {
  // ==================== 启动数据 ====================
  // 渲染层启动时一次性拉取全部业务数据，避免页面各自拼接
  ipcMain.handle('get-bootstrap', () => {
    const bills = db.getAllBills()
    const periods = Array.from(new Set(bills.map(b => b.period).filter(Boolean))).sort().reverse()
    return {
      contracts: db.getAllContracts(),
      bills,
      bill_versions: db.getAllBillVersions(),
      import_batches: db.getImportBatches(),
      send_logs: db.getSendLogs({}),
      templates: db.getTemplates(),
      smtp_accounts: db.getSmtpAccounts(),
      settings: db.getSettings(),
      parse_rules: db.getParseRules(),
      periods
    }
  })

  ipcMain.handle('open-data-dir', () => {
    const dir = app.getPath('userData')
    shell.openPath(dir)
    return dir
  })

  // ==================== 合同 ====================
  ipcMain.handle('get-contracts', () => db.getAllContracts())

  ipcMain.handle('get-contracts-summary', (_e, period) => {
    return db.getContractsWithSummary(period || localMonth())
  })

  ipcMain.handle('get-contract-detail', (_e, contractNo, period) => {
    return db.getContractDetail(contractNo, period || localMonth())
  })

  ipcMain.handle('create-contract', (_e, data) => {
    const result = db.createContract(data)
    logger.info('ipc', 'create-contract', { contract_no: data.contract_no, success: result.success })
    return result
  })

  ipcMain.handle('update-contract', (_e, id, data) => {
    const result = db.updateContract(id, data)
    logger.info('ipc', 'update-contract', { id, success: result.success })
    return result
  })

  ipcMain.handle('save-contract', (_e, contract) => {
    // 兼容旧页面：有 id 走更新，无 id 走新增
    const result = contract.id ? db.updateContract(contract.id, contract) : db.createContract(contract)
    logger.info('ipc', 'save-contract', { contract_no: contract.contract_no, success: result.success })
    return result
  })

  ipcMain.handle('delete-contract', (_e, id) => {
    const result = db.deleteContract(id)
    logger.info('ipc', 'delete-contract', { id, success: result.success, error: result.error })
    return result
  })

  ipcMain.handle('toggle-contract', (_e, id, enabled) => db.toggleContract(id, enabled))

  ipcMain.handle('import-contracts', async (_e, filePath) => {
    const workbook = XLSX.readFile(filePath)
    const sheet = workbook.Sheets[workbook.SheetNames[0]]
    const rows = XLSX.utils.sheet_to_json(sheet)
    const data = rows.map(row => ({
      contract_no: String(row['合同号'] || row['contract_no'] || '').trim(),
      customer_name: String(row['客户名'] || row['customer_name'] || '').trim(),
      billing_period: String(row['账期'] || row['billing_period'] || ''),
      email: String(row['邮箱'] || row['email'] || '').trim()
    })).filter(r => r.contract_no)
    return db.importContracts(data)
  })

  // ==================== 账单解析 / 导入 ====================
  ipcMain.handle('select-bill-files', async () => {
    const result = await dialog.showOpenDialog({
      filters: [{ name: 'Excel文件', extensions: ['xlsx', 'xls'] }],
      properties: ['openFile', 'multiSelections']
    })
    if (result.canceled) return []
    return result.filePaths
  })

  // 兼容旧接口
  ipcMain.handle('select-bill-file', async () => {
    const result = await dialog.showOpenDialog({
      filters: [{ name: 'Excel文件', extensions: ['xlsx', 'xls'] }],
      properties: ['openFile']
    })
    return result.canceled ? null : result.filePaths[0]
  })

  ipcMain.handle('parse-bill-files', (_e, filePaths) => {
    const rules = db.getParseRules()
    const rows = []
    let index = 0
    for (const filePath of (filePaths || [])) {
      if (!filePath || !fs.existsSync(filePath)) continue
      let parsed = []
      try {
        parsed = parseBillDetailed(filePath, rules)
      } catch (err) {
        logger.error('ipc', 'parse-bill-files failed', { filePath, error: err.message })
        rows.push({
          key: `parse-error-${index++}`,
          contract_no: '', customer_name: '', period: '', amount: null,
          source_file: path.basename(filePath), source_sheet: '',
          file_path: filePath, include: false, status: 'error',
          note: `文件解析失败: ${err.message}`, is_new_contract: false, is_update: false
        })
        continue
      }
      for (const p of parsed) {
        const contract = p.contractNo ? db.getContract(p.contractNo) : null
        const bill = p.contractNo && p.period ? db.getBill(p.contractNo, p.period) : null
        const sent = bill ? db.sentCountOfBill(bill.id) : 0
        let status = p.error ? 'error' : 'ok'
        let note = ''
        if (p.error) note = p.error
        else if (!p.period) { status = 'missing_period'; note = '账期识别失败，请手工补录' }
        else if (p.amount === null) { status = 'missing_amount'; note = '金额识别失败，可先入库后补全' }
        else if (bill) note = `已有账单，将覆盖更新至 v${bill.version + 1}`
        else if (!contract) note = '合同不存在，导入时将自动新建（邮箱留空）'
        else note = '合同已存在，新增账单'
        if (bill && (sent > 0 || ['已发送', '待补发'].includes(bill.status))) {
          note = '该账期已发送过，导入后将标记为“待补发”'
        }
        if (contract && contract.customer_name !== p.customerName) {
          note += '；客户名与合同库不一致'
        }
        rows.push({
          key: `imp-${index++}-${Date.now()}`,
          contract_no: p.contractNo,
          customer_name: p.customerName,
          period: p.period,
          amount: p.amount,
          source_file: path.basename(filePath),
          source_sheet: p.sheetName,
          file_path: filePath,
          include: !p.error,
          status,
          note,
          warnings: p.warnings || [],
          is_new_contract: !!p.contractNo && !contract,
          is_update: !!bill,
          existing_version: bill ? bill.version : 0,
          sent_count: sent
        })
      }
    }

    // 同批次同一合同+账期重复：默认只保留第一条
    const seen = new Map()
    for (const row of rows) {
      if (!row.contract_no || !row.period) continue
      const key = `${row.contract_no}|${row.period}`
      if (seen.has(key)) {
        row.status = 'conflict'
        row.include = false
        row.note = `与 ${seen.get(key).source_file} / ${seen.get(key).source_sheet} 重复，默认不导入；如确需覆盖请手工勾选`
      } else {
        seen.set(key, row)
      }
    }
    logger.info('ipc', 'parse-bill-files', { files: (filePaths || []).length, rows: rows.length })
    return { rows, file_count: (filePaths || []).length }
  })

  // 兼容旧接口
  ipcMain.handle('parse-bill', (_e, filePath) => parseBill(filePath))

  ipcMain.handle('commit-import', (_e, rows) => {
    const included = (rows || []).filter(r => r.include !== false)
    if (!included.length) return { success: false, error: '请至少勾选一条待导入账单' }

    // 把源文件复制到应用数据目录，避免原文件移动/删除后无法重发
    const importDir = path.join(app.getPath('userData'), 'bill-files', `import-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
    const copied = new Map()
    try {
      for (const row of included) {
        if (!row.file_path || copied.has(row.file_path)) {
          if (row.file_path && copied.has(row.file_path)) row.bill_file_path = copied.get(row.file_path)
          continue
        }
        try {
          fs.mkdirSync(importDir, { recursive: true })
          const target = path.join(importDir, path.basename(row.file_path))
          fs.copyFileSync(row.file_path, target)
          copied.set(row.file_path, target)
          row.bill_file_path = target
        } catch (err) {
          logger.warn('ipc', 'commit-import copy failed, fallback to source path', { file: row.file_path, error: err.message })
          row.bill_file_path = row.file_path
          copied.set(row.file_path, row.file_path)
        }
      }
    } catch (err) {
      return { success: false, error: `账单文件归档失败: ${err.message}` }
    }

    const result = db.commitImport(included, { operator: '本机用户' })
    logger.info('ipc', 'commit-import', { success: result.success, batch: result.batch_no, summary: result.summary })
    if (!result.success) {
      // 事务未提交时清理本次已复制的归档文件，避免产生孤儿文件
      try { fs.rmSync(importDir, { recursive: true, force: true }) } catch (_) {}
    }
    return result
  })

  ipcMain.handle('get-import-batches', () => db.getImportBatches())
  ipcMain.handle('get-import-batch', (_e, id) => db.getImportBatch(id))
  ipcMain.handle('undo-import-batch', (_e, id) => db.undoImportBatch(id))

  ipcMain.handle('export-import-batch', async (_e, id) => {
    const batch = db.getImportBatch(id)
    if (!batch) return null
    const result = await dialog.showSaveDialog({
      filters: [{ name: 'Excel文件', extensions: ['xlsx'] }],
      defaultPath: `${batch.batch_no}_导入明细.xlsx`
    })
    if (result.canceled) return null
    const ws = XLSX.utils.json_to_sheet(batch.rows.map(r => ({
      '文件': r.file, 'Sheet': r.sheet, '合同号': r.contract_no, '客户名': r.customer_name,
      '账期': r.period, '金额': r.amount, '结果': r.result
    })))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '导入明细')
    XLSX.writeFile(wb, result.filePath)
    return result.filePath
  })

  // ==================== 账单 ====================
  ipcMain.handle('update-bill', (_e, id, data) => db.updateBill(id, data))
  ipcMain.handle('void-bill', (_e, id) => db.voidBill(id))
  ipcMain.handle('get-bill-versions', (_e, id) => db.getBillVersions(id))

  // ==================== 工作台 / 发送 ====================
  ipcMain.handle('get-dashboard', (_e, period) => db.getDashboard(period))

  ipcMain.handle('get-send-candidates', (_e, period, tab) => db.getSendCandidates(period, tab))

  ipcMain.handle('preview-send', (_e, { billIds, mode, templateId }) => {
    const groups = db.buildSendGroups(billIds || [], mode || 'separate', resolveTemplate(templateId))
    return { success: true, groups }
  })

  ipcMain.handle('send-bills', async (_e, payload) => {
    const { billIds, mode, smtpConfig, templateId, delayMs } = payload || {}
    const smtp = resolveSmtp(smtpConfig)
    if (!smtp || !smtp.host || !smtp.user) {
      return { success: false, error: 'SMTP 未配置，请先在系统设置中添加发件账号' }
    }
    const groups = db.buildSendGroups(billIds || [], mode || 'separate', resolveTemplate(templateId))
    if (!groups.length) return { success: false, error: '没有可发送的账单' }
    logger.info('ipc', 'send-bills START', { bills: (billIds || []).length, groups: groups.length, mode })
    const results = await sendGroups(groups, smtp, Number(delayMs) || 0)
    const successCount = results.filter(r => r.status === 'success').length
    logger.info('ipc', 'send-bills DONE', { successCount, groups: results.length })
    return { success: true, results, success_count: successCount, group_count: results.length, total: (billIds || []).length }
  })

  ipcMain.handle('send-single', async (_e, payload) => {
    const { billId, smtpConfig, templateId } = payload || {}
    const bill = db.getBillById(billId)
    if (!bill) return { success: false, error: '账单不存在' }
    const smtp = resolveSmtp(smtpConfig)
    if (!smtp || !smtp.host || !smtp.user) return { success: false, error: 'SMTP 未配置，请先在系统设置中添加发件账号' }
    const groups = db.buildSendGroups([billId], 'separate', resolveTemplate(templateId))
    if (!groups.length) return { success: false, error: '账单缺少邮箱或金额，无法发送' }
    groups[0].send_type = bill.status === '待补发' ? '补发' : (bill.status === '发送失败' ? '重发' : '单笔发送')
    const results = await sendGroups(groups, smtp, 0)
    return { success: true, results, success_count: results.filter(r => r.status === 'success').length }
  })

  ipcMain.handle('test-smtp', async (_e, config) => {
    const smtp = normalizeSmtp(config)
    if (!smtp || !smtp.host) return { success: false, error: '请填写 SMTP 服务器' }
    return testConnection(smtp)
  })

  // ==================== 发送日志 ====================
  ipcMain.handle('get-logs', (_e, filters) => db.getSendLogs(filters || {}))

  ipcMain.handle('export-logs', async (_e, filters) => {
    const logs = db.getSendLogs(filters || {})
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

  ipcMain.handle('resend-email', async (_e, { smtpConfig, logEntry }) => {
    const tempDir = path.join(os.tmpdir(), `bill-pusher-resend-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
    try {
      const smtp = resolveSmtp(smtpConfig)
      if (!smtp || !smtp.host) return { success: false, error: 'SMTP未配置', message: '请先在 SMTP 配置页设置发件邮箱' }

      const bill = logEntry.bill_id ? db.getBillById(logEntry.bill_id)
        : (logEntry.period ? db.getBill(logEntry.contract_no, logEntry.period) : null)
      const billPath = (bill && bill.bill_file_path) || logEntry.bill_file_path
      if (!billPath || !fs.existsSync(billPath)) {
        return { success: false, error: 'BILL_FILE_MISSING', message: '账单文件不存在，请重新导入账单后再发送' }
      }

      let specs = []
      try {
        const names = logEntry.attachment_names ? JSON.parse(logEntry.attachment_names) : null
        const sheets = logEntry.sheet_names ? JSON.parse(logEntry.sheet_names) : null
        if (Array.isArray(names) && Array.isArray(sheets) && names.length && names.length === sheets.length) {
          specs = sheets.map((s, idx) => ({ sheetName: s, attachmentName: names[idx] }))
        }
      } catch (_) {}
      if (!specs.length) {
        if (!logEntry.sheet_name) return { success: false, error: 'MISSING_SHEET', message: '缺少 sheet 名称，无法重发' }
        specs = [{ sheetName: logEntry.sheet_name, attachmentName: logEntry.attachment }]
      }

      fs.mkdirSync(tempDir, { recursive: true })
      const attachments = []
      const attachmentNames = []
      for (const spec of specs) {
        const r = extractSheet(billPath, spec.sheetName, tempDir, spec.attachmentName)
        if (!r.success) {
          const error = `重发-附件提取失败(${spec.sheetName}): ${r.error}`
          if (bill) {
            db.recordSend({
              bill, recipient: logEntry.recipient, subject: logEntry.subject, body: logEntry.body || '',
              attachmentNames: [], sheetNames: [], status: 'failed', error, messageId: '', sendType: '重发'
            })
          } else {
            db.addSendLog({ ...logEntry, status: 'failed', error_msg: error, send_type: '重发' })
          }
          return { success: false, error }
        }
        attachments.push({ filename: r.fileName, path: r.filePath })
        attachmentNames.push(cleanName(spec.attachmentName || r.fileName))
      }

      const sendResult = await sendMail(smtp, {
        to: logEntry.recipient,
        subject: logEntry.subject,
        text: logEntry.body || '',
        attachments
      })

      if (bill) {
        db.recordSend({
          bill,
          recipient: logEntry.recipient,
          subject: logEntry.subject,
          body: logEntry.body || '',
          attachmentNames,
          sheetNames: specs.map(s => s.sheetName),
          status: sendResult.success ? 'success' : 'failed',
          error: sendResult.error ? `重发失败: ${sendResult.error}` : '',
          messageId: sendResult.messageId || '',
          sendType: '重发'
        })
      } else {
        db.addSendLog({
          ...logEntry,
          status: sendResult.success ? 'success' : 'failed',
          error_msg: sendResult.error ? `重发失败: ${sendResult.error}` : '',
          send_type: '重发',
          message_id: sendResult.messageId || ''
        })
      }
      return sendResult
    } catch (err) {
      logger.error('ipc', 'resend-email crashed', { message: err.message, stack: err.stack })
      return { success: false, error: err.message }
    } finally {
      try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch (_) {}
    }
  })

  // ==================== 模板 ====================
  ipcMain.handle('get-templates', () => db.getTemplates())
  ipcMain.handle('save-template', (_e, data) => db.saveTemplate(data))
  ipcMain.handle('delete-template', (_e, id) => db.deleteTemplate(id))
  ipcMain.handle('set-default-template', (_e, id) => db.setDefaultTemplate(id))
  ipcMain.handle('duplicate-template', (_e, id) => db.duplicateTemplate(id))

  // ==================== SMTP 账号 ====================
  ipcMain.handle('get-smtp-accounts', () => db.getSmtpAccounts())
  ipcMain.handle('save-smtp-account', (_e, data) => db.saveSmtpAccount(data))
  ipcMain.handle('delete-smtp-account', (_e, id) => db.deleteSmtpAccount(id))
  ipcMain.handle('set-default-smtp', (_e, id) => db.setDefaultSmtp(id))
  ipcMain.handle('test-smtp-account', async (_e, id) => {
    const account = db.getSmtpAccounts().find(a => a.id === Number(id))
    if (!account) return { success: false, error: '账号不存在' }
    return testConnection(normalizeSmtp(account))
  })

  // ==================== 设置 / 解析规则 ====================
  ipcMain.handle('get-settings', () => db.getSettings())
  ipcMain.handle('save-settings', (_e, settings) => {
    db.saveSettings(settings)
    return { success: true }
  })
  ipcMain.handle('get-parse-rules', () => db.getParseRules())
  ipcMain.handle('save-parse-rules', (_e, rules) => db.saveParseRules(rules))

  // ==================== 导出 ====================
  ipcMain.handle('export-contracts', async (_e, period) => {
    const contracts = db.getContractsWithSummary(period || localMonth())
    const result = await dialog.showSaveDialog({
      filters: [{ name: 'Excel文件', extensions: ['xlsx'] }],
      defaultPath: `合同信息_${new Date().toISOString().slice(0, 10)}.xlsx`
    })
    if (result.canceled) return null
    const data = contracts.map(c => ({
      '合同号': c.contract_no,
      '客户名': c.customer_name,
      '邮箱': c.email,
      '来源': c.source || '',
      '本期账期': c.bill_period || '',
      '本期金额': c.bill_amount,
      '本期状态': c.display_status,
      '本月发送次数': c.month_send_count,
      '启用推送': c.enabled ? '是' : '否',
      '备注': c.remark || ''
    }))
    const ws = XLSX.utils.json_to_sheet(data)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '合同信息')
    XLSX.writeFile(wb, result.filePath)
    return result.filePath
  })

  ipcMain.handle('export-unmatched', async (_e, items) => {
    const result = await dialog.showSaveDialog({
      filters: [{ name: 'Excel文件', extensions: ['xlsx'] }],
      defaultPath: `未匹配清单_${new Date().toISOString().slice(0, 10)}.xlsx`
    })
    if (result.canceled) return null
    const data = (items || []).map(item => ({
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

  // ==================== 其他 ====================
  ipcMain.handle('log-error', (_e, msg, data) => logger.error('renderer-ipc', msg, data))
  ipcMain.handle('log-info', (_e, msg, data) => logger.info('renderer-ipc', msg, data))
  ipcMain.handle('get-log-path', () => logger.getLogPath())
}

module.exports = { registerHandlers }

