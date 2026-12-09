"""OTP generation, protected verifier storage, resend cooldown, attempt limits, and verification."""

from datetime import datetime, timedelta, timezone
from typing import Optional, Tuple
from sqlalchemy.orm import Session

from models.entities import OTPVerification, QRChallenge, User
from security.config import get_settings
from security.tokens import create_otp_verifier, generate_six_digit_otp, verify_otp_verifier
from services.audit_service import record_auth_event
from services.email_service import email_service
from services.qr_service import ensure_utc


def issue_otp_for_challenge(
    db: Session,
    *,
    user: User,
    challenge: QRChallenge,
    ip_address: str,
    user_agent: str,
    is_resend: bool = False,
) -> Tuple[Optional[str], int, Optional[OTPVerification]]:
    """Create a new protected OTP verifier and email the 6-digit OTP to the user."""
    settings = get_settings()
    now = datetime.now(timezone.utc)

    latest_otp = (
        db.query(OTPVerification)
        .filter(OTPVerification.challenge_id == challenge.id)
        .order_by(OTPVerification.created_at.desc())
        .first()
    )

    if is_resend and latest_otp is not None:
        last_sent = ensure_utc(latest_otp.last_sent_at)
        elapsed = (now - last_sent).total_seconds()
        if elapsed < settings.OTP_RESEND_COOLDOWN_SECONDS:
            wait_seconds = max(1, int(settings.OTP_RESEND_COOLDOWN_SECONDS - elapsed))
            return f"Please wait {wait_seconds} seconds before requesting another OTP.", 429, None

        # Mark prior unverified OTP expired by expiring it immediately
        if not latest_otp.is_verified:
            latest_otp.expires_at = now - timedelta(seconds=1)

    otp_code = generate_six_digit_otp()
    verifier = create_otp_verifier(otp_code, challenge.id, user.id)
    expires_at = now + timedelta(seconds=settings.OTP_EXPIRE_SECONDS)

    otp_record = OTPVerification(
        user_id=user.id,
        challenge_id=challenge.id,
        otp_verifier=verifier,
        expires_at=expires_at,
        attempts=0,
        is_verified=False,
        created_at=now,
        last_sent_at=now,
    )
    db.add(otp_record)

    record_auth_event(
        db,
        user_id=user.id,
        email_attempted=user.email,
        event_type="OTP_RESENT" if is_resend else "OTP_ISSUED",
        status="success",
        ip_address=ip_address,
        user_agent=user_agent,
        commit=False,
    )

    try:
        email_service.send_otp_email(
            to_email=user.email,
            user_name=user.full_name,
            otp_code=otp_code,
            expire_seconds=settings.OTP_EXPIRE_SECONDS,
        )
    except Exception:
        db.rollback()
        raise

    db.commit()
    db.refresh(otp_record)
    return None, 200, otp_record


def verify_otp_for_challenge(
    db: Session,
    *,
    user: User,
    challenge: QRChallenge,
    otp_code: str,
    ip_address: str,
    user_agent: str,
) -> Tuple[Optional[str], int]:
    """Validate an OTP against the challenge's latest OTP verifier with attempt and expiry checks."""
    settings = get_settings()
    now = datetime.now(timezone.utc)

    if challenge.status == "consumed":
        record_auth_event(
            db,
            user_id=user.id,
            email_attempted=user.email,
            event_type="OTP_REUSE_BLOCKED",
            status="failure",
            failure_reason="Challenge and OTP already consumed",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "This verification session has already been completed.", 409

    if challenge.status != "verified":
        return "QR verification must be completed before verifying OTP.", 400

    otp_record = (
        db.query(OTPVerification)
        .filter(
            OTPVerification.challenge_id == challenge.id,
            OTPVerification.user_id == user.id,
        )
        .order_by(OTPVerification.created_at.desc())
        .first()
    )

    if not otp_record:
        return "No active OTP verification found. Please request a new OTP.", 404

    if otp_record.is_verified:
        record_auth_event(
            db,
            user_id=user.id,
            email_attempted=user.email,
            event_type="OTP_REUSE_BLOCKED",
            status="failure",
            failure_reason="OTP already used",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "This OTP has already been used.", 409

    if otp_record.attempts >= settings.OTP_MAX_ATTEMPTS:
        record_auth_event(
            db,
            user_id=user.id,
            email_attempted=user.email,
            event_type="OTP_MAX_ATTEMPTS",
            status="failure",
            failure_reason="Maximum OTP attempts exceeded",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "Maximum incorrect OTP attempts exceeded. Please resend a new OTP or start a new login.", 429

    if ensure_utc(otp_record.expires_at) <= now:
        record_auth_event(
            db,
            user_id=user.id,
            email_attempted=user.email,
            event_type="OTP_EXPIRED",
            status="failure",
            failure_reason="OTP expired",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "This OTP has expired. Please request a new OTP.", 410

    if not verify_otp_verifier(otp_code, challenge.id, user.id, otp_record.otp_verifier):
        otp_record.attempts += 1
        remaining = max(0, settings.OTP_MAX_ATTEMPTS - otp_record.attempts)
        db.commit()

        event = "OTP_MAX_ATTEMPTS" if remaining == 0 else "OTP_FAILED"
        reason = "Maximum incorrect OTP attempts reached" if remaining == 0 else f"Incorrect OTP ({remaining} attempts left)"
        record_auth_event(
            db,
            user_id=user.id,
            email_attempted=user.email,
            event_type=event,
            status="failure",
            failure_reason=reason,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        if remaining == 0:
            return "Maximum incorrect OTP attempts exceeded. Please resend a new OTP or restart login.", 429
        return f"Invalid OTP code. {remaining} attempt(s) remaining.", 400

    # Mark OTP verified and challenge consumed atomically
    otp_record.is_verified = True
    challenge.status = "consumed"
    if not user.email_verified:
        user.email_verified = True

    record_auth_event(
        db,
        user_id=user.id,
        email_attempted=user.email,
        event_type="OTP_VERIFIED",
        status="success",
        ip_address=ip_address,
        user_agent=user_agent,
        commit=False,
    )
    db.commit()
    return None, 200
