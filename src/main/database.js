/**
 * 数据库层 — SQLite 操作模块
 * 
 * 管理三张表：
 * - contracts: 合同信息（合同号、客户名、账期、邮箱、启用状态）
 * - send_logs:  发送日志（每次推送的记录，含成功/失败状态）
 * - settings:   系统配置（SMTP、模板等 key-value 存储）
 * 
 * 特性：
 * - WAL 模式提高并发读写性能
 * - 自动迁移：启动时检测缺失的列并自动补充
 */

const Database = require('better-sqlite3')
const path = require('path')
const { app } = require('electron')

let db = null

/** 获取数据库实例（单例模式，首次调用时创建并初始化表结构） */
function getDb() {
  if (db) return db
  // 数据库文件存放在用户数据目录（如 %APPDATA%/bill-pusher/bill-pusher.db）
  const dbPath = path.join(app.getPath('userData'), 'bill-pusher.db')
  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')  // WAL 模式：读写不互斥，性能更好
  initTables()
  return db
}

/** 创建表结构（IF NOT EXISTS）+ 自动迁移旧表 */
function initTables() {
  db.exec(`
    -- 合同信息表
    CREATE TABLE IF NOT EXISTS contracts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_no TEXT UNIQUE NOT NULL,   -- 合同号，唯一
      customer_name TEXT NOT NULL DEFAULT '',
      billing_period TEXT NOT NULL DEFAULT '', -- 账期，如 2025-06
      email TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1      -- 1=启用推送，0=禁用
    );

    -- 发送日志表
    CREATE TABLE IF NOT EXISTS send_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_no TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      recipient TEXT NOT NULL,            -- 收件人邮箱
      subject TEXT NOT NULL,              -- 邮件标题
      attachment TEXT NOT NULL,           -- 附件文件名
      bill_file_path TEXT DEFAULT '',     -- 账单文件路径（用于重发）
      sheet_name TEXT DEFAULT '',         -- 账单中的 sheet 名（用于重发；合并发送时为首个 sheet）
      body TEXT DEFAULT '',               -- 邮件正文（用于重发时保留原文）
      sheet_names TEXT DEFAULT '',        -- 合并发送的全部 sheet 名（JSON 数组）
      attachment_names TEXT DEFAULT '',   -- 合并发送的全部附件名（JSON 数组，不含扩展名）
      status TEXT NOT NULL DEFAULT 'pending', -- success / failed
      error_msg TEXT DEFAULT '',
      sent_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    -- 系统配置表（SMTP、邮件模板等，key-value 形式）
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    );
  `)

  // 自动迁移：给旧版本数据库补充新增的列
  migrateColumn('send_logs', 'bill_file_path', "TEXT DEFAULT ''")
  migrateColumn('send_logs', 'sheet_name', "TEXT DEFAULT ''")
  migrateColumn('send_logs', 'body', "TEXT DEFAULT ''")
  migrateColumn('send_logs', 'sheet_names', "TEXT DEFAULT ''")
  migrateColumn('send_logs', 'attachment_names', "TEXT DEFAULT ''")
}

/** 检测表中是否缺少某列，缺少则自动添加（用于平滑升级数据库结构） */
function migrateColumn(table, column, colDef) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all()
  if (!cols.find(c => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${colDef}`)
  }
}

// ==================== 合同 CRUD ====================

/** 获取全部合同，按 ID 倒序（最新添加的在前） */
function getAllContracts() {
  return getDb().prepare('SELECT * FROM contracts ORDER BY id DESC').all()
}

/** 新增或更新合同（存在则更新，不存在则插入） */
function saveContract(contract) {
  const stmt = getDb().prepare(`
    INSERT OR REPLACE INTO contracts (id, contract_no, customer_name, billing_period, email, enabled)
    VALUES (
      COALESCE(@id, (SELECT id FROM contracts WHERE contract_no = @contract_no)),
      @contract_no, @customer_name, @billing_period, @email, @enabled
    )
  `)
  return stmt.run(contract)
}

function deleteContract(id) {
  return getDb().prepare('DELETE FROM contracts WHERE id = ?').run(id)
}

/** 切换合同的启用/禁用状态 */
function toggleContract(id, enabled) {
  return getDb().prepare('UPDATE contracts SET enabled = ? WHERE id = ?').run(enabled, id)
}

/** 批量导入合同（使用事务，速度快） */
function importContracts(data) {
  const insert = getDb().prepare(`
    INSERT OR REPLACE INTO contracts (contract_no, customer_name, billing_period, email, enabled)
    VALUES (?, ?, ?, ?, 1)
  `)
  // 将多条插入包装在事务中，大幅提升批量导入性能
  const insertMany = getDb().transaction((rows) => {
    for (const row of rows) {
      insert.run(row.contract_no, row.customer_name, row.billing_period, row.email)
    }
  })
  insertMany(data)
  return { imported: data.length }
}

// ==================== 发送日志 ====================

function addSendLog(log) {
  // 统一补齐默认值：better-sqlite3 命名参数要求所有字段都存在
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
    error_msg: log.error_msg || ''
  }
  return getDb().prepare(`
    INSERT INTO send_logs (contract_no, customer_name, recipient, subject, attachment, bill_file_path, sheet_name, body, sheet_names, attachment_names, status, error_msg)
    VALUES (@contract_no, @customer_name, @recipient, @subject, @attachment, @bill_file_path, @sheet_name, @body, @sheet_names, @attachment_names, @status, @error_msg)
  `).run(row)
}

/** 查询发送日志，支持按合同号、状态、日期范围筛选 */
function getSendLogs(filters = {}) {
  let sql = 'SELECT * FROM send_logs WHERE 1=1'
  const params = {}
  if (filters.contract_no) {
    sql += ' AND contract_no LIKE @contract_no'
    params.contract_no = `%${filters.contract_no}%`
  }
  if (filters.status) {
    sql += ' AND status = @status'
    params.status = filters.status
  }
  if (filters.date_from) {
    sql += ' AND sent_at >= @date_from'
    params.date_from = filters.date_from
  }
  if (filters.date_to) {
    // sent_at 含时分秒，直接 <= 'YYYY-MM-DD' 会漏掉结束日当天的记录，按日期比较
    sql += ' AND date(sent_at) <= @date_to'
    params.date_to = filters.date_to
  }
  sql += ' ORDER BY id DESC LIMIT 1000'
  return getDb().prepare(sql).all(params)
}

// ==================== 系统配置 ====================

/** 获取所有配置项，以对象形式返回 { key: value } */
function getSettings() {
  const rows = getDb().prepare('SELECT * FROM settings').all()
  const map = {}
  for (const row of rows) map[row.key] = row.value
  return map
}

/** 批量保存配置项 */
function saveSettings(settings) {
  const upsert = getDb().prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
  const upsertMany = getDb().transaction((obj) => {
    for (const [key, value] of Object.entries(obj)) {
      upsert.run(key, String(value))
    }
  })
  upsertMany(settings)
}

module.exports = {
  getDb, getAllContracts, saveContract, deleteContract, toggleContract,
  importContracts, addSendLog, getSendLogs, getSettings, saveSettings
}
