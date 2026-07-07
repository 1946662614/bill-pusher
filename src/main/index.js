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

const { app, BrowserWindow, Menu } = require('electron')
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
    width: 1200,
    height: 800,
    title: '账单推送系统',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), // 预加载脚本，暴露安全的 IPC 接口
      contextIsolation: true,  // 开启上下文隔离，防止渲染进程直接访问 Node.js
      nodeIntegration: false   // 关闭 Node 集成，提高安全性
    }
  })

  // 初始化 SQLite 数据库（首次调用会自动创建表和数据库文件）
  logger.info('main', 'Initializing database')
  getDb()

  const devUrl = 'http://localhost:5173'                      // Vite 开发服务器地址
  const prodPath = path.join(__dirname, '../../dist/renderer/index.html') // 生产构建文件

  if (isDev) {
    // 开发模式：连接 Vite 热更新服务器，打开 DevTools 方便调试
    logger.info('main', 'Loading dev URL: ' + devUrl)
    mainWindow.loadURL(devUrl)
    mainWindow.webContents.openDevTools()
  } else {
    // 生产模式：加载打包后的静态文件，不打开控制台
    logger.info('main', 'Loading prod file: ' + prodPath)
    mainWindow.loadFile(prodPath)
  }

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
