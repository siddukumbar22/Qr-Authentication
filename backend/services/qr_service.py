"""QR challenge generation, cryptographic storage, image rendering, and single-use validation."""

import base64
import io
from datetime import datetime, timedelta, timezone
from typing import Optional, Tuple
import qrcode
from qrcode.constants import ERROR_CORRECT_M
from sqlalchemy import update
from sqlalchemy.orm import Session

from models.entities import QRChallenge, User
from security.config import get_settings
from security.tokens import generate_opaque_token, hash_qr_challenge
from services.audit_service import record_auth_event


def ensure_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def render_qr_png_base64(payload: str) -> str:
    """Render an opaque challenge reference as a base64 PNG data URI."""
    qr = qrcode.QRCode(
        version=None,
        error_correction=ERROR_CORRECT_M,
        box_size=8,
        border=3,
    )
    qr.add_data(payload)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0f172a", back_color="#ffffff")
    buffer = io.BytesIO()
    img.save(buffer, format="PNG")
    encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
    return f"data:image/png;base64,{encoded}"


def create_qr_challenge(
    db: Session,
    *,
    user: User,
    transaction_id: str,
    ip_address: str,
    user_agent: str,
) -> Tuple[QRChallenge, str, str]:
    """Supersede prior pending QR challenges for this tx and create a fresh short-lived QR challenge."""
    settings = get_settings()
    now = datetime.now(timezone.utc)

    # Cancel any earlier unverified QR challenges for this login transaction
    db.execute(
        update(QRChallenge)
        .where(
            QRChallenge.transaction_id == transaction_id,
            QRChallenge.user_id == user.id,
            QRChallenge.status == "pending",
        )
        .values(status="cancelled")
    )

    raw_challenge_token = generate_opaque_token(prefix="qra_", nbytes=32)
    challenge_hash = hash_qr_challenge(raw_challenge_token)
    expires_at = now + timedelta(seconds=settings.QR_EXPIRE_SECONDS)

    challenge = QRChallenge(
        user_id=user.id,
        transaction_id=transaction_id,
        challenge_hash=challenge_hash,
        status="pending",
        created_at=now,
        expires_at=expires_at,
    )
    db.add(challenge)
    db.flush()

    record_auth_event(
        db,
        user_id=user.id,
        email_attempted=user.email,
        event_type="QR_GENERATED",
        status="success",
        ip_address=ip_address,
        user_agent=user_agent,
        commit=False,
    )
    db.commit()
    db.refresh(challenge)

    qr_image_base64 = render_qr_png_base64(raw_challenge_token)
    return challenge, qr_image_base64, raw_challenge_token


def validate_and_consume_qr_challenge(
    db: Session,
    *,
    challenge_token: str,
    ip_address: str,
    user_agent: str,
) -> Tuple[Optional[str], int, Optional[QRChallenge]]:
    """Validate an opaque scanned QR challenge token and atomically mark it verified (single-use)."""
    token = challenge_token.strip()
    if not token.startswith("qra_") or len(token) < 24:
        record_auth_event(
            db,
            event_type="QR_SCAN_FAILED",
            status="failure",
            failure_reason="Invalid QR challenge format",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "Invalid QR code. Please scan a valid authentication QR code.", 400, None

    challenge_hash = hash_qr_challenge(token)
    challenge = db.query(QRChallenge).filter(QRChallenge.challenge_hash == challenge_hash).first()

    if not challenge:
        record_auth_event(
            db,
            event_type="QR_SCAN_FAILED",
            status="failure",
            failure_reason="Unknown QR challenge reference",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "Invalid or unrecognized QR challenge.", 404, None

    user = db.query(User).filter(User.id == challenge.user_id).first()
    if not user or not user.is_active:
        record_auth_event(
            db,
            user_id=challenge.user_id,
            event_type="QR_SCAN_FAILED",
            status="failure",
            failure_reason="User account inactive or missing",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "Account is inactive or unavailable.", 403, None

    now = datetime.now(timezone.utc)
    expires_at = ensure_utc(challenge.expires_at)

    if challenge.status in ("verified", "consumed"):
        record_auth_event(
            db,
            user_id=challenge.user_id,
            email_attempted=user.email,
            event_type="QR_REPLAY_BLOCKED",
            status="failure",
            failure_reason="QR challenge already used",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "This QR code has already been used. Please initiate a new login.", 409, None

    if challenge.status == "cancelled":
        record_auth_event(
            db,
            user_id=challenge.user_id,
            email_attempted=user.email,
            event_type="QR_SCAN_FAILED",
            status="failure",
            failure_reason="QR challenge superseded or cancelled",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "This QR code is no longer active. Please scan the latest QR code.", 410, None

    if challenge.status == "expired" or expires_at <= now:
        if challenge.status != "expired":
            challenge.status = "expired"
            db.commit()
        record_auth_event(
            db,
            user_id=challenge.user_id,
            email_attempted=user.email,
            event_type="QR_EXPIRED",
            status="failure",
            failure_reason="QR challenge expired before scan",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "This QR code has expired. Please generate a new QR code on the login screen.", 410, None

    # Atomic single-use transition from pending -> verified to prevent race-condition replay
    res = db.execute(
        update(QRChallenge)
        .where(
            QRChallenge.id == challenge.id,
            QRChallenge.status == "pending",
        )
        .values(status="verified", consumed_at=now)
    )
    if res.rowcount != 1:
        db.rollback()
        record_auth_event(
            db,
            user_id=challenge.user_id,
            email_attempted=user.email,
            event_type="QR_REPLAY_BLOCKED",
            status="failure",
            failure_reason="Concurrent QR replay rejected",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return "This QR code has already been used.", 409, None

    record_auth_event(
        db,
        user_id=user.id,
        email_attempted=user.email,
        event_type="QR_VERIFIED",
        status="success",
        ip_address=ip_address,
        user_agent=user_agent,
        commit=False,
    )
    db.commit()
    db.refresh(challenge)
    return None, 200, challenge
