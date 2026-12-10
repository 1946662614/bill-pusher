/**
 * SMTP 邮件发送模块（基于 nodemailer）
 * 
 * 使用示例：
 *   const config = { host: 'smtp.qq.com', port: 465, secure: true, user: 'xx@qq.com', pass: '授权码' }
 *   await sendMail(config, { to: 'client@xx.com', subject: '标题', text: '正文', attachments: [...] })
 */

const nodemailer = require('nodemailer')
const logger = require('./logger')

/** 发送单封邮件 */
async function sendMail(smtpConfig, mail) {
  // 创建 SMTP 连接（每次发送新建连接，发完即关）
  const transporter = nodemailer.createTransport({
    host: smtpConfig.host,
    port: Number(smtpConfig.port),
    secure: smtpConfig.secure === true || smtpConfig.secure === 'true', // true = 465端口SSL, false = 587端口STARTTLS
    auth: {
      user: smtpConfig.user,
      pass: smtpConfig.pass
    },
    connectionTimeout: 10000,  // 连接超时 10 秒
    greetingTimeout: 10000,    // 握手超时 10 秒
    socketTimeout: 15000       // 发送超时 15 秒
  })

  try {
    const fromName = smtpConfig.senderName || smtpConfig.user  // 发件人显示名称
    const fromAddress = smtpConfig.user
    logger.info('smtp', `Sending from: "${fromName}" <${fromAddress}> to: ${mail.to}`)
    const info = await transporter.sendMail({
      from: `"${fromName}" <${fromAddress}>`,
      to: mail.to,
      subject: mail.subject,
      text: mail.text || '',
      attachments: mail.attachments || []
    })
    logger.info('smtp', 'Send OK', { messageId: info.messageId, response: info.response, accepted: info.accepted })
    // 返回服务器回执（messageId/250响应/收件人接受列表），便于日志留痕与问题排查
    return { success: true, messageId: info.messageId || '', response: info.response || '', accepted: info.accepted || [], rejected: info.rejected || [] }
  } catch (err) {
    return { success: false, error: err.message }
  } finally {
    transporter.close()  // 确保关闭连接释放资源
  }
}

/** 测试 SMTP 连接是否可用 */
async function testConnection(smtpConfig) {
  const transporter = nodemailer.createTransport({
    host: smtpConfig.host,
    port: Number(smtpConfig.port),
    secure: smtpConfig.secure === true || smtpConfig.secure === 'true',
    auth: { user: smtpConfig.user, pass: smtpConfig.pass },
    connectionTimeout: 10000
  })
  try {
    await transporter.verify()  // verify() 会尝试连接并验证认证信息
    return { success: true }
  } catch (err) {
    return { success: false, error: err.message }
  } finally {
    transporter.close()
  }
}

module.exports = { sendMail, testConnection }
