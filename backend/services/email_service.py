"""SMTP email delivery service with an isolated development outbox mode."""

import logging
import smtplib
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid
from pathlib import Path

from security.config import get_settings

logger = logging.getLogger(__name__)


class EmailDeliveryError(Exception):
    """Raised when SMTP email delivery fails."""


def render_otp_email_html(user_name: str, otp_code: str, expire_minutes: int, app_name: str) -> str:
    """Render a professional HTML security email template for OTP delivery."""
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{app_name} - Verification Code</title>
</head>
<body style="margin:0;padding:0;background-color:#070d1b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#e2e8f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#070d1b;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background-color:#0f172a;border:1px solid #1e293b;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#0f172a 0%,#1d4ed8 100%);padding:28px 32px;border-bottom:1px solid #1e293b;">
              <h1 style="margin:0;font-size:20px;font-weight:700;color:#ffffff;letter-spacing:0.3px;">{app_name}</h1>
              <p style="margin:6px 0 0;font-size:13px;color:#bfdbfe;">Dual-Layer QR &amp; OTP Identity Verification</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#cbd5e1;">Hello <strong style="color:#ffffff;">{user_name}</strong>,</p>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#cbd5e1;">
                Your QR authentication challenge has been confirmed. Enter the following six-digit one-time password (OTP) to complete your sign-in:
              </p>
              <div style="background-color:#070d1b;border:1px solid #2563eb;border-radius:12px;padding:20px;text-align:center;margin:0 0 24px;">
                <div style="font-size:12px;text-transform:uppercase;letter-spacing:1.5px;color:#93c5fd;margin-bottom:8px;">One-Time Verification Code</div>
                <div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#ffffff;font-family:'Courier New',monospace;">{otp_code}</div>
              </div>
              <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#94a3b8;">
                <strong style="color:#e2e8f0;">Expiration Notice:</strong> This verification code expires in <strong>{expire_minutes} minutes</strong> and can only be used once.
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
              Sent automatically by {app_name}. Do not reply to this message.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


def render_otp_email_text(user_name: str, otp_code: str, expire_minutes: int, app_name: str) -> str:
    """Render plain-text fallback for the OTP verification email."""
    return (
        f"{app_name} - Verification Code\n\n"
        f"Hello {user_name},\n\n"
        f"Your QR authentication challenge has been confirmed.\n"
        f"Your 6-digit OTP verification code is: {otp_code}\n\n"
        f"Expiration Notice: This code will expire in {expire_minutes} minutes and is single-use.\n\n"
        f"SECURITY WARNING: Do not share this OTP with anyone. "
        f"If you did not initiate this sign-in, change your password immediately.\n"
    )


def render_password_reset_email_html(user_name: str, otp_code: str, expire_minutes: int, app_name: str) -> str:
    """Render an HTML security email template for password reset OTP delivery."""
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{app_name} - Password Reset Code</title>
</head>
<body style="margin:0;padding:0;background-color:#070d1b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#e2e8f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#070d1b;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background-color:#0f172a;border:1px solid #1e293b;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#0f172a 0%,#1d4ed8 100%);padding:28px 32px;border-bottom:1px solid #1e293b;">
              <h1 style="margin:0;font-size:20px;font-weight:700;color:#ffffff;letter-spacing:0.3px;">{app_name}</h1>
              <p style="margin:6px 0 0;font-size:13px;color:#bfdbfe;">Password Reset Verification</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#cbd5e1;">Hello <strong style="color:#ffffff;">{user_name}</strong>,</p>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#cbd5e1;">
                We received a request to reset the password on your account. Enter this six-digit verification code to continue:
              </p>
              <div style="background-color:#070d1b;border:1px solid #2563eb;border-radius:12px;padding:20px;text-align:center;margin:0 0 24px;">
                <div style="font-size:12px;text-transform:uppercase;letter-spacing:1.5px;color:#93c5fd;margin-bottom:8px;">Password Reset OTP</div>
                <div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#ffffff;font-family:'Courier New',monospace;">{otp_code}</div>
              </div>
              <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#94a3b8;">
                <strong style="color:#e2e8f0;">Expiration Notice:</strong> This code expires in <strong>{expire_minutes} minutes</strong> and can only be used once.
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
              Sent automatically by {app_name}. Do not reply to this message.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


def render_password_reset_email_text(user_name: str, otp_code: str, expire_minutes: int, app_name: str) -> str:
    """Render plain-text fallback for password reset OTP email."""
    return (
        f"{app_name} - Password Reset Code\n\n"
        f"Hello {user_name},\n\n"
        f"We received a request to reset your password.\n"
        f"Your 6-digit password reset OTP is: {otp_code}\n\n"
        f"Expiration Notice: This code expires in {expire_minutes} minutes and is single-use.\n\n"
        f"If you did not request a password reset, you can ignore this email.\n"
    )


