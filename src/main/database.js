/**
 * 数据库层 — SQLite 操作模块（v2）
 *
 * v2 在保留原 contracts / send_logs / settings 三张表的前提下增量迁移：
 * - contracts 增加来源、备注、时间字段（原 billing_period 保留兼容）
 * - 新增 bills / bill_versions / import_batches / templates / smtp_accounts
 * - send_logs 增加账期、账单 ID、发送类型、MessageId
 *
 * 迁移策略：
 * - 启动时读取 PRAGMA user_version
 * - 首次从 v1 升级到 v2 前，使用 VACUUM INTO 生成一份完整备份
 * - 所有 DDL 使用 IF NOT EXISTS / ALTER TABLE，可重复执行且不删除旧数据
 * - 迁移完成后设置 user_version = 2
 */

const Database = require('better-sqlite3')
const path = require('path')
const fs = require('fs')
const { app } = require('electron')

let db = null
let dbPathCache = ''

const SCHEMA_VERSION = 2

const DEFAULT_PARSE_RULES = {
  contractCell: 'A4',
  customerCells: ['A7', 'A5'],
  periodKeywords: ['账期', '帐期', '账单月份', '费用月份', '帐务周期', '账务周期', '账单周期', '费用周期', '结算周期', '对账周期', '对帐周期'],
  amountKeywords: ['本期合计', '合计', '应收金额', '账单金额', '总金额', '应付总额', '费用总计', '总计']
}

const DEFAULT_TEMPLATE = {
  name: '标准账单通知',
  subject: '【账单通知】{客户名} {账期} 账单',
  body: '{客户名}，您好！\n\n附件为本期（{账期}）账单，账单金额 {账单金额}，请查收。\n\n如有疑问，请回复本邮件，我们会尽快与您核对。\n\n财务中心',
  attachment_name: '{合同号}_{账期}_账单'
}

function getDbPath() {
  return path.join(app.getPath('userData'), 'bill-pusher.db')
}

/** 获取数据库实例（单例，首次调用时初始化/迁移） */
function getDb() {
  if (db) return db
  const dbPath = getDbPath()
  dbPathCache = dbPath
  const existed = fs.existsSync(dbPath)
  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = OFF')

  const version = db.pragma('user_version', { simple: true }) || 0
  if (existed && version < SCHEMA_VERSION) {
    backupBeforeMigration(dbPath, version)
  }

  initTables()
  db.pragma(`user_version = ${SCHEMA_VERSION}`)
  return db
}

function backupBeforeMigration(dbPath, version) {
  const dir = path.join(path.dirname(dbPath), 'backups')
  fs.mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const target = path.join(dir, `bill-pusher-v${version}-${stamp}.db`)
  // 备份是升级的安全底线：失败时中止迁移，避免在原库上继续改结构
  db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`)
  console.log('[database] 已备份旧数据库:', target)
  return target
}

/** 创建/迁移表结构（幂等） */
function initTables() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS contracts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_no TEXT UNIQUE NOT NULL,
      customer_name TEXT NOT NULL DEFAULT '',
      billing_period TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS send_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_no TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      recipient TEXT NOT NULL,
      subject TEXT NOT NULL,
      attachment TEXT NOT NULL,
      bill_file_path TEXT DEFAULT '',
      sheet_name TEXT DEFAULT '',
      body TEXT DEFAULT '',
      sheet_names TEXT DEFAULT '',
      attachment_names TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      error_msg TEXT DEFAULT '',
      sent_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    );
  `)

  // v1 → v2：旧表增量列
  migrateColumn('contracts', 'source', "TEXT NOT NULL DEFAULT '手工创建'")
  migrateColumn('contracts', 'remark', "TEXT NOT NULL DEFAULT ''")
  migrateColumn('contracts', 'created_at', "TEXT NOT NULL DEFAULT ''")
  migrateColumn('contracts', 'updated_at', "TEXT NOT NULL DEFAULT ''")

  migrateColumn('send_logs', 'bill_file_path', "TEXT DEFAULT ''")
  migrateColumn('send_logs', 'sheet_name', "TEXT DEFAULT ''")
  migrateColumn('send_logs', 'body', "TEXT DEFAULT ''")
  migrateColumn('send_logs', 'sheet_names', "TEXT DEFAULT ''")
  migrateColumn('send_logs', 'attachment_names', "TEXT DEFAULT ''")
  migrateColumn('send_logs', 'period', "TEXT DEFAULT ''")
  migrateColumn('send_logs', 'bill_id', 'INTEGER DEFAULT NULL')
  migrateColumn('send_logs', 'send_type', "TEXT DEFAULT '批量发送'")
  migrateColumn('send_logs', 'message_id', "TEXT DEFAULT ''")

  db.exec(`
    CREATE TABLE IF NOT EXISTS bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_no TEXT NOT NULL,
      period TEXT NOT NULL,
      amount REAL,
      customer_name TEXT NOT NULL DEFAULT '',
      source_file TEXT NOT NULL DEFAULT '',
      source_sheet TEXT NOT NULL DEFAULT '',
      bill_file_path TEXT NOT NULL DEFAULT '',
      batch_id TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT '待发送',
      first_sent_at TEXT NOT NULL DEFAULT '',
      last_sent_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT '',
      UNIQUE(contract_no, period)
    );

    CREATE INDEX IF NOT EXISTS idx_bills_period ON bills(period);
    CREATE INDEX IF NOT EXISTS idx_bills_contract ON bills(contract_no);

    CREATE TABLE IF NOT EXISTS bill_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_id INTEGER NOT NULL,
      version INTEGER NOT NULL,
      amount REAL,
      period TEXT NOT NULL,
      source_file TEXT NOT NULL DEFAULT '',
      source_sheet TEXT NOT NULL DEFAULT '',
      bill_file_path TEXT NOT NULL DEFAULT '',
      imported_at TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_bill_versions_bill ON bill_versions(bill_id);

    CREATE TABLE IF NOT EXISTS import_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_no TEXT UNIQUE NOT NULL,
      imported_at TEXT NOT NULL DEFAULT '',
      file_count INTEGER NOT NULL DEFAULT 0,
      sheet_count INTEGER NOT NULL DEFAULT 0,
      success_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      new_contracts INTEGER NOT NULL DEFAULT 0,
      updated_bills INTEGER NOT NULL DEFAULT 0,
      operator TEXT NOT NULL DEFAULT '',
      rows_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      attachment_name TEXT NOT NULL DEFAULT '{合同号}_{账期}_账单',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS smtp_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      host TEXT NOT NULL,
      port INTEGER NOT NULL DEFAULT 465,
      secure INTEGER NOT NULL DEFAULT 1,
      user TEXT NOT NULL,
      pass TEXT NOT NULL DEFAULT '',
      sender_name TEXT NOT NULL DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT ''
    );
  `)

  migrateColumn('import_batches', 'created_contracts', "TEXT NOT NULL DEFAULT '[]'")
  migrateColumn('bill_versions', 'batch_id', "TEXT NOT NULL DEFAULT ''")
  seedV2Defaults()
}

