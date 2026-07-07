/**
 * 邮件模板引擎
 * 
 * 把模板中的占位符替换为实际值：
 * {合同号} {客户名} {账期} {年} {月} {日} {当前时间}
 */

function renderTemplate(template, data = {}) {
  const now = new Date()
  // 可用的占位符变量映射
  const replacements = {
    '{合同号}': data.contractNo || '',
    '{客户名}': data.customerName || '',
    '{账期}': data.billingPeriod || '',
    '{年}': String(now.getFullYear()),
    '{月}': String(now.getMonth() + 1).padStart(2, '0'),
    '{日}': String(now.getDate()).padStart(2, '0'),
    '{当前时间}': now.toLocaleString('zh-CN')
  }
  let result = template
  for (const [key, value] of Object.entries(replacements)) {
    result = result.split(key).join(value)  // 兼容低版本 Node，不用 replaceAll
  }
  return result
}

module.exports = { renderTemplate }
