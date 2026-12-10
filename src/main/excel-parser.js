/**
 * Excel 账单解析器（v2）
 *
 * 在原有 A4 合同号、A7/A5 客户名的基础上增加：
 * - 账期识别：账期/账单月份/费用月份/账单期间 等标签，兼容 2026-12 / 202612 / 2026年12月
 * - 金额识别：优先读取“合计/总计/应收金额/账单金额”行；否则按“金额”列汇总明细
 * - 解析规则可通过系统设置调整（合同号单元格、客户名单元格、关键词）
 *
 * 解析失败不会直接丢弃：合同号缺失返回 error；账期/金额缺失返回 warning，供前端人工修正。
 */

const XLSX = require('xlsx')
const path = require('path')

const DEFAULT_RULES = {
  contractCell: 'A4',
  customerCells: ['A7', 'A5'],
  periodKeywords: ['账期', '账单月份', '费用月份'],
  amountKeywords: ['本期合计', '合计', '应收金额', '账单金额', '总计']
}

function cellText(cell) {
  if (!cell) return ''
  if (cell.v !== undefined && cell.v !== null) return String(cell.v)
  return String(cell.w || '')
}

function normalizePeriod(raw) {
  if (!raw) return ''
  const text = String(raw).trim()
  let m = text.match(/(20\d{2})\s*[-/.年]\s*(\d{1,2})/)
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}`
  m = text.match(/(20\d{2})(\d{2})/)
  if (m) {
    const mm = Number(m[2])
    if (mm >= 1 && mm <= 12) return `${m[1]}-${m[2]}`
  }
  return ''
}

function toNumber(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const text = String(value).replace(/[,，¥￥\s]/g, '')
  if (!text) return null
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}

function findContractNo(sheet, rules) {
  const cellAddr = rules.contractCell || 'A4'
  const primary = cellText(sheet[cellAddr])
  const parse = text => {
    const m = String(text || '').match(/合同号(码)?[：:]\s*(.+)/)
    return m && m[2] ? m[2].trim() : ''
  }
  let no = parse(primary)
  if (no) return { contractNo: no, source: cellAddr }

  // 固定单元格失败时，在前 12 行内按标签兜底
  const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1:H20')
  for (let r = 0; r <= Math.min(range.e.r, 11); r++) {
    for (let c = 0; c <= Math.min(range.e.c, 12); c++) {
      const text = cellText(sheet[XLSX.utils.encode_cell({ r, c })])
      const found = parse(text)
      if (found) return { contractNo: found, source: XLSX.utils.encode_cell({ r, c }) }
    }
  }
  return { contractNo: '', source: cellAddr, raw: primary }
}

function findCustomerName(sheet, rules) {
  const cells = rules.customerCells && rules.customerCells.length ? rules.customerCells : DEFAULT_RULES.customerCells
  for (const addr of cells) {
    const text = cellText(sheet[addr])
    if (!text) continue
    const m = text.match(/(客户名称|付费人名称|客户名)[：:]\s*(.+)/)
    if (m && m[2]) return { customerName: m[2].trim(), source: addr }
  }
  const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1:H20')
  for (let r = 0; r <= Math.min(range.e.r, 11); r++) {
    for (let c = 0; c <= Math.min(range.e.c, 12); c++) {
      const text = cellText(sheet[XLSX.utils.encode_cell({ r, c })])
      const m = text.match(/(客户名称|付费人名称|客户名)[：:]\s*(.+)/)
      if (m && m[2]) return { customerName: m[2].trim(), source: XLSX.utils.encode_cell({ r, c }) }
    }
  }
  return { customerName: '', source: '' }
}

function findPeriod(sheet, rules, filePath, sheetName) {
  const keywords = rules.periodKeywords && rules.periodKeywords.length ? rules.periodKeywords : DEFAULT_RULES.periodKeywords
  const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1:H30')
  const maxRow = Math.min(range.e.r, 34)
  const maxCol = Math.min(range.e.c, 20)

  for (let r = 0; r <= maxRow; r++) {
    for (let c = 0; c <= maxCol; c++) {
      const text = cellText(sheet[XLSX.utils.encode_cell({ r, c })])
      if (!text) continue
      const hitKeyword = keywords.some(k => text.includes(k))
      if (!hitKeyword && !/账期|账单月份|费用月份|账单期间|所属期/.test(text)) continue
      // 同一单元格内：账期：2026-12
      let period = normalizePeriod(text)
      if (period) return { period, source: XLSX.utils.encode_cell({ r, c }) }
      // 标签右侧若干单元格内找账期
      for (let cc = c + 1; cc <= Math.min(maxCol, c + 5); cc++) {
        const v = cellText(sheet[XLSX.utils.encode_cell({ r, c: cc })])
        period = normalizePeriod(v)
        if (period) return { period, source: XLSX.utils.encode_cell({ r, c: cc }) }
      }
      // 标签下方一行内找
      const below = cellText(sheet[XLSX.utils.encode_cell({ r: r + 1, c })])
      period = normalizePeriod(below)
      if (period) return { period, source: XLSX.utils.encode_cell({ r: r + 1, c }) }
    }
  }

  // 文件名 / Sheet 名兜底（仅在能明确识别年月时使用）
  const fromName = normalizePeriod(path.basename(filePath || '')) || normalizePeriod(sheetName || '')
  if (fromName) return { period: fromName, source: '文件名/Sheet名' }
  return { period: '', source: '' }
}

function findAmount(sheet, rules) {
  const keywords = rules.amountKeywords && rules.amountKeywords.length ? rules.amountKeywords : DEFAULT_RULES.amountKeywords
  const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1:H50')
  const maxRow = Math.min(range.e.r, 200)
  const maxCol = Math.min(range.e.c, 20)

  // 1) 优先匹配“合计/总计/应收金额”等汇总行
  for (let r = 0; r <= maxRow; r++) {
    for (let c = 0; c <= maxCol; c++) {
      const text = cellText(sheet[XLSX.utils.encode_cell({ r, c })])
      if (!text) continue
      const isTotal = keywords.some(k => text.includes(k)) && /(合计|总计|应收|应付|金额|费用)/.test(text)
      if (!isTotal) continue
      // 汇总行内从右往左取第一个有效数字
      for (let cc = Math.min(maxCol, c + 12); cc >= 0; cc--) {
        const n = toNumber(cellText(sheet[XLSX.utils.encode_cell({ r, c: cc })]))
        if (n !== null) return { amount: n, source: `汇总行 ${XLSX.utils.encode_cell({ r, c: cc })}` }
      }
      // 汇总标签下方一格
      const below = toNumber(cellText(sheet[XLSX.utils.encode_cell({ r: r + 1, c })]))
      if (below !== null) return { amount: below, source: `汇总行下方 ${XLSX.utils.encode_cell({ r: r + 1, c })}` }
    }
  }

  // 2) 没有汇总行：找到“金额”表头列，向下汇总明细数字
  let amountCol = -1
  let headerRow = -1
  for (let r = 0; r <= Math.min(maxRow, 30); r++) {
    for (let c = 0; c <= maxCol; c++) {
      const text = cellText(sheet[XLSX.utils.encode_cell({ r, c })])
      if (/金额|应收|应付/.test(text) && !/合同|账期|客户|费用名称/.test(text)) {
        amountCol = c
        headerRow = r
        break
      }
    }
    if (amountCol >= 0) break
  }
  if (amountCol >= 0) {
    let sum = 0
    let count = 0
    let lastNumericRow = headerRow
    for (let r = headerRow + 1; r <= maxRow; r++) {
      const text = cellText(sheet[XLSX.utils.encode_cell({ r, c: amountCol })])
      const n = toNumber(text)
      if (n !== null) {
        // 跳过汇总行，避免重复累加
        const rowText = cellText(sheet[XLSX.utils.encode_cell({ r, c: 0 })])
        if (/(合计|总计|本期合计)/.test(rowText)) continue
        sum += n
        count += 1
        lastNumericRow = r
      } else if (count > 0 && r > lastNumericRow + 2) {
        break
      }
    }
    if (count > 0) return { amount: Number(sum.toFixed(2)), source: `金额列汇总(${count}项)` }
  }
  return { amount: null, source: '' }
}

/**
 * 解析单个 Excel 文件的全部 Sheet
 * @returns {Array} 每个 Sheet 的解析结果
 */
function parseBillDetailed(filePath, rules = DEFAULT_RULES) {
  const workbook = XLSX.readFile(filePath)
  const results = []
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]
    if (!sheet || !sheet['!ref']) {
      results.push({
        sheetName, contractNo: '', customerName: '', period: '', amount: null,
        filePath, error: '空 Sheet', warnings: ['Sheet 为空']
      })
      continue
    }
    const contract = findContractNo(sheet, rules)
    const customer = findCustomerName(sheet, rules)
    const period = findPeriod(sheet, rules, filePath, sheetName)
    const amount = findAmount(sheet, rules)
    const warnings = []
    if (!contract.contractNo) warnings.push('合同号解析失败')
    if (!customer.customerName) warnings.push('客户名解析失败')
    if (!period.period) warnings.push('账期解析失败，请手工补录')
    if (amount.amount === null) warnings.push('金额解析失败，请手工补录')
    results.push({
      sheetName,
      filePath,
      contractNo: contract.contractNo,
      customerName: customer.customerName,
      period: period.period,
      amount: amount.amount,
      error: contract.contractNo ? '' : (contract.raw ? `A4 内容无法解析合同号: "${contract.raw}"` : 'A4 单元格为空'),
      warnings,
      sources: {
        contract: contract.source,
        customer: customer.source,
        period: period.source,
        amount: amount.source
      }
    })
  }
  return results
}

/** 兼容旧调用：只返回基础字段 */
function parseBill(filePath) {
  return parseBillDetailed(filePath).map(r => ({
    sheetName: r.sheetName,
    contractNo: r.contractNo || null,
    customerName: r.customerName || null,
    error: r.error || null
  }))
}

module.exports = { parseBill, parseBillDetailed, normalizePeriod, DEFAULT_RULES }