class EmailService:
    """Delivers OTP emails over SMTP or to an isolated local outbox in dev/test mode."""

    def _deliver_email(self, *, to_email: str, subject: str, html_body: str, text_body: str) -> None:
        settings = get_settings()
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = formataddr((settings.APP_NAME, settings.SMTP_FROM_EMAIL))
        msg["To"] = to_email
        msg["Date"] = formatdate(localtime=True)
        msg["Message-ID"] = make_msgid(domain=settings.SMTP_FROM_EMAIL.split("@")[-1] if "@" in settings.SMTP_FROM_EMAIL else "aegisqr.local")
        msg.set_content(text_body)
        msg.add_alternative(html_body, subtype="html")

        # Production or explicit SMTP configured
        if settings.SMTP_HOST and (not settings.EMAIL_DEV_MODE or settings.is_production):
            self._send_via_smtp(msg)
            return

        # Development / Test mode (strictly disallowed from leaking into production logs)
        if settings.is_production:
            raise RuntimeError("SMTP_HOST must be configured in production for OTP delivery.")

        if settings.APP_ENV.lower() == "test":
            # In automated tests, emails are captured via monkeypatch or skipped safely without stdout OTP logs.
            return

        outbox_dir = Path(__file__).resolve().parents[1] / "dev_outbox"
        outbox_dir.mkdir(parents=True, exist_ok=True)
        latest_html = outbox_dir / "latest_otp_email.html"
        latest_html.write_text(html_body, encoding="utf-8")
        logger.info("EMAIL_DEV_MODE active: rendered OTP email written to %s for %s", latest_html, to_email)

    def send_otp_email(self, *, to_email: str, user_name: str, otp_code: str, expire_seconds: int) -> None:
        settings = get_settings()
        expire_minutes = max(1, expire_seconds // 60)
        subject = f"{settings.APP_NAME} - Your Security Verification Code"
        html_body = render_otp_email_html(user_name, otp_code, expire_minutes, settings.APP_NAME)
        text_body = render_otp_email_text(user_name, otp_code, expire_minutes, settings.APP_NAME)
        self._deliver_email(to_email=to_email, subject=subject, html_body=html_body, text_body=text_body)

    def send_password_reset_email(self, *, to_email: str, user_name: str, otp_code: str, expire_seconds: int) -> None:
        settings = get_settings()
        expire_minutes = max(1, expire_seconds // 60)
        subject = f"{settings.APP_NAME} - Password Reset Verification Code"
        html_body = render_password_reset_email_html(user_name, otp_code, expire_minutes, settings.APP_NAME)
        text_body = render_password_reset_email_text(user_name, otp_code, expire_minutes, settings.APP_NAME)
        self._deliver_email(to_email=to_email, subject=subject, html_body=html_body, text_body=text_body)

    def _send_via_smtp(self, msg: EmailMessage) -> None:
        settings = get_settings()
        connect_host = settings.SMTP_HOST
        password = settings.SMTP_PASSWORD.replace(" ", "") if "gmail.com" in settings.SMTP_HOST.lower() else settings.SMTP_PASSWORD
        try:
            if settings.SMTP_PORT == 465:
                with smtplib.SMTP_SSL(connect_host, settings.SMTP_PORT, timeout=15) as server:
                    if settings.SMTP_USERNAME and password:
                        server.login(settings.SMTP_USERNAME, password)
                    refused = server.send_message(msg)
            else:
                with smtplib.SMTP(connect_host, settings.SMTP_PORT, timeout=15) as server:
                    server.ehlo()
                    if settings.SMTP_USE_TLS:
                        server.starttls()
                        server.ehlo()
                    if settings.SMTP_USERNAME and password:
                        server.login(settings.SMTP_USERNAME, password)
                    refused = server.send_message(msg)
            if refused:
                logger.error("SMTP server refused recipient(s): %s", list(refused.keys()))
                raise EmailDeliveryError("SMTP server refused the recipient email address.")
            logger.info("OTP email accepted by SMTP server %s:%s for %s", settings.SMTP_HOST, settings.SMTP_PORT, msg["To"])
        except smtplib.SMTPAuthenticationError as exc:
            logger.error("SMTP authentication failed for host %s: %s", settings.SMTP_HOST, exc.smtp_code)
            raise EmailDeliveryError("SMTP authentication failed. Verify SMTP_USERNAME and SMTP_PASSWORD.") from exc
        except (smtplib.SMTPException, OSError) as exc:
            logger.error("SMTP delivery failed for host %s:%s (%s)", settings.SMTP_HOST, settings.SMTP_PORT, type(exc).__name__)
            raise EmailDeliveryError("Failed to deliver OTP email via SMTP. Verify SMTP_HOST and SMTP_PORT.") from exc


email_service = EmailService()
