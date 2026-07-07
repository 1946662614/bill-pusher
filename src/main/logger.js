const fs = require('fs')
const path = require('path')
const { app } = require('electron')

let logPath = null

function getLogPath() {
  if (!logPath) {
    const dir = path.join(app.getPath('userData'), 'logs')
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
    logPath = path.join(dir, `app_${new Date().toISOString().slice(0,10)}.log`)
  }
  return logPath
}

function log(level, source, message, data) {
  const ts = new Date().toISOString()
  const line = `[${ts}] [${level}] [${source}] ${message}`
  const extra = data ? '\n  ' + JSON.stringify(data) : ''
  console.log(line + extra)
  try {
    fs.appendFileSync(getLogPath(), line + extra + '\n')
  } catch (_) {}
}

module.exports = {
  info: (src, msg, data) => log('INFO', src, msg, data),
  error: (src, msg, data) => log('ERROR', src, msg, data),
  warn: (src, msg, data) => log('WARN', src, msg, data),
  getLogPath: () => getLogPath()
}
