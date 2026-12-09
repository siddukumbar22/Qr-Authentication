"""FastAPI dependencies for sessions, pending transactions, CSRF verification, RBAC, and rate limiting."""

import hmac
from datetime import datetime, timezone
from typing import Tuple
from fastapi import Cookie, Depends, Header, HTTPException, Request, status
from sqlalchemy.orm import Session

from database.session import get_db
from models.entities import User, UserSession
from security.config import get_settings
from security.rate_limit import rate_limiter
from security.tokens import hash_session_token, verify_pending_transaction
from services.qr_service import ensure_utc
from utils.sanitization import extract_client_ip


def check_rate_limit(action: str, max_requests: int, window_seconds: int):
    """Dependency factory applying sliding-window rate limits per IP address."""

    def _dependency(request: Request) -> None:
        settings = get_settings()
        if not settings.RATE_LIMIT_ENABLED:
            return
        ip = extract_client_ip(request)
        allowed, retry_after = rate_limiter.check(f"{action}:{ip}", max_requests, window_seconds)
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Too many requests. Please try again in {retry_after} seconds.",
                headers={"Retry-After": str(retry_after)},
            )

    return _dependency


def get_pending_transaction(
    request: Request,
    pending_auth_tx: str | None = Cookie(default=None),
    x_pending_transaction: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> Tuple[User, dict]:
    """Validate the signed pending login transaction from cookie or header."""
    token = pending_auth_tx or x_pending_transaction
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Pending login transaction not found or expired. Please log in again.",
        )

    payload = verify_pending_transaction(token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Pending login transaction is invalid or has expired. Please log in again.",
        )

    user = db.query(User).filter(User.id == payload.get("user_id")).first()
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is inactive or unavailable.",
        )
    return user, payload


def get_current_session_and_user(
    request: Request,
    session_id: str | None = Cookie(default=None),
    csrf_token: str | None = Cookie(default=None),
    x_csrf_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> Tuple[UserSession, User]:
    """Authenticate an HTTP-only session cookie and enforce CSRF header validation on mutations."""
    if not session_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    # Double-submit CSRF protection for state-changing requests
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        if not csrf_token or not x_csrf_token or not hmac.compare_digest(csrf_token, x_csrf_token):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid or missing CSRF token.",
            )

    session_hash = hash_session_token(session_id)
    session = db.query(UserSession).filter(UserSession.session_hash == session_hash).first()
    now = datetime.now(timezone.utc)

    if not session or session.revoked_at is not None or ensure_utc(session.expires_at) <= now:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session is invalid, expired, or has been logged out.",
        )

    user = db.query(User).filter(User.id == session.user_id).first()
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is inactive.",
        )

    return session, user


def get_current_user(ctx: Tuple[UserSession, User] = Depends(get_current_session_and_user)) -> User:
    return ctx[1]


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator access required.",
        )
    return current_user
