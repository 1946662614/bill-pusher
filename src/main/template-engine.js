function renderTemplate(template, data = {}) {
  const now = new Date()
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
    result = result.split(key).join(value)
  }
  return result
}

module.exports = { renderTemplate }
