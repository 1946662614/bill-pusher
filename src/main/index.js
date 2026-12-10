/**
 * 账单自动推送系统 — Electron 主进程入口
 * 
 * 职责：
 * 1. 创建应用窗口
 * 2. 初始化数据库
 * 3. 注册 IPC 通信处理器（主进程 ↔ 渲染进程之间的桥接）
 * 4. 管理应用生命周期
 * 
 * Developer: Henry
 */

const { app, BrowserWindow, Menu, dialog } = require('electron')
const path = require('path')
const { getDb } = require('./database')
const { registerHandlers } = require('./ipc-handlers')
const logger = require('./logger')

let mainWindow = null
// 判断是否为开发模式：启动时带 --dev 参数即为开发模式
const isDev = process.argv.includes('--dev')

logger.info('main', 'App starting, isDev=' + isDev)

/** 创建主窗口 */
function createWindow() {
  logger.info('main', 'Creating window')
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1080,
    minHeight: 700,
    title: '账单推送系统',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), // 预加载脚本，暴露安全的 IPC 接口
      contextIsolation: true,  // 开启上下文隔离，防止渲染进程直接访问 Node.js
      nodeIntegration: false   // 关闭 Node 集成，提高安全性
    }
  })

  // 初始化 SQLite 数据库（首次调用会自动创建表和数据库文件）
  logger.info('main', 'Initializing database')
  try {
    getDb()
  } catch (err) {
    logger.error('main', 'Database init/migration failed: ' + err.message)
    dialog.showErrorBox('数据库升级失败', `升级前的数据备份未能完成，已中止升级以保护原数据。\n\n${err.message}`)
    app.quit()
    return
  }

  // 渲染层为纯静态 HTML/CSS/JS，开发与生产加载同一份文件
  const rendererPath = path.join(__dirname, '../renderer/index.html')

  logger.info('main', 'Loading renderer: ' + rendererPath)
  mainWindow.loadFile(rendererPath)
  if (isDev) mainWindow.webContents.openDevTools()

  // 监听页面加载失败事件
  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    logger.error('main', `Page load FAILED: ${desc} (code=${code})`, { url })
  })

  // 监听页面加载完成事件
  mainWindow.webContents.on('did-finish-load', () => {
    logger.info('main', 'Page loaded successfully')
  })

  // 捕获渲染进程的 console 输出，写入日志文件
  mainWindow.webContents.on('console-message', (_e, level, message) => {
    const levels = ['verbose','info','warning','error']
    logger.info('renderer', `[${levels[level] || level}] ${message}`)
  })
}

// 应用就绪后：去掉菜单栏 → 注册 IPC → 创建窗口
app.whenReady().then(() => {
  Menu.setApplicationMenu(null)  // 移除默认的 File/Edit 等菜单
  registerHandlers()
  createWindow()
})

// 所有窗口关闭时退出应用（macOS 除外，macOS 习惯保持应用运行）
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// macOS 点击 Dock 图标重新创建窗口
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})
