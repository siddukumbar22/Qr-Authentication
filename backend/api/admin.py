"""Administrator API routes protected by server-side RBAC (require_admin)."""

from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session 

from api.deps import require_admin
from database.session import get_db
from models.entities import User
from schemas.admin import (
    AdminAuthLogsResponse,
    AdminDashboardStats,
    AdminOTPRecordsResponse,
    AdminQRChallengesResponse,
    AdminSecurityMonitoringResponse,
    AdminUserItem,
    AdminUsersResponse,
    AdminUserStatusUpdateRequest,
)
from services.admin_service import (
    get_dashboard_stats,
    get_security_monitoring,
    list_auth_logs_paginated,
    list_otp_records_paginated,
    list_qr_challenges_paginated,
    list_users_paginated,
)
from services.audit_service import record_auth_event
from utils.sanitization import extract_client_ip, extract_user_agent

router = APIRouter(prefix="/api/admin", tags=["Administrator"])


@router.get("/dashboard", response_model=AdminDashboardStats)
def admin_dashboard(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return get_dashboard_stats(db)


@router.get("/users", response_model=AdminUsersResponse)
def admin_list_users(
    search: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=50),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return list_users_paginated(db, search=search, status_filter=status_filter, page=page, page_size=page_size)


@router.put("/users/{user_id}/status", response_model=AdminUserItem)
def admin_update_user_status(
    user_id: str,
    payload: AdminUserStatusUpdateRequest,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    if target.id == admin.id and not payload.is_active:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot deactivate your own admin account.")

    target.is_active = payload.is_active
    record_auth_event(
        db,
        user_id=target.id,
        email_attempted=target.email,
        event_type="ADMIN_USER_ACTIVATED" if payload.is_active else "ADMIN_USER_DEACTIVATED",
        status="success",
        ip_address=extract_client_ip(request),
        user_agent=extract_user_agent(request),
        commit=False,
    )
    db.commit()
    db.refresh(target)

    return AdminUserItem(
        id=target.id,
        full_name=target.full_name,
        email=target.email,
        mobile_number=target.mobile_number,
        role=target.role,
        is_active=target.is_active,
        email_verified=target.email_verified,
        created_at=target.created_at,
    )


@router.get("/logs", response_model=AdminAuthLogsResponse)
def admin_list_logs(
    search: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None),
    event_type: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(15, ge=1, le=100),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return list_auth_logs_paginated(
        db,
        search=search,
        status_filter=status_filter,
        event_type=event_type,
        page=page,
        page_size=page_size,
    )


@router.get("/qr-challenges", response_model=AdminQRChallengesResponse)
def admin_list_qr_challenges(
    status_filter: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(15, ge=1, le=100),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return list_qr_challenges_paginated(
        db,
        status_filter=status_filter,
        search=search,
        page=page,
        page_size=page_size,
    )


@router.get("/otp-records", response_model=AdminOTPRecordsResponse)
def admin_list_otp_records(
    search: Optional[str] = Query(None),
    is_verified: Optional[bool] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(15, ge=1, le=100),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return list_otp_records_paginated(
        db,
        search=search,
        verified_filter=is_verified,
        page=page,
        page_size=page_size,
    )


@router.get("/security-monitoring", response_model=AdminSecurityMonitoringResponse)
def admin_security_monitoring(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return get_security_monitoring(db)
