/**
 * Excel 账单解析器
 * 
 * 解析账单 Excel 文件，遍历每个 Sheet：
 * 1. 从 A4 单元格提取合同号（格式：合同号码：XXXX 或 合同号：XXXX）
 * 2. 从 A7 单元格提取客户名称（格式：客户名称：XXXX）
 * 3. 如 A7 无客户名称，回退到 A5（格式：付费人名称：XXXX）
 */

const XLSX = require('xlsx')

function parseBill(filePath) {
  const workbook = XLSX.readFile(filePath)
  const results = []

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]

    // 读取 A4 单元格，提取合同号
    const a4Cell = sheet['A4']
    if (!a4Cell) {
      results.push({ sheetName, contractNo: null, customerName: null, error: 'A4单元格为空' })
      continue
    }

    // xlsx 库中，单元格值可能在 .v（原始值）或 .w（格式化后的文本）
    const a4Text = String(a4Cell.v !== undefined ? a4Cell.v : a4Cell.w || '')
    // 正则匹配：合同号+可选的"码"+冒号+合同号内容
    const match = a4Text.match(/合同号(码)?[：:]\s*(.+)/)
    if (!match || !match[2] || !match[2].trim()) {
      results.push({ sheetName, contractNo: null, customerName: null, error: `A4内容无法解析合同号: "${a4Text}"` })
      continue
    }
    const contractNo = match[2].trim()

    // 提取客户名称：优先 A7（客户名称），其次 A5（付费人名称）
    let customerName = null
    const a7Cell = sheet['A7']
    if (a7Cell) {
      const a7Text = String(a7Cell.v !== undefined ? a7Cell.v : a7Cell.w || '')
      const m7 = a7Text.match(/客户名称[：:]\s*(.+)/)
      if (m7) customerName = m7[1].trim()
    }
    if (!customerName) {
      const a5Cell = sheet['A5']
      if (a5Cell) {
        const a5Text = String(a5Cell.v !== undefined ? a5Cell.v : a5Cell.w || '')
        const m5 = a5Text.match(/付费人名称[：:]\s*(.+)/)
        if (m5) customerName = m5[1].trim()
      }
    }

    results.push({ sheetName, contractNo, customerName, error: null })
  }
  return results
}

module.exports = { parseBill }
