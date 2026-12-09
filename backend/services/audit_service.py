"""Audit logging service that records authentication events without exposing secrets."""

from typing import Optional
from sqlalchemy.orm import Session

from models.entities import AuthenticationLog


def record_auth_event(
    db: Session,
    *,
    event_type: str,
    status: str,
    user_id: Optional[str] = None,
    email_attempted: Optional[str] = None,
    failure_reason: Optional[str] = None,
    ip_address: Optional[str] = None,
    user_agent: Optional[str] = None,
    commit: bool = True,
) -> AuthenticationLog:
    """Persist an authentication audit log entry without sensitive credentials or secrets."""
    entry = AuthenticationLog(
        user_id=user_id,
        email_attempted=email_attempted.lower()[:255] if email_attempted else None,
        event_type=event_type[:64],
        status=status[:20],
        failure_reason=failure_reason[:500] if failure_reason else None,
        ip_address=ip_address[:64] if ip_address else None,
        user_agent=user_agent[:500] if user_agent else None,
    )
    db.add(entry)
    if commit:
        db.commit()
        db.refresh(entry)
    return entry
