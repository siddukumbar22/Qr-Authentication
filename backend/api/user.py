"""Authenticated user profile, security settings, devices, and login history endpoints."""

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import desc, func
from sqlalchemy.orm import Session

from api.deps import get_current_session_and_user, get_current_user
from database.session import get_db
from models.entities import AuthenticationLog, User, UserSession
from schemas.auth import MessageResponse
from schemas.user import (
    ChangePasswordRequest,
    DeviceSessionItem,
    DeviceSessionListResponse,
    LoginHistoryItem,
    LoginHistoryResponse,
    UserProfileResponse,
    UserProfileUpdateRequest,
)
from security.passwords import hash_password, validate_password_strength, verify_password
from services.audit_service import record_auth_event
from services.qr_service import ensure_utc
from utils.sanitization import extract_client_ip, extract_user_agent, sanitize_text, validate_and_normalize_phone

router = APIRouter(prefix="/api/user", tags=["User"])


@router.get("/profile", response_model=UserProfileResponse)
def get_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    last_login = (
        db.query(func.max(AuthenticationLog.created_at))
        .filter(AuthenticationLog.user_id == current_user.id, AuthenticationLog.event_type == "LOGIN_SUCCESS")
        .scalar()
    )
    successful_logins = (
        db.query(func.count(AuthenticationLog.id))
        .filter(AuthenticationLog.user_id == current_user.id, AuthenticationLog.event_type == "LOGIN_SUCCESS")
        .scalar()
        or 0
    )
    failed_attempts = (
        db.query(func.count(AuthenticationLog.id))
        .filter(
            AuthenticationLog.user_id == current_user.id,
            AuthenticationLog.status == "failure",
            AuthenticationLog.event_type.in_(["LOGIN_FAILED", "OTP_FAILED", "QR_EXPIRED", "QR_REPLAY_BLOCKED"]),
        )
        .scalar()
        or 0
    )
    active_sessions = (
        db.query(func.count(UserSession.id))
        .filter(
            UserSession.user_id == current_user.id,
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > now,
        )
        .scalar()
        or 0
    )

    return UserProfileResponse(
        id=current_user.id,
        full_name=current_user.full_name,
        email=current_user.email,
        mobile_number=current_user.mobile_number,
        role=current_user.role,
        is_active=current_user.is_active,
        email_verified=current_user.email_verified,
        created_at=current_user.created_at,
        last_successful_login=last_login,
        total_login_attempts=successful_logins + failed_attempts,
        successful_logins=successful_logins,
        failed_login_attempts=failed_attempts,
        active_sessions_count=active_sessions,
    )


@router.put("/profile", response_model=UserProfileResponse)
def update_profile(
    payload: UserProfileUpdateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    clean_name = sanitize_text(payload.full_name, max_length=120)
    if len(clean_name) < 2:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Full name must be at least 2 characters.")

    valid_phone, phone_val = validate_and_normalize_phone(payload.mobile_number)
    if not valid_phone:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=phone_val)

    current_user.full_name = clean_name
    current_user.mobile_number = phone_val
    record_auth_event(
        db,
        user_id=current_user.id,
        email_attempted=current_user.email,
        event_type="PROFILE_UPDATED",
        status="success",
        ip_address=extract_client_ip(request),
        user_agent=extract_user_agent(request),
        commit=False,
    )
    db.commit()
    db.refresh(current_user)
    return get_profile(current_user=current_user, db=db)


@router.put("/password", response_model=MessageResponse)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.new_password != payload.confirm_password:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="New passwords do not match.")
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect.")

    strong, err = validate_password_strength(payload.new_password)
    if not strong:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err)

    current_user.password_hash = hash_password(payload.new_password)
    record_auth_event(
        db,
        user_id=current_user.id,
        email_attempted=current_user.email,
        event_type="PASSWORD_CHANGED",
        status="success",
        ip_address=extract_client_ip(request),
        user_agent=extract_user_agent(request),
        commit=False,
    )
    db.commit()
    return MessageResponse(message="Password updated successfully.")


@router.get("/login-history", response_model=LoginHistoryResponse)
def get_login_history(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=50),
    status_filter: str | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(AuthenticationLog).filter(AuthenticationLog.user_id == current_user.id)
    if status_filter in ("success", "failure"):
        query = query.filter(AuthenticationLog.status == status_filter)

    total = query.count()
    rows = query.order_by(desc(AuthenticationLog.created_at)).offset((page - 1) * page_size).limit(page_size).all()

    items = [
        LoginHistoryItem(
            id=r.id,
            event_type=r.event_type,
            status=r.status,
            failure_reason=r.failure_reason,
            ip_address=r.ip_address,
            user_agent=r.user_agent,
            created_at=r.created_at,
        )
        for r in rows
    ]
    return LoginHistoryResponse(items=items, total=total, page=page, page_size=page_size)


@router.get("/devices", response_model=DeviceSessionListResponse)
def get_devices(
    ctx: tuple[UserSession, User] = Depends(get_current_session_and_user),
    db: Session = Depends(get_db),
):
    current_session, current_user = ctx
    now = datetime.now(timezone.utc)
    sessions = (
        db.query(UserSession)
        .filter(UserSession.user_id == current_user.id)
        .order_by(desc(UserSession.created_at))
        .limit(20)
        .all()
    )
    items = [
        DeviceSessionItem(
            id=s.id,
            ip_address=s.ip_address,
            user_agent=s.user_agent,
            created_at=s.created_at,
            expires_at=s.expires_at,
            revoked_at=s.revoked_at,
            is_current=(s.id == current_session.id),
            is_active=(s.revoked_at is None and ensure_utc(s.expires_at) > now),
        )
        for s in sessions
    ]
    return DeviceSessionListResponse(sessions=items)


@router.delete("/devices/{target_session_id}", response_model=MessageResponse)
def revoke_device_session(
    target_session_id: str,
    request: Request,
    ctx: tuple[UserSession, User] = Depends(get_current_session_and_user),
    db: Session = Depends(get_db),
):
    _current_session, current_user = ctx
    target = (
        db.query(UserSession)
        .filter(UserSession.id == target_session_id, UserSession.user_id == current_user.id)
        .first()
    )
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")

    if target.revoked_at is None:
        target.revoked_at = datetime.now(timezone.utc)
        record_auth_event(
            db,
            user_id=current_user.id,
            email_attempted=current_user.email,
            event_type="SESSION_REVOKED",
            status="success",
            ip_address=extract_client_ip(request),
            user_agent=extract_user_agent(request),
            commit=False,
        )
        db.commit()
    return MessageResponse(message="Device session revoked.")
