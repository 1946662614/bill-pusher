const nodemailer = require('nodemailer')

async function sendMail(smtpConfig, mail) {
  const transporter = nodemailer.createTransport({
    host: smtpConfig.host,
    port: Number(smtpConfig.port),
    secure: smtpConfig.secure === true || smtpConfig.secure === 'true',
    auth: {
      user: smtpConfig.user,
      pass: smtpConfig.pass
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000
  })

  try {
    const fromName = smtpConfig.senderName || smtpConfig.user
    await transporter.sendMail({
      from: `"${fromName}" <${smtpConfig.user}>`,
      to: mail.to,
      subject: mail.subject,
      text: mail.text || '',
      attachments: mail.attachments || []
    })
    return { success: true }
  } catch (err) {
    return { success: false, error: err.message }
  } finally {
    transporter.close()
  }
}

async function testConnection(smtpConfig) {
  const transporter = nodemailer.createTransport({
    host: smtpConfig.host,
    port: Number(smtpConfig.port),
    secure: smtpConfig.secure === true || smtpConfig.secure === 'true',
    auth: {
      user: smtpConfig.user,
      pass: smtpConfig.pass
    },
    connectionTimeout: 10000
  })
  try {
    await transporter.verify()
    return { success: true }
  } catch (err) {
    return { success: false, error: err.message }
  } finally {
    transporter.close()
  }
}

module.exports = { sendMail, testConnection }
