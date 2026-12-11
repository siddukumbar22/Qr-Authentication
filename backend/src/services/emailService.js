import fs from 'node:fs/promises';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { BACKEND_DIR, getSettings } from '../config/env.js';

export class EmailDeliveryError extends Error {
  constructor(message) {
    super(message);
    this.name = 'EmailDeliveryError';
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderOtpEmailHtml(userName, otpCode, expireMinutes, appName) {
  const safeName = escapeHtml(userName);
  const safeApp = escapeHtml(appName);
  const safeOtp = escapeHtml(otpCode);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeApp} - Verification Code</title>
</head>
<body style="margin:0;padding:0;background-color:#070d1b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#e2e8f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#070d1b;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background-color:#0f172a;border:1px solid #1e293b;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#0f172a 0%,#1d4ed8 100%);padding:28px 32px;border-bottom:1px solid #1e293b;">
              <h1 style="margin:0;font-size:20px;font-weight:700;color:#ffffff;letter-spacing:0.3px;">${safeApp}</h1>
              <p style="margin:6px 0 0;font-size:13px;color:#bfdbfe;">Dual-Layer QR &amp; OTP Identity Verification</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#cbd5e1;">Hello <strong style="color:#ffffff;">${safeName}</strong>,</p>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#cbd5e1;">
                Your QR authentication challenge has been confirmed. Enter the following six-digit one-time password (OTP) to complete your sign-in:
              </p>
              <div style="background-color:#070d1b;border:1px solid #2563eb;border-radius:12px;padding:20px;text-align:center;margin:0 0 24px;">
                <div style="font-size:12px;text-transform:uppercase;letter-spacing:1.5px;color:#93c5fd;margin-bottom:8px;">One-Time Verification Code</div>
                <div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#ffffff;font-family:'Courier New',monospace;">${safeOtp}</div>
              </div>
              <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#94a3b8;">
                <strong style="color:#e2e8f0;">Expiration Notice:</strong> This verification code expires in <strong>${expireMinutes} minutes</strong> and can only be used once.
              </p>
              <div style="background-color:rgba(239,68,68,0.1);border-left:4px solid #ef4444;border-radius:6px;padding:14px 16px;margin:20px 0 0;">
                <p style="margin:0;font-size:13px;line-height:1.5;color:#fecaca;">
                  <strong>Security Warning:</strong> Do not share this OTP with anyone, including support staff. If you did not initiate this login and scan the QR challenge, secure your account immediately by changing your password.
                </p>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px;background-color:#090f1e;border-top:1px solid #1e293b;font-size:12px;color:#64748b;text-align:center;">
              Sent automatically by ${safeApp}. Do not reply to this message.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderOtpEmailText(userName, otpCode, expireMinutes, appName) {
  return (
    `${appName} - Verification Code\n\n` +
    `Hello ${userName},\n\n` +
    `Your QR authentication challenge has been confirmed.\n` +
    `Your 6-digit OTP verification code is: ${otpCode}\n\n` +
    `Expiration Notice: This code will expire in ${expireMinutes} minutes and is single-use.\n\n` +
    `SECURITY WARNING: Do not share this OTP with anyone. ` +
    `If you did not initiate this sign-in, change your password immediately.\n`
  );
}

export function renderPasswordResetEmailHtml(userName, otpCode, expireMinutes, appName) {
  const safeName = escapeHtml(userName);
  const safeApp = escapeHtml(appName);
  const safeOtp = escapeHtml(otpCode);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeApp} - Password Reset Code</title>
</head>
<body style="margin:0;padding:0;background-color:#070d1b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#e2e8f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#070d1b;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background-color:#0f172a;border:1px solid #1e293b;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#0f172a 0%,#1d4ed8 100%);padding:28px 32px;border-bottom:1px solid #1e293b;">
              <h1 style="margin:0;font-size:20px;font-weight:700;color:#ffffff;letter-spacing:0.3px;">${safeApp}</h1>
              <p style="margin:6px 0 0;font-size:13px;color:#bfdbfe;">Password Reset Verification</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#cbd5e1;">Hello <strong style="color:#ffffff;">${safeName}</strong>,</p>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#cbd5e1;">
                We received a request to reset the password on your account. Enter this six-digit verification code to continue:
              </p>
              <div style="background-color:#070d1b;border:1px solid #2563eb;border-radius:12px;padding:20px;text-align:center;margin:0 0 24px;">
                <div style="font-size:12px;text-transform:uppercase;letter-spacing:1.5px;color:#93c5fd;margin-bottom:8px;">Password Reset OTP</div>
                <div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#ffffff;font-family:'Courier New',monospace;">${safeOtp}</div>
              </div>
              <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#94a3b8;">
                <strong style="color:#e2e8f0;">Expiration Notice:</strong> This code expires in <strong>${expireMinutes} minutes</strong> and can only be used once.
              </p>
              <div style="background-color:rgba(239,68,68,0.1);border-left:4px solid #ef4444;border-radius:6px;padding:14px 16px;margin:20px 0 0;">
                <p style="margin:0;font-size:13px;line-height:1.5;color:#fecaca;">
                  <strong>Security Notice:</strong> If you did not request a password reset, you can safely ignore this email and your password will remain unchanged.
                </p>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px;background-color:#090f1e;border-top:1px solid #1e293b;font-size:12px;color:#64748b;text-align:center;">
              Sent automatically by ${safeApp}. Do not reply to this message.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderPasswordResetEmailText(userName, otpCode, expireMinutes, appName) {
  return (
    `${appName} - Password Reset Code\n\n` +
    `Hello ${userName},\n\n` +
    `We received a request to reset your password.\n` +
    `Your 6-digit password reset OTP is: ${otpCode}\n\n` +
    `Expiration Notice: This code expires in ${expireMinutes} minutes and is single-use.\n\n` +
    `If you did not request a password reset, you can ignore this email.\n`
  );
}

async function sendViaSmtp({ toEmail, subject, htmlBody, textBody }) {
  const settings = getSettings();
  const password = settings.SMTP_HOST.toLowerCase().includes('gmail.com')
    ? settings.SMTP_PASSWORD.replace(/\s+/g, '')
    : settings.SMTP_PASSWORD;

  const transporter = nodemailer.createTransport({
    host: settings.SMTP_HOST,
    port: settings.SMTP_PORT,
    secure: settings.SMTP_PORT === 465,
    requireTLS: settings.SMTP_PORT !== 465 && settings.SMTP_USE_TLS,
    auth:
      settings.SMTP_USERNAME && password
        ? { user: settings.SMTP_USERNAME, pass: password }
        : undefined,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 15000,
  });

  try {
    const info = await transporter.sendMail({
      from: `"${settings.APP_NAME}" <${settings.SMTP_FROM_EMAIL}>`,
      to: toEmail,
      subject,
      text: textBody,
      html: htmlBody,
    });

    if (Array.isArray(info.rejected) && info.rejected.length > 0) {
      throw new EmailDeliveryError('SMTP server refused the recipient email address.');
    }
  } catch (err) {
    if (err instanceof EmailDeliveryError) throw err;
    if (err?.code === 'EAUTH' || err?.responseCode === 535) {
      throw new EmailDeliveryError('SMTP authentication failed. Verify SMTP_USERNAME and SMTP_PASSWORD.');
    }
    throw new EmailDeliveryError('Failed to deliver OTP email via SMTP. Verify SMTP_HOST and SMTP_PORT.');
  }
}

async function deliverEmail({ toEmail, subject, htmlBody, textBody }) {
  const settings = getSettings();

  if (settings.SMTP_HOST && (!settings.EMAIL_DEV_MODE || settings.isProduction)) {
    await sendViaSmtp({ toEmail, subject, htmlBody, textBody });
    return;
  }

  if (settings.isProduction) {
    throw new Error('SMTP_HOST must be configured in production for OTP delivery.');
  }

  if (settings.APP_ENV.toLowerCase() === 'test') {
    return;
  }

  const outboxDir = path.join(BACKEND_DIR, 'dev_outbox');
  await fs.mkdir(outboxDir, { recursive: true });
  const latestHtml = path.join(outboxDir, 'latest_otp_email.html');
  await fs.writeFile(latestHtml, htmlBody, 'utf8');
  console.info(`[EMAIL_DEV_MODE] Rendered OTP email written to ${latestHtml} for ${toEmail}`);
}

export const emailService = {
  async sendOtpEmail({ toEmail, userName, otpCode, expireSeconds }) {
    const settings = getSettings();
    const expireMinutes = Math.max(1, Math.floor(expireSeconds / 60));
    const subject = `${settings.APP_NAME} - Your Security Verification Code`;
    const htmlBody = renderOtpEmailHtml(userName, otpCode, expireMinutes, settings.APP_NAME);
    const textBody = renderOtpEmailText(userName, otpCode, expireMinutes, settings.APP_NAME);
    await deliverEmail({ toEmail, subject, htmlBody, textBody });
  },

  async sendPasswordResetEmail({ toEmail, userName, otpCode, expireSeconds }) {
    const settings = getSettings();
    const expireMinutes = Math.max(1, Math.floor(expireSeconds / 60));
    const subject = `${settings.APP_NAME} - Password Reset Verification Code`;
    const htmlBody = renderPasswordResetEmailHtml(userName, otpCode, expireMinutes, settings.APP_NAME);
    const textBody = renderPasswordResetEmailText(userName, otpCode, expireMinutes, settings.APP_NAME);
    await deliverEmail({ toEmail, subject, htmlBody, textBody });
  },
};
