/**
 * SMTP 邮件发送模块（基于 nodemailer）
 * 
 * 使用示例：
 *   const config = { host: 'smtp.qq.com', port: 465, secure: true, user: 'xx@qq.com', pass: '授权码' }
 *   await sendMail(config, { to: 'client@xx.com', subject: '标题', text: '正文', attachments: [...] })
 */

const nodemailer = require('nodemailer')
const logger = require('./logger')

// 连接类错误允许自动重试一次（SMTP 服务器短时间拒绝新连接时很常见）
const RETRYABLE = /timeout|ETIMEDOUT|ECONN|ESOCKET|EPIPE|EAI_AGAIN|421/i

/**
 * 创建可复用的发件器。
 * 批量发送时复用同一个连接池（单连接顺序发送），避免每封邮件新建连接
 * 被 SMTP 服务器限流（表现为第二封开始 Connection timeout）。
 */
function createSender(smtpConfig) {
  const transporter = nodemailer.createTransport({
    host: smtpConfig.host,
    port: Number(smtpConfig.port),
    secure: smtpConfig.secure === true || smtpConfig.secure === 'true',
    auth: {
      user: smtpConfig.user,
      pass: smtpConfig.pass
    },
    pool: true,              // 复用连接
    maxConnections: 1,       // 单连接顺序发送，对服务器更友好
    maxMessages: 100,
    connectionTimeout: 20000,
    greetingTimeout: 20000,
    socketTimeout: 60000
  })

  const fromName = smtpConfig.senderName || smtpConfig.user
  const fromAddress = smtpConfig.user

  async function sendOnce(mail) {
    logger.info('smtp', `Sending from: "${fromName}" <${fromAddress}> to: ${mail.to}`)
    const info = await transporter.sendMail({
      from: `"${fromName}" <${fromAddress}>`,
      to: mail.to,
      subject: mail.subject,
      text: mail.text || '',
      attachments: mail.attachments || []
    })
    logger.info('smtp', 'Send OK', { messageId: info.messageId, response: info.response, accepted: info.accepted })
    return { success: true, messageId: info.messageId || '', response: info.response || '', accepted: info.accepted || [], rejected: info.rejected || [] }
  }

  return {
    async send(mail) {
      // 连接类错误最多重试 2 次（5s/10s 退避），应对 SMTP 服务器短时限流
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          return await sendOnce(mail)
        } catch (err) {
          const msg = err.message || ''
          // 535 认证失败在 189 等邮箱上可能是上一个会话未及时释放导致的瞬时冲突，短退避后重试
          const authIssue = /535|authentication failed/i.test(msg)
          const retryable = RETRYABLE.test(msg) || authIssue
          if (!retryable || attempt === 3) {
            return { success: false, error: msg }
          }
          const wait = authIssue ? attempt * 2000 : attempt * 5000
          logger.warn('smtp', `发送失败，${wait / 1000}秒后重试(${attempt}/2)`, { error: msg, to: mail.to })
          await new Promise(resolve => setTimeout(resolve, wait))
        }
      }
    },
    close() {
      try { transporter.close() } catch (_) {}
    }
  }
}

/** 发送单封邮件（内部创建并关闭连接，含一次自动重试） */
async function sendMail(smtpConfig, mail) {
  const sender = createSender(smtpConfig)
  try {
    return await sender.send(mail)
  } finally {
    sender.close()
  }
}

/** 测试 SMTP 连接是否可用（连接类错误自动重试） */
async function testConnection(smtpConfig) {
  let lastError = ''
  for (let attempt = 1; attempt <= 3; attempt++) {
    const transporter = nodemailer.createTransport({
      host: smtpConfig.host,
      port: Number(smtpConfig.port),
      secure: smtpConfig.secure === true || smtpConfig.secure === 'true',
      auth: { user: smtpConfig.user, pass: smtpConfig.pass },
      connectionTimeout: 20000,
      greetingTimeout: 20000,
      socketTimeout: 30000
    })
    try {
      await transporter.verify()
      return { success: true }
    } catch (err) {
      lastError = err.message
      logger.warn('smtp', `连接测试失败(${attempt}/3)`, { error: err.message })
      const authIssue = /535|authentication failed/i.test(err.message || '')
      if ((!RETRYABLE.test(err.message || '') && !authIssue) || attempt === 3) break
      await new Promise(resolve => setTimeout(resolve, authIssue ? 2000 : attempt * 5000))
    } finally {
      try { transporter.close() } catch (_) {}
    }
  }
  return { success: false, error: lastError }
}

module.exports = { sendMail, createSender, testConnection }
