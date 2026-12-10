/**
 * Excel 附件提取器
 * 
 * 从账单 Excel 中单独复制一个 Sheet，保存为独立的 .xlsx 文件
 * 用于邮件附件发送
 */

const XLSX = require('xlsx')
const path = require('path')
const fs = require('fs')

function extractSheet(sourcePath, sheetName, outputDir, outputFileName) {
  const workbook = XLSX.readFile(sourcePath)
  const sheet = workbook.Sheets[sheetName]
  if (!sheet) {
    return { success: false, error: `Sheet "${sheetName}" 不存在` }
  }

  // 创建新工作簿，只包含目标 sheet
  const newWorkbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(newWorkbook, sheet, sheetName)

  // 清理文件名中的 Windows 非法字符；去掉已有的 .xlsx 后缀避免出现双扩展名
  const baseName = String(outputFileName || sheetName).replace(/\.xlsx$/i, '')
  const safeName = baseName.replace(/[<>:"/\\|?*]/g, '_')
  // 同一临时目录内重名时追加序号：合并发送/重发时若模板未包含 {合同号}，
  // 多个附件会渲染出相同文件名，直接写入会互相覆盖导致只发出最后一个附件
  let fileName = `${safeName}.xlsx`
  let outputPath = path.join(outputDir, fileName)
  let seq = 2
  while (fs.existsSync(outputPath)) {
    fileName = `${safeName} (${seq}).xlsx`
    outputPath = path.join(outputDir, fileName)
    seq++
  }

  XLSX.writeFile(newWorkbook, outputPath)
  return { success: true, filePath: outputPath, fileName }
}

module.exports = { extractSheet }
