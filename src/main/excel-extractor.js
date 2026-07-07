/**
 * Excel 附件提取器
 * 
 * 从账单 Excel 中单独复制一个 Sheet，保存为独立的 .xlsx 文件
 * 用于邮件附件发送
 */

const XLSX = require('xlsx')
const path = require('path')

function extractSheet(sourcePath, sheetName, outputDir, outputFileName) {
  const workbook = XLSX.readFile(sourcePath)
  const sheet = workbook.Sheets[sheetName]
  if (!sheet) {
    return { success: false, error: `Sheet "${sheetName}" 不存在` }
  }

  // 创建新工作簿，只包含目标 sheet
  const newWorkbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(newWorkbook, sheet, sheetName)

  // 清理文件名中的 Windows 非法字符
  const safeName = outputFileName.replace(/[<>:"/\\|?*]/g, '_')
  const outputPath = path.join(outputDir, `${safeName}.xlsx`)

  XLSX.writeFile(newWorkbook, outputPath)
  return { success: true, filePath: outputPath }
}

module.exports = { extractSheet }
