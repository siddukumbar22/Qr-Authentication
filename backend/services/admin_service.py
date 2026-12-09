"""Administrator service for platform statistics, user management, logs, QR and OTP audits."""

from datetime import datetime, timedelta, timezone
from typing import Optional
from sqlalchemy import desc, func, or_
from sqlalchemy.orm import Session

from models.entities import AuthenticationLog, OTPVerification, QRChallenge, User, UserSession
from schemas.admin import (
    AdminAuthLogItem,
    AdminAuthLogsResponse,
    AdminDashboardStats,
    AdminOTPRecordItem,
    AdminOTPRecordsResponse,
    AdminQRChallengeItem,
    AdminQRChallengesResponse,
    AdminSecurityMonitoringResponse,
    AdminUserItem,
    AdminUsersResponse,
)


def get_dashboard_stats(db: Session) -> AdminDashboardStats:
    now = datetime.now(timezone.utc)
    last_24h = now - timedelta(hours=24)

    total_users = db.query(func.count(User.id)).scalar() or 0
    active_users = db.query(func.count(User.id)).filter(User.is_active.is_(True)).scalar() or 0
    successful_logins = (
        db.query(func.count(AuthenticationLog.id))
        .filter(AuthenticationLog.event_type == "LOGIN_SUCCESS", AuthenticationLog.status == "success")
        .scalar()
        or 0
    )
    failed_attempts = (
        db.query(func.count(AuthenticationLog.id))
        .filter(AuthenticationLog.status == "failure")
        .scalar()
        or 0
    )
    expired_qr = (
        db.query(func.count(QRChallenge.id))
        .filter(
            or_(
                QRChallenge.status == "expired",
                (QRChallenge.status == "pending") & (QRChallenge.expires_at < now),
            )
        )
        .scalar()
        or 0
    )
    active_sessions = (
        db.query(func.count(UserSession.id))
        .filter(UserSession.revoked_at.is_(None), UserSession.expires_at > now)
        .scalar()
        or 0
    )
    recent_alerts = (
        db.query(func.count(AuthenticationLog.id))
        .filter(
            AuthenticationLog.status == "failure",
            AuthenticationLog.created_at >= last_24h,
            AuthenticationLog.event_type.in_(
                ["QR_REPLAY_BLOCKED", "OTP_MAX_ATTEMPTS", "OTP_REUSE_BLOCKED", "ADMIN_LOGIN_DENIED", "LOGIN_FAILED"]
            ),
        )
        .scalar()
        or 0
    )

    return AdminDashboardStats(
        total_registered_users=total_users,
        active_users=active_users,
        successful_logins=successful_logins,
        failed_login_attempts=failed_attempts,
        expired_qr_challenges=expired_qr,
        active_sessions=active_sessions,
        recent_security_alerts=recent_alerts,
    )


def list_users_paginated(
    db: Session,
    *,
    search: Optional[str] = None,
    status_filter: Optional[str] = None,
    page: int = 1,
    page_size: int = 10,
) -> AdminUsersResponse:
    query = db.query(User)
    if search:
        term = f"%{search.strip()}%"
        query = query.filter(or_(User.full_name.ilike(term), User.email.ilike(term), User.mobile_number.ilike(term)))
    if status_filter == "active":
        query = query.filter(User.is_active.is_(True))
    elif status_filter == "inactive":
        query = query.filter(User.is_active.is_(False))

    total = query.count()
    users = query.order_by(desc(User.created_at)).offset((page - 1) * page_size).limit(page_size).all()

    items = []
    for u in users:
        last_login = (
            db.query(func.max(AuthenticationLog.created_at))
            .filter(AuthenticationLog.user_id == u.id, AuthenticationLog.event_type == "LOGIN_SUCCESS")
            .scalar()
        )
        failed_cnt = (
            db.query(func.count(AuthenticationLog.id))
            .filter(AuthenticationLog.user_id == u.id, AuthenticationLog.status == "failure")
            .scalar()
            or 0
        )
        items.append(
            AdminUserItem(
                id=u.id,
                full_name=u.full_name,
                email=u.email,
                mobile_number=u.mobile_number,
                role=u.role,
                is_active=u.is_active,
                email_verified=u.email_verified,
                created_at=u.created_at,
                last_login_at=last_login,
                failed_attempts=failed_cnt,
            )
        )

    return AdminUsersResponse(items=items, total=total, page=page, page_size=page_size)


