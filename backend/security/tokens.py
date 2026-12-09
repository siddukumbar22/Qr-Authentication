"""Cryptographically secure token generation, HMAC hashing, and signed transaction tokens."""

import hashlib
import hmac
import json
import base64
import secrets
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from security.config import get_settings


def generate_opaque_token(prefix: str = "", nbytes: int = 32) -> str:
    """Generate a cryptographically random URL-safe token."""
    raw = secrets.token_urlsafe(nbytes)
    return f"{prefix}{raw}" if prefix else raw


def generate_six_digit_otp() -> str:
    """Generate a cryptographically secure 6-digit numeric OTP using Python secrets."""
    return f"{secrets.randbelow(1_000_000):06d}"


def hmac_digest(value: str, purpose: str) -> str:
    """Compute a domain-separated HMAC-SHA256 hex digest using the server secret."""
    settings = get_settings()
    key = settings.SECRET_KEY.encode("utf-8")
    msg = f"{purpose}:{value}".encode("utf-8")
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def hash_qr_challenge(challenge_token: str) -> str:
    """Hash a QR challenge token before storing or querying in the database."""
    return hmac_digest(challenge_token, "qr-challenge")


def hash_session_token(session_token: str) -> str:
    """Hash a session token before storing or querying in the database."""
    return hmac_digest(session_token, "user-session")


def create_otp_verifier(otp_code: str, challenge_id: str, user_id: str) -> str:
    """Create a salted/bound HMAC verifier for an OTP without storing raw OTP."""
    salt = secrets.token_hex(16)
    digest = hmac_digest(f"{salt}:{user_id}:{challenge_id}:{otp_code}", "otp-verifier")
    return f"{salt}${digest}"


def verify_otp_verifier(otp_code: str, challenge_id: str, user_id: str, stored_verifier: str) -> bool:
    """Constant-time verification of an OTP code against its stored verifier."""
    if "$" not in stored_verifier:
        return False
    salt, expected_digest = stored_verifier.split("$", 1)
    candidate_digest = hmac_digest(f"{salt}:{user_id}:{challenge_id}:{otp_code}", "otp-verifier")
    return hmac.compare_digest(candidate_digest, expected_digest)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def sign_pending_transaction(payload: Dict[str, Any], ttl_seconds: int) -> str:
    """Create a tamper-evident signed token for a pending multi-step login transaction."""
    exp = int(datetime.now(timezone.utc).timestamp()) + ttl_seconds
    body = {**payload, "exp": exp}
    body_b64 = _b64url_encode(json.dumps(body, separators=(",", ":"), sort_keys=True).encode("utf-8"))
    sig = hmac_digest(body_b64, "pending-tx")
    return f"{body_b64}.{sig}"


def verify_pending_transaction(token: str) -> Optional[Dict[str, Any]]:
    """Verify signature and expiration of a pending login transaction token."""
    if not token or "." not in token:
        return None
    body_b64, sig = token.split(".", 1)
    expected_sig = hmac_digest(body_b64, "pending-tx")
    if not hmac.compare_digest(sig, expected_sig):
        return None
    try:
        payload = json.loads(_b64url_decode(body_b64).decode("utf-8"))
    except Exception:
        return None
    now_ts = int(datetime.now(timezone.utc).timestamp())
    if int(payload.get("exp", 0)) < now_ts:
        return None
    return payload
