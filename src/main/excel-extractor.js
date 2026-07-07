const XLSX = require('xlsx')
const path = require('path')

function extractSheet(sourcePath, sheetName, outputDir, outputFileName) {
  const workbook = XLSX.readFile(sourcePath)
  const sheet = workbook.Sheets[sheetName]
  if (!sheet) {
    return { success: false, error: `Sheet "${sheetName}" 不存在` }
  }

  const newWorkbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(newWorkbook, sheet, sheetName)

  const safeName = outputFileName.replace(/[<>:"/\\|?*]/g, '_')
  const outputPath = path.join(outputDir, `${safeName}.xlsx`)

  XLSX.writeFile(newWorkbook, outputPath)
  return { success: true, filePath: outputPath }
}

module.exports = { extractSheet }