def list_auth_logs_paginated(
    db: Session,
    *,
    search: Optional[str] = None,
    status_filter: Optional[str] = None,
    event_type: Optional[str] = None,
    page: int = 1,
    page_size: int = 15,
) -> AdminAuthLogsResponse:
    query = db.query(AuthenticationLog)
    if search:
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                AuthenticationLog.email_attempted.ilike(term),
                AuthenticationLog.user_id.ilike(term),
                AuthenticationLog.ip_address.ilike(term),
                AuthenticationLog.failure_reason.ilike(term),
            )
        )
    if status_filter in ("success", "failure"):
        query = query.filter(AuthenticationLog.status == status_filter)
    if event_type:
        query = query.filter(AuthenticationLog.event_type == event_type)

    total = query.count()
    rows = query.order_by(desc(AuthenticationLog.created_at)).offset((page - 1) * page_size).limit(page_size).all()

    user_ids = {r.user_id for r in rows if r.user_id}
    email_map = {}
    if user_ids:
        for uid, email in db.query(User.id, User.email).filter(User.id.in_(user_ids)).all():
            email_map[uid] = email

    items = [
        AdminAuthLogItem(
            id=r.id,
            user_id=r.user_id,
            user_email=email_map.get(r.user_id, r.email_attempted),
            event_type=r.event_type,
            status=r.status,
            failure_reason=r.failure_reason,
            ip_address=r.ip_address,
            user_agent=r.user_agent,
            created_at=r.created_at,
        )
        for r in rows
    ]
    return AdminAuthLogsResponse(items=items, total=total, page=page, page_size=page_size)


def list_qr_challenges_paginated(
    db: Session,
    *,
    status_filter: Optional[str] = None,
    search: Optional[str] = None,
    page: int = 1,
    page_size: int = 15,
) -> AdminQRChallengesResponse:
    query = db.query(QRChallenge, User.email).join(User, QRChallenge.user_id == User.id)
    if status_filter:
        query = query.filter(QRChallenge.status == status_filter)
    if search:
        term = f"%{search.strip()}%"
        query = query.filter(or_(User.email.ilike(term), QRChallenge.id.ilike(term)))

    total = query.count()
    rows = query.order_by(desc(QRChallenge.created_at)).offset((page - 1) * page_size).limit(page_size).all()

    now = datetime.now(timezone.utc)
    items = []
    for ch, user_email in rows:
        effective_status = ch.status
        exp = ch.expires_at if ch.expires_at.tzinfo else ch.expires_at.replace(tzinfo=timezone.utc)
        if effective_status == "pending" and exp <= now:
            effective_status = "expired"
        # Never expose full challenge hash or raw secret; show only short masked prefix
        items.append(
            AdminQRChallengeItem(
                id=ch.id,
                user_id=ch.user_id,
                user_email=user_email,
                challenge_ref_prefix=f"sha256:{ch.challenge_hash[:10]}...",
                status=effective_status,
                created_at=ch.created_at,
                expires_at=ch.expires_at,
                consumed_at=ch.consumed_at,
            )
        )
    return AdminQRChallengesResponse(items=items, total=total, page=page, page_size=page_size)


def list_otp_records_paginated(
    db: Session,
    *,
    search: Optional[str] = None,
    verified_filter: Optional[bool] = None,
    page: int = 1,
    page_size: int = 15,
) -> AdminOTPRecordsResponse:
    query = db.query(OTPVerification, User.email).join(User, OTPVerification.user_id == User.id)
    if search:
        term = f"%{search.strip()}%"
        query = query.filter(or_(User.email.ilike(term), OTPVerification.challenge_id.ilike(term)))
    if verified_filter is not None:
        query = query.filter(OTPVerification.is_verified.is_(verified_filter))

    total = query.count()
    rows = query.order_by(desc(OTPVerification.created_at)).offset((page - 1) * page_size).limit(page_size).all()

    # Never expose raw OTP or otp_verifier secret
    items = [
        AdminOTPRecordItem(
            id=otp.id,
            user_id=otp.user_id,
            user_email=user_email,
            challenge_id=otp.challenge_id,
            attempts=otp.attempts,
            is_verified=otp.is_verified,
            expires_at=otp.expires_at,
            created_at=otp.created_at,
            last_sent_at=otp.last_sent_at,
        )
        for otp, user_email in rows
    ]
    return AdminOTPRecordsResponse(items=items, total=total, page=page, page_size=page_size)


def get_security_monitoring(db: Session) -> AdminSecurityMonitoringResponse:
    stats = get_dashboard_stats(db)
    last_24h = datetime.now(timezone.utc) - timedelta(hours=24)

    ip_rows = (
        db.query(AuthenticationLog.ip_address, func.count(AuthenticationLog.id).label("failures"))
        .filter(AuthenticationLog.status == "failure", AuthenticationLog.created_at >= last_24h)
        .group_by(AuthenticationLog.ip_address)
        .order_by(desc("failures"))
        .limit(8)
        .all()
    )
    suspicious_ips = [{"ip_address": row[0] or "unknown", "failure_count": row[1]} for row in ip_rows]

    recent_logs = list_auth_logs_paginated(db, status_filter="failure", page=1, page_size=10).items
    return AdminSecurityMonitoringResponse(
        stats=stats,
        suspicious_ips=suspicious_ips,
        recent_failures=recent_logs,
    )
