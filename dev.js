const { spawn } = require('child_process')
const http = require('http')
const path = require('path')

const VITE_PORT = 5173

console.log('🚀 启动 Vite 开发服务器...')

const vite = spawn('npx', ['vite'], {
  cwd: __dirname,
  shell: true,
  stdio: 'inherit'
})

function checkVite() {
  return new Promise((resolve) => {
    const req = http.get(`http://localhost:${VITE_PORT}`, (res) => {
      resolve(true)
    })
    req.on('error', () => {
      setTimeout(() => checkVite().then(resolve), 500)
    })
    req.setTimeout(2000, () => {
      req.destroy()
      setTimeout(() => checkVite().then(resolve), 500)
    })
  })
}

checkVite().then(() => {
  console.log('✅ Vite 已就绪，启动 Electron...')
  const electron = spawn('npx', ['electron', '.', '--dev'], {
    cwd: __dirname,
    shell: true,
    stdio: 'inherit'
  })
  electron.on('close', () => {
    vite.kill()
    process.exit()
  })
})

process.on('SIGINT', () => {
  vite.kill()
  process.exit()
})
