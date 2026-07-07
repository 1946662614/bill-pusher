const Database = require('better-sqlite3')
const path = require('path')
const { app } = require('electron')

let db = null

function getDb() {
  if (db) return db
  const dbPath = path.join(app.getPath('userData'), 'bill-pusher.db')
  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  initTables()
  return db
}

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
      status TEXT NOT NULL DEFAULT 'pending',
      error_msg TEXT DEFAULT '',
      sent_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    );
  `)

  // 自动迁移：给旧表补加缺失的列
  migrateColumn('send_logs', 'bill_file_path', "TEXT DEFAULT ''")
  migrateColumn('send_logs', 'sheet_name', "TEXT DEFAULT ''")
}

function migrateColumn(table, column, colDef) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all()
  if (!cols.find(c => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${colDef}`)
  }
}

function getAllContracts() {
  return getDb().prepare('SELECT * FROM contracts ORDER BY id DESC').all()
}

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

function toggleContract(id, enabled) {
  return getDb().prepare('UPDATE contracts SET enabled = ? WHERE id = ?').run(enabled, id)
}

function importContracts(data) {
  const insert = getDb().prepare(`
    INSERT OR REPLACE INTO contracts (contract_no, customer_name, billing_period, email, enabled)
    VALUES (?, ?, ?, ?, 1)
  `)
  const insertMany = getDb().transaction((rows) => {
    for (const row of rows) {
      insert.run(row.contract_no, row.customer_name, row.billing_period, row.email)
    }
  })
  insertMany(data)
  return { imported: data.length }
}

function addSendLog(log) {
  return getDb().prepare(`
    INSERT INTO send_logs (contract_no, customer_name, recipient, subject, attachment, bill_file_path, sheet_name, status, error_msg)
    VALUES (@contract_no, @customer_name, @recipient, @subject, @attachment, @bill_file_path, @sheet_name, @status, @error_msg)
  `).run(log)
}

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
    sql += ' AND sent_at <= @date_to'
    params.date_to = filters.date_to
  }
  sql += ' ORDER BY id DESC LIMIT 1000'
  return getDb().prepare(sql).all(params)
}

function getSettings() {
  const rows = getDb().prepare('SELECT * FROM settings').all()
  const map = {}
  for (const row of rows) map[row.key] = row.value
  return map
}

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
