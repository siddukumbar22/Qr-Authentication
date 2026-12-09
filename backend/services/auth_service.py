"""Core authentication service: registration, credential validation, password reset, and session lifecycle."""

import hmac
from datetime import datetime, timedelta, timezone
from typing import Optional, Tuple
from sqlalchemy.orm import Session

from models.entities import PasswordResetOTP, User, UserSession, new_uuid
from security.config import get_settings
from security.passwords import hash_password, needs_rehash, validate_password_strength, verify_password
from security.tokens import (
    create_otp_verifier,
    generate_opaque_token,
    generate_six_digit_otp,
    hash_session_token,
    hmac_digest,
    sign_pending_transaction,
    verify_otp_verifier,
)
from services.audit_service import record_auth_event
from services.email_service import email_service
from services.qr_service import ensure_utc
from utils.sanitization import normalize_email, sanitize_text, validate_and_normalize_phone


def register_user(
    db: Session,
    *,
    full_name: str,
    email: str,
    mobile_number: str,
    password: str,
    ip_address: str,
    user_agent: str,
) -> Tuple[Optional[str], int, Optional[User]]:
    """Validate, hash password with Argon2id, and persist a new user account."""
    clean_email = normalize_email(email)
    clean_name = sanitize_text(full_name, max_length=120)
    if len(clean_name) < 2:
        return "Full name must be at least 2 characters.", 400, None

    valid_phone, phone_result = validate_and_normalize_phone(mobile_number)
    if not valid_phone:
        return phone_result, 400, None

    strong_pw, pw_error = validate_password_strength(password)
    if not strong_pw:
        return pw_error, 400, None

    existing = db.query(User).filter(User.email == clean_email).first()
    if existing:
        record_auth_event(
            db,
            email_attempted=clean_email,
            event_type="REGISTRATION_FAILED",
            status="failure",
            failure_reason="Email already registered",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "An account with this email address already exists.", 409, None

    user = User(
        full_name=clean_name,
        email=clean_email,
        mobile_number=phone_result,
        password_hash=hash_password(password),
        role="user",
        is_active=True,
        email_verified=False,
    )
    db.add(user)
    db.flush()

    record_auth_event(
        db,
        user_id=user.id,
        email_attempted=clean_email,
        event_type="REGISTRATION_SUCCESS",
        status="success",
        ip_address=ip_address,
        user_agent=user_agent,
        commit=False,
    )
    db.commit()
    db.refresh(user)
    return None, 201, user


def authenticate_credentials(
    db: Session,
    *,
    email: str,
    password: str,
    portal: str,
    ip_address: str,
    user_agent: str,
) -> Tuple[Optional[str], int, Optional[User], Optional[str], Optional[str]]:
    """Verify email/password credentials and return a pending login transaction token (not a session)."""
    settings = get_settings()
    clean_email = normalize_email(email)
    user = db.query(User).filter(User.email == clean_email).first()

    if not user or not verify_password(password, user.password_hash):
        record_auth_event(
            db,
            user_id=user.id if user else None,
            email_attempted=clean_email,
            event_type="LOGIN_FAILED",
            status="failure",
            failure_reason="Invalid email or password",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "Invalid email address or password.", 401, None, None, None

    if not user.is_active:
        record_auth_event(
            db,
            user_id=user.id,
            email_attempted=clean_email,
            event_type="LOGIN_FAILED",
            status="failure",
            failure_reason="Account is deactivated",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "This account has been deactivated. Contact an administrator.", 403, None, None, None

    if portal == "admin" and user.role != "admin":
        record_auth_event(
            db,
            user_id=user.id,
            email_attempted=clean_email,
            event_type="ADMIN_LOGIN_DENIED",
            status="failure",
            failure_reason="Non-admin attempted administrator portal login",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "Administrator privileges are required to access this portal.", 403, None, None, None

    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)

    transaction_id = generate_opaque_token(prefix="tx_", nbytes=24)
    pending_tx_token = sign_pending_transaction(
        {
            "tx_id": transaction_id,
            "user_id": user.id,
            "role": user.role,
            "portal": portal,
        },
        ttl_seconds=settings.PENDING_TX_EXPIRE_SECONDS,
    )

    record_auth_event(
        db,
        user_id=user.id,
        email_attempted=clean_email,
        event_type="CREDENTIALS_VERIFIED",
        status="success",
        ip_address=ip_address,
        user_agent=user_agent,
        commit=False,
    )
    db.commit()
    return None, 200, user, transaction_id, pending_tx_token


def create_authenticated_session(
    db: Session,
    *,
    user: User,
    ip_address: str,
    user_agent: str,
) -> Tuple[UserSession, str, str]:
    """Create a persistent hashed session after full QR + OTP verification."""
    settings = get_settings()
    now = datetime.now(timezone.utc)
    raw_session_token = generate_opaque_token(prefix="sess_", nbytes=32)
    csrf_token = generate_opaque_token(prefix="csrf_", nbytes=24)

    session = UserSession(
        user_id=user.id,
        session_hash=hash_session_token(raw_session_token),
        ip_address=ip_address[:64],
        user_agent=user_agent[:500],
        created_at=now,
        expires_at=now + timedelta(hours=settings.SESSION_EXPIRE_HOURS),
    )
    db.add(session)
    record_auth_event(
        db,
        user_id=user.id,
        email_attempted=user.email,
        event_type="LOGIN_SUCCESS",
        status="success",
        ip_address=ip_address,
        user_agent=user_agent,
        commit=False,
    )
    db.commit()
    db.refresh(session)
    return session, raw_session_token, csrf_token


def revoke_session(
    db: Session,
    *,
    session: UserSession,
    user: User,
    ip_address: str,
    user_agent: str,
) -> None:
    """Revoke an active session on logout."""
    now = datetime.now(timezone.utc)
    session.revoked_at = now
    record_auth_event(
        db,
        user_id=user.id,
        email_attempted=user.email,
        event_type="LOGOUT",
        status="success",
        ip_address=ip_address,
        user_agent=user_agent,
        commit=False,
    )
    db.commit()


def request_password_reset_otp(
    db: Session,
    *,
    email: str,
    portal: str,
    ip_address: str,
    user_agent: str,
) -> Tuple[Optional[str], int, Optional[PasswordResetOTP], Optional[User]]:
    """Validate account and send a 6-digit password reset OTP to the registered email."""
    settings = get_settings()
    now = datetime.now(timezone.utc)
    clean_email = normalize_email(email)
    user = db.query(User).filter(User.email == clean_email).first()

    if not user:
        record_auth_event(
            db,
            email_attempted=clean_email,
            event_type="PASSWORD_RESET_FAILED",
            status="failure",
            failure_reason="Account not found",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "No registered account found with this email address.", 404, None, None

    if not user.is_active:
        record_auth_event(
            db,
            user_id=user.id,
            email_attempted=clean_email,
            event_type="PASSWORD_RESET_FAILED",
            status="failure",
            failure_reason="Account is deactivated",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "This account has been deactivated. Contact an administrator.", 403, None, None

    if portal == "admin" and user.role != "admin":
        record_auth_event(
            db,
            user_id=user.id,
            email_attempted=clean_email,
            event_type="PASSWORD_RESET_FAILED",
            status="failure",
            failure_reason="Non-admin account attempted admin password reset",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "Administrator privileges are required for this portal.", 403, None, None

    latest_reset = (
        db.query(PasswordResetOTP)
        .filter(PasswordResetOTP.user_id == user.id, PasswordResetOTP.is_consumed.is_(False))
        .order_by(PasswordResetOTP.created_at.desc())
        .first()
    )
    if latest_reset is not None:
        elapsed = (now - ensure_utc(latest_reset.last_sent_at)).total_seconds()
        if elapsed < settings.OTP_RESEND_COOLDOWN_SECONDS:
            wait_seconds = max(1, int(settings.OTP_RESEND_COOLDOWN_SECONDS - elapsed))
            return f"Please wait {wait_seconds} seconds before requesting another OTP.", 429, None, None
        (
            db.query(PasswordResetOTP)
            .filter(PasswordResetOTP.user_id == user.id, PasswordResetOTP.is_consumed.is_(False))
            .update({"is_consumed": True, "expires_at": now - timedelta(seconds=1)}, synchronize_session=False)
        )

    reset_id = new_uuid()
    otp_code = generate_six_digit_otp()
    verifier = create_otp_verifier(otp_code, reset_id, user.id)

    reset_record = PasswordResetOTP(
        id=reset_id,
        user_id=user.id,
        otp_verifier=verifier,
        expires_at=now + timedelta(seconds=settings.OTP_EXPIRE_SECONDS),
        attempts=0,
        is_verified=False,
        is_consumed=False,
        created_at=now,
        last_sent_at=now,
    )
    db.add(reset_record)

    record_auth_event(
        db,
        user_id=user.id,
        email_attempted=user.email,
        event_type="PASSWORD_RESET_OTP_ISSUED",
        status="success",
        ip_address=ip_address,
        user_agent=user_agent,
        commit=False,
    )

    try:
        email_service.send_password_reset_email(
            to_email=user.email,
            user_name=user.full_name,
            otp_code=otp_code,
            expire_seconds=settings.OTP_EXPIRE_SECONDS,
        )
    except Exception:
        db.rollback()
        raise

    db.commit()
    db.refresh(reset_record)
    return None, 200, reset_record, user


def resend_password_reset_otp(
    db: Session,
    *,
    reset_id: str,
    ip_address: str,
    user_agent: str,
) -> Tuple[Optional[str], int, Optional[PasswordResetOTP], Optional[User]]:
    """Re-issue a fresh 6-digit password reset OTP for an active reset session."""
    settings = get_settings()
    now = datetime.now(timezone.utc)

    reset_record = db.query(PasswordResetOTP).filter(PasswordResetOTP.id == reset_id).first()
    if not reset_record:
        return "Password reset session not found. Please start again.", 404, None, None
    if reset_record.is_consumed:
        return "This password reset session has already been completed.", 409, None, None
    if reset_record.is_verified:
        return "OTP has already been verified. Please set your new password.", 400, None, None

    user = db.query(User).filter(User.id == reset_record.user_id).first()
    if not user or not user.is_active:
        return "User account is inactive or unavailable.", 403, None, None

    elapsed = (now - ensure_utc(reset_record.last_sent_at)).total_seconds()
    if elapsed < settings.OTP_RESEND_COOLDOWN_SECONDS:
        wait_seconds = max(1, int(settings.OTP_RESEND_COOLDOWN_SECONDS - elapsed))
        return f"Please wait {wait_seconds} seconds before requesting another OTP.", 429, None, None

    otp_code = generate_six_digit_otp()
    reset_record.otp_verifier = create_otp_verifier(otp_code, reset_record.id, user.id)
    reset_record.expires_at = now + timedelta(seconds=settings.OTP_EXPIRE_SECONDS)
    reset_record.attempts = 0
    reset_record.last_sent_at = now

    record_auth_event(
        db,
        user_id=user.id,
        email_attempted=user.email,
        event_type="PASSWORD_RESET_OTP_RESENT",
        status="success",
        ip_address=ip_address,
        user_agent=user_agent,
        commit=False,
    )

    try:
        email_service.send_password_reset_email(
            to_email=user.email,
            user_name=user.full_name,
            otp_code=otp_code,
            expire_seconds=settings.OTP_EXPIRE_SECONDS,
        )
    except Exception:
        db.rollback()
        raise

    db.commit()
    db.refresh(reset_record)
    return None, 200, reset_record, user


def verify_password_reset_otp(
    db: Session,
    *,
    reset_id: str,
    otp_code: str,
    ip_address: str,
    user_agent: str,
) -> Tuple[Optional[str], int, Optional[str]]:
    """Verify the 6-digit password reset OTP and return a single-use reset token."""
    settings = get_settings()
    now = datetime.now(timezone.utc)

    reset_record = db.query(PasswordResetOTP).filter(PasswordResetOTP.id == reset_id).first()
    if not reset_record:
        return "Password reset session not found. Please request a new OTP.", 404, None

    user = db.query(User).filter(User.id == reset_record.user_id).first()
    if not user or not user.is_active:
        return "User account is inactive or unavailable.", 403, None

    if reset_record.is_consumed:
        return "This password reset session has already been completed.", 409, None

    if reset_record.is_verified:
        return "This OTP has already been verified.", 409, None

    if reset_record.attempts >= settings.OTP_MAX_ATTEMPTS:
        record_auth_event(
            db,
            user_id=user.id,
            email_attempted=user.email,
            event_type="PASSWORD_RESET_OTP_MAX_ATTEMPTS",
            status="failure",
            failure_reason="Maximum OTP attempts exceeded",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "Maximum incorrect OTP attempts exceeded. Please resend a new OTP or restart.", 429, None

    if ensure_utc(reset_record.expires_at) <= now:
        record_auth_event(
            db,
            user_id=user.id,
            email_attempted=user.email,
            event_type="PASSWORD_RESET_OTP_EXPIRED",
            status="failure",
            failure_reason="Password reset OTP expired",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "This OTP has expired. Please request a new OTP.", 410, None

    if not verify_otp_verifier(otp_code, reset_record.id, user.id, reset_record.otp_verifier):
        reset_record.attempts += 1
        remaining = max(0, settings.OTP_MAX_ATTEMPTS - reset_record.attempts)
        db.commit()

        event = "PASSWORD_RESET_OTP_MAX_ATTEMPTS" if remaining == 0 else "PASSWORD_RESET_OTP_FAILED"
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
            return "Maximum incorrect OTP attempts exceeded. Please resend a new OTP.", 429, None
        return f"Invalid OTP code. {remaining} attempt(s) remaining.", 400, None

    raw_reset_token = generate_opaque_token(nbytes=32)
    reset_record.reset_token_hash = hmac_digest(raw_reset_token, "password-reset")
    reset_record.is_verified = True
    reset_record.expires_at = now + timedelta(seconds=settings.PENDING_TX_EXPIRE_SECONDS)

    record_auth_event(
        db,
        user_id=user.id,
        email_attempted=user.email,
        event_type="PASSWORD_RESET_OTP_VERIFIED",
        status="success",
        ip_address=ip_address,
        user_agent=user_agent,
        commit=False,
    )
    db.commit()
    return None, 200, raw_reset_token


def complete_password_reset(
    db: Session,
    *,
    reset_id: str,
    reset_token: str,
    new_password: str,
    confirm_password: str,
    ip_address: str,
    user_agent: str,
) -> Tuple[Optional[str], int]:
    """Validate the verified reset token, update the user's password, and revoke active sessions."""
    now = datetime.now(timezone.utc)

    if new_password != confirm_password:
        return "New passwords do not match.", 400

    strong_pw, pw_err = validate_password_strength(new_password)
    if not strong_pw:
        return pw_err, 400

    reset_record = db.query(PasswordResetOTP).filter(PasswordResetOTP.id == reset_id).first()
    if not reset_record:
        return "Password reset session not found.", 404

    user = db.query(User).filter(User.id == reset_record.user_id).first()
    if not user or not user.is_active:
        return "User account is inactive or unavailable.", 403

    if reset_record.is_consumed:
        return "This password reset link/session has already been used.", 409

    if not reset_record.is_verified or not reset_record.reset_token_hash:
        return "Please verify your email OTP before setting a new password.", 400

    if ensure_utc(reset_record.expires_at) <= now:
        return "Password reset session has expired. Please start again.", 410

    candidate_hash = hmac_digest(reset_token, "password-reset")
    if not hmac.compare_digest(candidate_hash, reset_record.reset_token_hash):
        record_auth_event(
            db,
            user_id=user.id,
            email_attempted=user.email,
            event_type="PASSWORD_RESET_FAILED",
            status="failure",
            failure_reason="Invalid reset token",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "Invalid password reset authorization token.", 401

    user.password_hash = hash_password(new_password)
    if not user.email_verified:
        user.email_verified = True
    reset_record.is_consumed = True

    (
        db.query(UserSession)
        .filter(UserSession.user_id == user.id, UserSession.revoked_at.is_(None))
        .update({"revoked_at": now}, synchronize_session=False)
    )

    record_auth_event(
        db,
        user_id=user.id,
        email_attempted=user.email,
        event_type="PASSWORD_RESET_SUCCESS",
        status="success",
        ip_address=ip_address,
        user_agent=user_agent,
        commit=False,
    )
    db.commit()
    return None, 200