function migrateColumn(table, column, colDef) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all()
  if (!cols.find(c => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${colDef}`)
  }
}

/** 首次运行时把旧 settings 中的模板/SMTP 迁移到新表，并补齐解析规则 */
function seedV2Defaults() {
  const settings = getSettings()

  if (!db.prepare('SELECT COUNT(*) n FROM templates').get().n) {
    const subject = settings.template_subject || DEFAULT_TEMPLATE.subject
    const body = settings.template_body || DEFAULT_TEMPLATE.body
    const attachment = settings.template_attachment_name || DEFAULT_TEMPLATE.attachment_name
    db.prepare(`INSERT INTO templates (name, subject, body, attachment_name, is_default, created_at) VALUES (?, ?, ?, ?, 1, ?)`)
      .run(DEFAULT_TEMPLATE.name, subject, body, attachment, now())
  }

  if (!db.prepare('SELECT COUNT(*) n FROM smtp_accounts').get().n && settings.smtp_host) {
    db.prepare(`INSERT INTO smtp_accounts (name, host, port, secure, user, pass, sender_name, is_default, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`)
      .run('主发件账号', settings.smtp_host, Number(settings.smtp_port) || 465,
        String(settings.smtp_secure) === 'false' ? 0 : 1,
        settings.smtp_user || '', settings.smtp_pass || '', settings.smtp_sender_name || '', now())
  }

  if (!settings.parse_rules) {
    saveSettings({ parse_rules: JSON.stringify(DEFAULT_PARSE_RULES) })
  }
}

function now() {
  const d = new Date()
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function today() {
  return now().slice(0, 10)
}

// ==================== 合同 ====================

function getAllContracts() {
  return getDb().prepare('SELECT * FROM contracts ORDER BY id DESC').all()
}

function getContract(contractNo) {
  return getDb().prepare('SELECT * FROM contracts WHERE contract_no = ?').get(contractNo)
}

function getContractById(id) {
  return getDb().prepare('SELECT * FROM contracts WHERE id = ?').get(id)
}

function createContract(data) {
  const no = String(data.contract_no || '').trim()
  if (!no) return { success: false, error: '合同号不能为空' }
  if (!String(data.customer_name || '').trim()) return { success: false, error: '客户名不能为空' }
  if (getContract(no)) return { success: false, error: '合同号已存在' }
  const info = getDb().prepare(`
    INSERT INTO contracts (contract_no, customer_name, billing_period, email, enabled, source, remark, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(no, String(data.customer_name).trim(), String(data.billing_period || ''), String(data.email || '').trim(),
    data.enabled ? 1 : 0, data.source || '手工创建', String(data.remark || ''), now(), now())
  return { success: true, id: info.lastInsertRowid }
}

function updateContract(id, data) {
  const contract = getContractById(id)
  if (!contract) return { success: false, error: '合同不存在' }
  const no = String(data.contract_no || '').trim()
  if (!no) return { success: false, error: '合同号不能为空' }
  const dup = getDb().prepare('SELECT id FROM contracts WHERE contract_no = ? AND id != ?').get(no, id)
  if (dup) return { success: false, error: '合同号已被其他合同使用' }

  const tx = getDb().transaction(() => {
    if (no !== contract.contract_no) {
      getDb().prepare('UPDATE bills SET contract_no = ? WHERE contract_no = ?').run(no, contract.contract_no)
      getDb().prepare('UPDATE send_logs SET contract_no = ? WHERE contract_no = ?').run(no, contract.contract_no)
    }
    getDb().prepare(`
      UPDATE contracts SET contract_no = ?, customer_name = ?, email = ?, enabled = ?, remark = ?, updated_at = ? WHERE id = ?
    `).run(no, String(data.customer_name || contract.customer_name).trim(), String(data.email || '').trim(),
      data.enabled ? 1 : 0, String(data.remark || ''), now(), id)
  })
  tx()
  return { success: true }
}

function deleteContract(id) {
  const contract = getContractById(id)
  if (!contract) return { success: false, error: '合同不存在' }
  const billCount = getDb().prepare('SELECT COUNT(*) n FROM bills WHERE contract_no = ?').get(contract.contract_no).n
  const logCount = getDb().prepare('SELECT COUNT(*) n FROM send_logs WHERE contract_no = ?').get(contract.contract_no).n
  if (billCount || logCount) return { success: false, error: '该合同已有账单或发送记录，不能删除；请改为停用' }
  getDb().prepare('DELETE FROM contracts WHERE id = ?').run(id)
  return { success: true }
}

function toggleContract(id, enabled) {
  getDb().prepare('UPDATE contracts SET enabled = ?, updated_at = ? WHERE id = ?').run(enabled ? 1 : 0, now(), id)
  return { success: true }
}

function importContracts(data) {
  const insert = getDb().prepare(`
    INSERT OR REPLACE INTO contracts (contract_no, customer_name, billing_period, email, enabled, source, created_at, updated_at)
    VALUES (?, ?, ?, ?, 1, '手工导入', ?, ?)
  `)
  const tx = getDb().transaction(rows => {
    for (const row of rows) insert.run(row.contract_no, row.customer_name, row.billing_period || '', row.email || '', now(), now())
  })
  tx(data)
  return { imported: data.length }
}

/** 合同列表 + 本期账单 + 本月发送次数 */
function getContractsWithSummary(period) {
  const contracts = getAllContracts()
  const bills = getDb().prepare('SELECT * FROM bills WHERE period = ?').all(period)
  const billMap = new Map(bills.map(b => [b.contract_no, b]))
  const billCounts = new Map(getDb().prepare('SELECT contract_no, COUNT(*) n FROM bills GROUP BY contract_no').all().map(r => [r.contract_no, r.n]))
  const sendCounts = new Map(getDb().prepare("SELECT contract_no, COUNT(*) n FROM send_logs WHERE period = ? AND status = 'success' GROUP BY contract_no").all(period).map(r => [r.contract_no, r.n]))

  return contracts.map(c => {
    const bill = billMap.get(c.contract_no) || null
    let displayStatus = '无本期账单'
    if (!c.email) displayStatus = '缺邮箱'
    else if (bill) displayStatus = bill.status
    return {
      ...c,
      bill,
      bill_amount: bill ? bill.amount : null,
      bill_period: bill ? bill.period : '',
      bill_status: bill ? bill.status : '',
      bill_count: billCounts.get(c.contract_no) || 0,
      month_send_count: sendCounts.get(c.contract_no) || 0,
      display_status: displayStatus
    }
  })
}

function getContractDetail(contractNo, period) {
  const contract = getContract(contractNo)
  if (!contract) return null
  const bills = getDb().prepare('SELECT * FROM bills WHERE contract_no = ? ORDER BY period DESC').all(contractNo)
    .map(b => {
      const sent = getDb().prepare("SELECT COUNT(*) n FROM send_logs WHERE bill_id = ? AND status = 'success'").get(b.id).n
      const versions = getDb().prepare('SELECT * FROM bill_versions WHERE bill_id = ? ORDER BY version DESC').all(b.id)
      return { ...b, sent_count: sent, versions }
    })
  const logs = getDb().prepare('SELECT * FROM send_logs WHERE contract_no = ? ORDER BY sent_at DESC, id DESC LIMIT 20').all(contractNo)
  const totalSent = getDb().prepare("SELECT COUNT(*) n FROM send_logs WHERE contract_no = ? AND status = 'success'").get(contractNo).n
  return { contract, bills, currentBill: bills.find(b => b.period === period) || null, logs, totalSent }
}

// ==================== 账单 ====================

function getAllBills() {
  return getDb().prepare('SELECT * FROM bills ORDER BY period DESC, id DESC').all()
}

function getAllBillVersions() {
  return getDb().prepare('SELECT * FROM bill_versions ORDER BY bill_id, version DESC').all()
}

function getBillById(id) {
  return getDb().prepare('SELECT * FROM bills WHERE id = ?').get(id)
}

function getBill(contractNo, period) {
  return getDb().prepare('SELECT * FROM bills WHERE contract_no = ? AND period = ?').get(contractNo, period)
}

function sentCountOfBill(billId) {
  return getDb().prepare("SELECT COUNT(*) n FROM send_logs WHERE bill_id = ? AND status = 'success'").get(billId).n
}

function updateBill(id, data) {
  const bill = getBillById(id)
  if (!bill) return { success: false, error: '账单不存在' }
  const sent = sentCountOfBill(id)
  const oldAmount = bill.amount
  const next = { ...bill }
  if (data.period !== undefined) {
    const p = String(data.period).trim()
    if (!p) return { success: false, error: '账期不能为空' }
    if (p !== bill.period && sent > 0) return { success: false, error: '该账单已有成功发送记录，不能修改账期' }
    if (p !== bill.period && getBill(bill.contract_no, p)) return { success: false, error: '该合同在目标账期已存在账单' }
    next.period = p
  }
  if (data.amount !== undefined) {
    if (data.amount === '' || data.amount === null) {
      if (sent > 0) return { success: false, error: '该账单已发送，不能清空金额' }
      next.amount = null
    } else {
      const n = Number(data.amount)
      if (!Number.isFinite(n) || n < 0) return { success: false, error: '账单金额必须是大于等于 0 的数字' }
      next.amount = n
    }
  }
  if (data.customer_name !== undefined) next.customer_name = data.customer_name

  if (next.amount === null) next.status = '待补全'
  else if (sent > 0 && next.amount !== oldAmount) {
    next.version += 1
    next.status = '待补发'
  } else if (bill.status === '待补全') next.status = '待发送'

  next.updated_at = now()
  const tx = getDb().transaction(() => {
    getDb().prepare(`
      UPDATE bills SET period = ?, amount = ?, customer_name = ?, status = ?, version = ?, updated_at = ? WHERE id = ?
    `).run(next.period, next.amount, next.customer_name, next.status, next.version, next.updated_at, id)
    if (sent > 0 && next.amount !== oldAmount) {
      getDb().prepare(`
        INSERT INTO bill_versions (bill_id, version, amount, period, source_file, source_sheet, bill_file_path, imported_at, note, batch_id)
        VALUES (?, ?, ?, ?, '手工修改', '—', ?, ?, '手工修改账单金额', '')
      `).run(id, next.version, next.amount, next.period, bill.bill_file_path || '', now())
    }
  })
  tx()
  return { success: true, bill: getBillById(id) }
}

function voidBill(id) {
  const bill = getBillById(id)
  if (!bill) return { success: false, error: '账单不存在' }
  const logs = getDb().prepare('SELECT COUNT(*) n FROM send_logs WHERE bill_id = ?').get(id).n
  if (logs) return { success: false, error: '该账单已有发送记录，只能保留为历史记录' }
  getDb().prepare("UPDATE bills SET status = '已作废', updated_at = ? WHERE id = ?").run(now(), id)
  return { success: true }
}

function getBillVersions(billId) {
  return getDb().prepare('SELECT * FROM bill_versions WHERE bill_id = ? ORDER BY version DESC').all(billId)
}

// ==================== 导入 ====================

function makeBatchNo() {
  const base = `IMP-${today().replace(/-/g, '')}-${now().slice(11, 19).replace(/:/g, '')}`
  let batchNo = base
  let seq = 1
  while (getDb().prepare('SELECT id FROM import_batches WHERE batch_no = ?').get(batchNo)) {
    seq += 1
    batchNo = `${base}-${seq}`
  }
  return batchNo
}

/**
 * 提交导入（事务）
 * rows: { contract_no, customer_name, period, amount, source_file, source_sheet, bill_file_path, include }
 */
function commitImport(rows, meta = {}) {
  const included = rows.filter(r => r.include !== false)
  const valid = included.filter(r => String(r.period || '').trim())
  if (!included.length) return { success: false, error: '请至少勾选一条待导入账单' }
  if (!valid.length) return { success: false, error: '所选账单均缺少账期，无法导入' }

  const batchNo = makeBatchNo()
  const summary = { new_contracts: 0, new_bills: 0, updated_bills: 0, failed: included.length - valid.length, created: [] }
  const batchRows = []
  const operator = meta.operator || '本机用户'

  const tx = getDb().transaction(() => {
    for (const row of valid) {
      const period = String(row.period).trim()
      const amount = row.amount === null || row.amount === '' || !Number.isFinite(Number(row.amount)) ? null : Number(row.amount)
      let contract = getContract(row.contract_no)
      if (!contract) {
        const created = createContract({
          contract_no: row.contract_no,
          customer_name: row.customer_name || row.contract_no,
          email: '',
          enabled: 1,
          source: '导入创建',
          remark: `由 ${row.source_file || ''} / ${row.source_sheet || ''} 自动创建，待补邮箱`
        })
        if (!created.success) throw new Error(created.error)
        contract = getContract(row.contract_no)
        summary.new_contracts += 1
        summary.created.push(row.contract_no)
      }

      const existing = getBill(row.contract_no, period)
      if (existing) {
        const sent = sentCountOfBill(existing.id)
        const version = existing.version + 1
        const status = amount === null ? '待补全' : (sent > 0 || ['已发送', '待补发'].includes(existing.status) ? '待补发' : '待发送')
        getDb().prepare(`
          UPDATE bills SET amount = ?, customer_name = ?, source_file = ?, source_sheet = ?, bill_file_path = ?,
            batch_id = ?, version = ?, status = ?, updated_at = ? WHERE id = ?
        `).run(amount, row.customer_name || existing.customer_name, row.source_file || '', row.source_sheet || '',
          row.bill_file_path || existing.bill_file_path || '', batchNo, version, status, now(), existing.id)
        getDb().prepare(`
          INSERT INTO bill_versions (bill_id, version, amount, period, source_file, source_sheet, bill_file_path, imported_at, note, batch_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, '覆盖导入更新', ?)
        `).run(existing.id, version, amount, period, row.source_file || '', row.source_sheet || '', row.bill_file_path || '', now(), batchNo)
        summary.updated_bills += 1
        batchRows.push({ file: row.source_file, sheet: row.source_sheet, contract_no: row.contract_no, customer_name: row.customer_name, period, amount, result: `更新至 v${version}` })
      } else {
        const status = amount === null ? '待补全' : '待发送'
        const info = getDb().prepare(`
          INSERT INTO bills (contract_no, period, amount, customer_name, source_file, source_sheet, bill_file_path, batch_id, version, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
        `).run(row.contract_no, period, amount, row.customer_name || '', row.source_file || '', row.source_sheet || '',
          row.bill_file_path || '', batchNo, status, now(), now())
        getDb().prepare(`
          INSERT INTO bill_versions (bill_id, version, amount, period, source_file, source_sheet, bill_file_path, imported_at, note, batch_id)
          VALUES (?, 1, ?, ?, ?, ?, ?, ?, '首次导入', ?)
        `).run(info.lastInsertRowid, amount, period, row.source_file || '', row.source_sheet || '', row.bill_file_path || '', now(), batchNo)
        summary.new_bills += 1
        batchRows.push({ file: row.source_file, sheet: row.source_sheet, contract_no: row.contract_no, customer_name: row.customer_name, period, amount, result: amount === null ? '新增账单（待补全）' : '新增账单' })
      }
    }

    included.filter(r => !String(r.period || '').trim()).forEach(r => {
      batchRows.push({ file: r.source_file, sheet: r.source_sheet, contract_no: r.contract_no, customer_name: r.customer_name, period: '', amount: r.amount, result: '失败：账期缺失' })
    })

    getDb().prepare(`
      INSERT INTO import_batches (batch_no, imported_at, file_count, sheet_count, success_count, failed_count, new_contracts, updated_bills, operator, rows_json, created_contracts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(batchNo, now(), new Set(valid.map(r => r.source_file)).size, included.length, valid.length,
      included.length - valid.length, summary.new_contracts, summary.updated_bills, operator, JSON.stringify(batchRows), JSON.stringify(summary.created))
  })

  try {
    tx()
  } catch (err) {
    return { success: false, error: err.message }
  }

  return { success: true, batch_no: batchNo, summary }
}

function getImportBatches() {
  return getDb().prepare('SELECT * FROM import_batches ORDER BY id DESC').all().map(b => ({
    ...b,
    rows: safeJson(b.rows_json, []),
    rows_json: undefined
  }))
}

function getImportBatch(id) {
  const b = getDb().prepare('SELECT * FROM import_batches WHERE id = ?').get(id)
  if (!b) return null
  return { ...b, rows: safeJson(b.rows_json, []), rows_json: undefined }
}

function undoImportBatch(id) {
  const batch = getDb().prepare('SELECT * FROM import_batches WHERE id = ?').get(id)
  if (!batch) return { success: false, error: '导入批次不存在' }
  const bills = getDb().prepare('SELECT * FROM bills WHERE batch_id = ?').all(batch.batch_no)
  const billIds = bills.map(b => b.id)
  if (billIds.length) {
    const placeholders = billIds.map(() => '?').join(',')
    const logCount = getDb().prepare(`SELECT COUNT(*) n FROM send_logs WHERE bill_id IN (${placeholders})`).get(...billIds).n
    if (logCount) return { success: false, error: '该批次账单已产生发送记录，不能撤销' }
  }
  const createdContracts = safeJson(batch.created_contracts, [])
  const tx = getDb().transaction(() => {
    for (const b of bills) {
      // 优先回退到本批次之前的版本；仅当本批次就是首次导入时才整行删除
      const prev = getDb().prepare(`
        SELECT * FROM bill_versions WHERE bill_id = ? AND version < ? ORDER BY version DESC LIMIT 1
      `).get(b.id, b.version)
      if (prev) {
        const status = prev.amount === null || prev.amount === undefined ? '待补全' : '待发送'
        getDb().prepare(`
          UPDATE bills SET period = ?, amount = ?, source_file = ?, source_sheet = ?, bill_file_path = ?,
            version = ?, status = ?, batch_id = ?, updated_at = ? WHERE id = ?
        `).run(prev.period, prev.amount, prev.source_file || '', prev.source_sheet || '', prev.bill_file_path || '',
          prev.version, status, prev.batch_id || '', now(), b.id)
        getDb().prepare('DELETE FROM bill_versions WHERE bill_id = ? AND version > ?').run(b.id, prev.version)
      } else {
        getDb().prepare('DELETE FROM bill_versions WHERE bill_id = ?').run(b.id)
        getDb().prepare('DELETE FROM bills WHERE id = ?').run(b.id)
      }
    }
    getDb().prepare('DELETE FROM import_batches WHERE id = ?').run(id)
    // 仅清理本批次自动创建、仍无账单且无邮箱的合同
    const cleanup = getDb().prepare(`
      DELETE FROM contracts WHERE contract_no = ? AND source = '导入创建' AND email = ''
      AND NOT EXISTS (SELECT 1 FROM bills WHERE bills.contract_no = contracts.contract_no)
      AND NOT EXISTS (SELECT 1 FROM send_logs WHERE send_logs.contract_no = contracts.contract_no)
    `)
    for (const no of createdContracts) cleanup.run(no)
  })
  tx()
  return { success: true }
}

// ==================== 发送 ====================

function getSendCandidates(period, tab) {
  const statusMap = { pending: '待发送', supplement: '待补发', failed: '发送失败', sent: '已发送' }
  const targetStatus = statusMap[tab] || '待发送'
  const bills = getDb().prepare(`
    SELECT b.*, c.customer_name AS contract_customer, c.email, c.enabled
    FROM bills b JOIN contracts c ON c.contract_no = b.contract_no
    WHERE b.period = ? AND b.status != '已作废'
  `).all(period)
  const eligible = bills.filter(b => b.amount !== null && b.amount !== undefined && b.email && b.enabled)
  const counts = {
    '待发送': eligible.filter(b => b.status === '待发送').length,
    '待补发': eligible.filter(b => b.status === '待补发').length,
    '发送失败': eligible.filter(b => b.status === '发送失败').length,
    '已发送': eligible.filter(b => b.status === '已发送').length
  }
  const items = eligible.filter(b => b.status === targetStatus).map(b => ({
    ...b,
    contract: {
      contract_no: b.contract_no,
      customer_name: b.contract_customer,
      email: b.email,
      enabled: b.enabled
    },
    sent_count: sentCountOfBill(b.id),
    last_sent_at: b.last_sent_at || ''
  }))
  return { period, tab, status: targetStatus, items, counts }
}

function renderTemplate(text, vars) {
  return String(text || '').replace(/\{([^}]+)\}/g, (m, key) => {
    const k = String(key).trim()
    return vars[k] !== undefined && vars[k] !== null && vars[k] !== '' ? String(vars[k]) : m
  })
}

function formatMoney(v) {
  if (v === null || v === undefined || v === '') return '—'
  return '¥' + Number(v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function getDefaultTemplate() {
  return getDb().prepare('SELECT * FROM templates WHERE is_default = 1 ORDER BY id LIMIT 1').get()
    || getDb().prepare('SELECT * FROM templates ORDER BY id LIMIT 1').get()
    || { ...DEFAULT_TEMPLATE, id: 0 }
}

/**
 * 生成发送分组预览（不发送）
 * mode: separate | merged
 */
function buildSendGroups(billIds, mode, template) {
  const tpl = template || getDefaultTemplate()
  const bills = billIds.map(id => getBillById(id)).filter(Boolean)
  const withContract = bills.map(b => ({ bill: b, contract: getContract(b.contract_no) }))
    .filter(x => x.contract && x.contract.email && x.bill.amount !== null && x.bill.status !== '已作废')
  const groups = new Map()
  withContract.forEach(x => {
    const key = mode === 'merged' ? `${x.contract.email}|${x.contract.customer_name}` : `bill-${x.bill.id}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(x)
  })

  return Array.from(groups.values()).map(items => {
    const first = items[0]
    const total = items.reduce((s, x) => s + (Number(x.bill.amount) || 0), 0)
    const vars = {
      客户名: first.contract.customer_name,
      合同号: items.map(x => x.bill.contract_no).join('、'),
      账期: first.bill.period,
      账单金额: formatMoney(total),
      合同数量: items.length,
      年: String(new Date().getFullYear()),
      月: String(new Date().getMonth() + 1).padStart(2, '0'),
      日: String(new Date().getDate()).padStart(2, '0'),
      当前时间: new Date().toLocaleString('zh-CN')
    }
    const attachments = items.map(x => ({
      bill_id: x.bill.id,
      contract_no: x.bill.contract_no,
      period: x.bill.period,
      file_path: x.bill.bill_file_path,
      sheet_name: x.bill.source_sheet,
      attachment_name: renderTemplate(tpl.attachment_name, {
        ...vars,
        合同号: x.bill.contract_no,
        账单金额: formatMoney(x.bill.amount)
      })
    }))
    return {
      to: first.contract.email,
      customer_name: first.contract.customer_name,
      period: first.bill.period,
      contract_nos: items.map(x => x.bill.contract_no),
      bills: items.map(x => ({ ...x.bill, sent_count: sentCountOfBill(x.bill.id) })),
      total_amount: total,
      subject: renderTemplate(tpl.subject, vars),
      body: renderTemplate(tpl.body, vars),
      attachments,
      send_type: mode === 'merged' ? '合并发送' : '批量发送'
    }
  })
}

function recordSend({ bill, recipient, subject, body, attachments, attachmentNames, sheetNames, status, error, messageId, sendType }) {  const info = getDb().prepare(`
    INSERT INTO send_logs (contract_no, customer_name, recipient, subject, attachment, bill_file_path, sheet_name, body,
      sheet_names, attachment_names, status, error_msg, period, bill_id, send_type, message_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    bill.contract_no, bill.customer_name, recipient, subject,
    (attachmentNames || []).join('、'), bill.bill_file_path || '', (sheetNames && sheetNames[0]) || '',
    body || '', JSON.stringify(sheetNames || []), JSON.stringify(attachmentNames || []),
    status, error || '', bill.period, bill.id, sendType || '批量发送', messageId || ''
  )
  if (status === 'success') {
    getDb().prepare(`
      UPDATE bills SET status = '已发送', last_sent_at = ?,
        first_sent_at = CASE WHEN first_sent_at = '' THEN ? ELSE first_sent_at END, updated_at = ? WHERE id = ?
    `).run(now(), now(), now(), bill.id)
  } else {
    // 已经成功发送过的账单，重发失败只记日志，不否定此前的成功状态
    const successCount = getDb().prepare("SELECT COUNT(*) n FROM send_logs WHERE bill_id = ? AND status = 'success'").get(bill.id).n
    if (!successCount) {
      getDb().prepare("UPDATE bills SET status = '发送失败', last_sent_at = ?, updated_at = ? WHERE id = ?").run(now(), now(), bill.id)
    }
  }
  return info.lastInsertRowid
}

function getSendLogs(filters = {}) {
  let sql = 'SELECT * FROM send_logs WHERE 1=1'
  const params = {}
  if (filters.contract_no) { sql += ' AND contract_no LIKE @contract_no'; params.contract_no = `%${filters.contract_no}%` }
  if (filters.status) { sql += ' AND status = @status'; params.status = filters.status }
  if (filters.period) { sql += ' AND period = @period'; params.period = filters.period }
  if (filters.send_type) { sql += ' AND send_type = @send_type'; params.send_type = filters.send_type }
  if (filters.q) {
    sql += ' AND (contract_no LIKE @q OR customer_name LIKE @q OR recipient LIKE @q OR subject LIKE @q)'
    params.q = `%${filters.q}%`
  }
  if (filters.date_from) { sql += ' AND sent_at >= @date_from'; params.date_from = filters.date_from }
  if (filters.date_to) { sql += ' AND date(sent_at) <= @date_to'; params.date_to = filters.date_to }
  sql += ' ORDER BY id DESC LIMIT 2000'
  return getDb().prepare(sql).all(params)
}

function getLogById(id) {
  return getDb().prepare('SELECT * FROM send_logs WHERE id = ?').get(id)
}

/** 低层发送日志写入（用于历史日志重发等没有关联账单记录的场景） */
function addSendLog(log) {
  const row = {
    contract_no: log.contract_no || '',
    customer_name: log.customer_name || '',
    recipient: log.recipient || '',
    subject: log.subject || '',
    attachment: log.attachment || '',
    bill_file_path: log.bill_file_path || '',
    sheet_name: log.sheet_name || '',
    body: log.body || '',
    sheet_names: log.sheet_names || '',
    attachment_names: log.attachment_names || '',
    status: log.status || 'pending',
    error_msg: log.error_msg || '',
    period: log.period || '',
    bill_id: log.bill_id || null,
    send_type: log.send_type || '批量发送',
    message_id: log.message_id || ''
  }
  const info = getDb().prepare(`
    INSERT INTO send_logs (contract_no, customer_name, recipient, subject, attachment, bill_file_path, sheet_name, body,
      sheet_names, attachment_names, status, error_msg, period, bill_id, send_type, message_id)
    VALUES (@contract_no, @customer_name, @recipient, @subject, @attachment, @bill_file_path, @sheet_name, @body,
      @sheet_names, @attachment_names, @status, @error_msg, @period, @bill_id, @send_type, @message_id)
  `).run(row)
  if (row.bill_id && row.status === 'success') {
    getDb().prepare(`
      UPDATE bills SET status = '已发送', last_sent_at = ?,
        first_sent_at = CASE WHEN first_sent_at = '' THEN ? ELSE first_sent_at END, updated_at = ? WHERE id = ?
    `).run(now(), now(), now(), row.bill_id)
  }
  return info.lastInsertRowid
}

function getDashboard(period) {
  const contracts = getAllContracts()
  const bills = getDb().prepare("SELECT * FROM bills WHERE period = ? AND status != '已作废'").all(period)
  const billMap = new Map(bills.map(b => [b.contract_no, b]))
  const logs = getDb().prepare('SELECT * FROM send_logs ORDER BY sent_at DESC, id DESC').all()

  const eligible = bills.filter(b => {
    const c = getContract(b.contract_no)
    return c && c.email && c.enabled && b.amount !== null
  })
  const countBy = s => eligible.filter(b => b.status === s).length
  const pending = countBy('待发送')
  const sent = countBy('已发送')
  const supplement = countBy('待补发')
  const failed = countBy('发送失败')
  const total = pending + sent + supplement + failed
  const missingEmail = bills.filter(b => !(getContract(b.contract_no) || {}).email).length
  const incomplete = bills.filter(b => b.status === '待补全' || b.amount === null).length
  const missingBill = contracts.filter(c => c.enabled && !billMap.get(c.contract_no)).length

  const queue = bills.map(b => {
    const c = getContract(b.contract_no) || {}
    let reason = ''
    if (!c.email) reason = '缺少收件邮箱'
    else if (b.status === '待补发') reason = '账单已更新，待补发'
    else if (b.status === '待补全') reason = '账单金额待补全'
    else if (b.status === '发送失败') reason = '上次发送失败'
    else if (b.status === '待发送') reason = '等待批量发送'
    if (!reason) return null
    return {
      bill_id: b.id, contract_no: b.contract_no, customer_name: b.customer_name,
      period: b.period, amount: b.amount, status: !c.email ? '缺邮箱' : b.status, reason
    }
  }).filter(Boolean).slice(0, 8)

  return {
    period,
    stats: { contracts: contracts.length, bills: bills.length, pending, sent, supplement, failed, missingEmail, incomplete, missingBill, total, progress: total ? Math.round((sent / total) * 100) : 0 },
    queue,
    recentImports: getImportBatches().slice(0, 4),
    recentLogs: logs.slice(0, 6)
  }
}

// ==================== 模板 ====================

function getTemplates() {
  return getDb().prepare('SELECT * FROM templates ORDER BY is_default DESC, id ASC').all()
}

function saveTemplate(data) {
  const name = String(data.name || '').trim()
  const subject = String(data.subject || '').trim()
  if (!name) return { success: false, error: '模板名称不能为空' }
  if (!subject) return { success: false, error: '邮件标题不能为空' }
  if (!subject.includes('{账期}') && !String(data.body || '').includes('{账期}')) {
    return { success: false, error: '模板必须包含 {账期} 变量，以保证账期自动读取' }
  }
  if (data.id) {
    const tpl = getDb().prepare('SELECT * FROM templates WHERE id = ?').get(data.id)
    if (!tpl) return { success: false, error: '模板不存在' }
    getDb().prepare('UPDATE templates SET name = ?, subject = ?, body = ?, attachment_name = ? WHERE id = ?')
      .run(name, subject, String(data.body || ''), String(data.attachment_name || DEFAULT_TEMPLATE.attachment_name), data.id)
    return { success: true, id: data.id }
  }
  const info = getDb().prepare('INSERT INTO templates (name, subject, body, attachment_name, is_default, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(name, subject, String(data.body || ''), String(data.attachment_name || DEFAULT_TEMPLATE.attachment_name),
      data.is_default ? 1 : 0, now())
  if (data.is_default) getDb().prepare('UPDATE templates SET is_default = 0 WHERE id != ?').run(info.lastInsertRowid)
  return { success: true, id: info.lastInsertRowid }
}

function deleteTemplate(id) {
  const tpl = getDb().prepare('SELECT * FROM templates WHERE id = ?').get(id)
  if (!tpl) return { success: false, error: '模板不存在' }
  if (tpl.is_default) return { success: false, error: '默认模板不能删除，请先设置其他模板为默认' }
  getDb().prepare('DELETE FROM templates WHERE id = ?').run(id)
  return { success: true }
}

function setDefaultTemplate(id) {
  const tpl = getDb().prepare('SELECT * FROM templates WHERE id = ?').get(id)
  if (!tpl) return { success: false, error: '模板不存在' }
  const tx = getDb().transaction(() => {
    getDb().prepare('UPDATE templates SET is_default = 0').run()
    getDb().prepare('UPDATE templates SET is_default = 1 WHERE id = ?').run(id)
  })
  tx()
  return { success: true }
}

function duplicateTemplate(id) {
  const tpl = getDb().prepare('SELECT * FROM templates WHERE id = ?').get(id)
  if (!tpl) return { success: false, error: '模板不存在' }
  const info = getDb().prepare('INSERT INTO templates (name, subject, body, attachment_name, is_default, created_at) VALUES (?, ?, ?, ?, 0, ?)')
    .run(`${tpl.name}（副本）`, tpl.subject, tpl.body, tpl.attachment_name, now())
  return { success: true, id: info.lastInsertRowid }
}

// ==================== SMTP ====================

function getSmtpAccounts() {
  return getDb().prepare('SELECT * FROM smtp_accounts ORDER BY is_default DESC, id ASC').all()
}

function getDefaultSmtpAccount() {
  return getDb().prepare('SELECT * FROM smtp_accounts WHERE is_default = 1 ORDER BY id LIMIT 1').get()
    || getDb().prepare('SELECT * FROM smtp_accounts ORDER BY id LIMIT 1').get()
    || null
}

function saveSmtpAccount(data) {
  if (!String(data.name || '').trim() || !String(data.host || '').trim() || !String(data.user || '').trim()) {
    return { success: false, error: '账号名称、服务器地址、发件邮箱不能为空' }
  }
  if (data.id) {
    getDb().prepare(`
      UPDATE smtp_accounts SET name = ?, host = ?, port = ?, secure = ?, user = ?, pass = ?, sender_name = ? WHERE id = ?
    `).run(String(data.name).trim(), String(data.host).trim(), Number(data.port) || 465,
      data.secure ? 1 : 0, String(data.user).trim(), String(data.pass || ''), String(data.sender_name || ''), data.id)
    return { success: true, id: data.id }
  }
  const info = getDb().prepare(`
    INSERT INTO smtp_accounts (name, host, port, secure, user, pass, sender_name, is_default, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(String(data.name).trim(), String(data.host).trim(), Number(data.port) || 465,
    data.secure ? 1 : 0, String(data.user).trim(), String(data.pass || ''), String(data.sender_name || ''),
    data.is_default ? 1 : 0, now())
  if (data.is_default) getDb().prepare('UPDATE smtp_accounts SET is_default = 0 WHERE id != ?').run(info.lastInsertRowid)
  return { success: true, id: info.lastInsertRowid }
}

function deleteSmtpAccount(id) {
  const account = getDb().prepare('SELECT * FROM smtp_accounts WHERE id = ?').get(id)
  if (!account) return { success: false, error: '账号不存在' }
  if (account.is_default) return { success: false, error: '默认账号不能删除' }
  getDb().prepare('DELETE FROM smtp_accounts WHERE id = ?').run(id)
  return { success: true }
}

function setDefaultSmtp(id) {
  const account = getDb().prepare('SELECT * FROM smtp_accounts WHERE id = ?').get(id)
  if (!account) return { success: false, error: '账号不存在' }
  const tx = getDb().transaction(() => {
    getDb().prepare('UPDATE smtp_accounts SET is_default = 0').run()
    getDb().prepare('UPDATE smtp_accounts SET is_default = 1 WHERE id = ?').run(id)
  })
  tx()
  return { success: true }
}

// ==================== 配置 ====================

function getSettings() {
  const rows = getDb().prepare('SELECT * FROM settings').all()
  const map = {}
  for (const row of rows) map[row.key] = row.value
  return map
}

function saveSettings(settings) {
  const upsert = getDb().prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
  const tx = getDb().transaction(obj => {
    for (const [key, value] of Object.entries(obj)) upsert.run(key, String(value))
  })
  tx(settings)
}

function getParseRules() {
  const raw = getSettings().parse_rules
  if (!raw) return { ...DEFAULT_PARSE_RULES }
  try {
    const parsed = JSON.parse(raw)
    return {
      contractCell: parsed.contractCell || DEFAULT_PARSE_RULES.contractCell,
      customerCells: Array.isArray(parsed.customerCells) ? parsed.customerCells : DEFAULT_PARSE_RULES.customerCells,
      // 内置关键词随版本升级补充，避免旧配置缺少“帐务周期/总金额”等新格式
      periodKeywords: Array.from(new Set([
        ...(Array.isArray(parsed.periodKeywords) ? parsed.periodKeywords : []),
        ...DEFAULT_PARSE_RULES.periodKeywords
      ])),
      amountKeywords: Array.from(new Set([
        ...(Array.isArray(parsed.amountKeywords) ? parsed.amountKeywords : []),
        ...DEFAULT_PARSE_RULES.amountKeywords
      ]))
    }
  } catch (_) {
    return { ...DEFAULT_PARSE_RULES }
  }
}

function saveParseRules(rules) {
  saveSettings({ parse_rules: JSON.stringify(rules) })
  return { success: true }
}

function safeJson(text, fallback) {
  try { return JSON.parse(text) } catch (_) { return fallback }
}

module.exports = {
  getDb,
  getAllContracts, getContract, getContractById, createContract, updateContract, deleteContract,
  toggleContract, importContracts, getContractsWithSummary, getContractDetail,
  getAllBills, getAllBillVersions,
  getBillById, getBill, getBillVersions, updateBill, voidBill, sentCountOfBill,
  commitImport, getImportBatches, getImportBatch, undoImportBatch,
  getSendCandidates, buildSendGroups, recordSend, getSendLogs, getLogById, addSendLog, getDashboard,
  getTemplates, saveTemplate, deleteTemplate, setDefaultTemplate, duplicateTemplate, getDefaultTemplate,
  getSmtpAccounts, getDefaultSmtpAccount, saveSmtpAccount, deleteSmtpAccount, setDefaultSmtp,
  getSettings, saveSettings, getParseRules, saveParseRules,
  now, today
}
