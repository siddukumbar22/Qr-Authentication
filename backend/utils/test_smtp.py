"""CLI helper to verify SMTP configuration by sending a test OTP email."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from security.config import get_settings
from services.email_service import EmailDeliveryError, email_service


def main() -> None:
    if len(sys.argv) < 2:
        print("Usage: python -m utils.test_smtp <recipient-email>")
        sys.exit(1)

    recipient = sys.argv[1].strip()
    settings = get_settings()

    if not settings.SMTP_HOST or settings.EMAIL_DEV_MODE:
        print(
            "SMTP live delivery is not enabled yet.\n"
            "Set SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM_EMAIL, and EMAIL_DEV_MODE=false in backend/.env."
        )
        sys.exit(1)

    try:
        email_service.send_otp_email(
            to_email=recipient,
            user_name="SMTP Test User",
            otp_code="123456",
            expire_seconds=settings.OTP_EXPIRE_SECONDS,
        )
        print(f"Success: test OTP email delivered to {recipient} via {settings.SMTP_HOST}:{settings.SMTP_PORT}.")
    except EmailDeliveryError as exc:
        print(f"Error: {exc}")
        sys.exit(1)


if __name__ == "__main__":
    main()
