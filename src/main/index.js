const { app, BrowserWindow, Menu, ipcMain } = require('electron')
const path = require('path')
const { getDb } = require('./database')
const { registerHandlers } = require('./ipc-handlers')
const logger = require('./logger')

let mainWindow = null
const isDev = process.argv.includes('--dev')

logger.info('main', 'App starting, isDev=' + isDev)

function createWindow() {
  logger.info('main', 'Creating window')
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    title: '账单推送系统',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  logger.info('main', 'Initializing database')
  getDb()

  const devUrl = 'http://localhost:5173'
  const prodPath = path.join(__dirname, '../../dist/renderer/index.html')

  if (isDev) {
    logger.info('main', 'Loading dev URL: ' + devUrl)
    mainWindow.loadURL(devUrl)
  } else {
    logger.info('main', 'Loading prod file: ' + prodPath)
    mainWindow.loadFile(prodPath)
  }

  mainWindow.webContents.openDevTools()

  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    logger.error('main', `Page load FAILED: ${desc} (code=${code})`, { url })
  })

  mainWindow.webContents.on('did-finish-load', () => {
    logger.info('main', 'Page loaded successfully')
  })

  mainWindow.webContents.on('console-message', (_e, level, message) => {
    const levels = ['verbose','info','warning','error']
    logger.info('renderer', `[${levels[level] || level}] ${message}`)
  })
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  registerHandlers()
  createWindow()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})
