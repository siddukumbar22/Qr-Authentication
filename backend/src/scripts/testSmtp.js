import { getSettings } from '../config/env.js';
import { EmailDeliveryError, emailService } from '../services/emailService.js';

async function main() {
  const recipientArg = process.argv[2];
  if (!recipientArg) {
    console.error('Usage: npm run test:smtp -- <recipient-email>');
    process.exit(1);
  }

  const recipient = recipientArg.trim();
  const settings = getSettings();

  if (!settings.SMTP_HOST || settings.EMAIL_DEV_MODE) {
    console.error(
      'SMTP live delivery is not enabled yet.\n' +
        'Set SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM_EMAIL, and EMAIL_DEV_MODE=false in backend/.env.',
    );
    process.exit(1);
  }

  try {
    await emailService.sendOtpEmail({
      toEmail: recipient,
      userName: 'SMTP Test User',
      otpCode: '123456',
      expireSeconds: settings.OTP_EXPIRE_SECONDS,
    });
    console.info(
      `Success: test OTP email delivered to ${recipient} via ${settings.SMTP_HOST}:${settings.SMTP_PORT}.`,
    );
  } catch (err) {
    if (err instanceof EmailDeliveryError) {
      console.error(`Error: ${err.message}`);
    } else {
      console.error('Error:', err);
    }
    process.exit(1);
  }
}

main();
