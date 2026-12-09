"""Pydantic schemas for administrator dashboard, user management, and audit views."""

from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel


class AdminDashboardStats(BaseModel):
    total_registered_users: int
    active_users: int
    successful_logins: int
    failed_login_attempts: int
    expired_qr_challenges: int
    active_sessions: int
    recent_security_alerts: int


class AdminUserItem(BaseModel):
    id: str
    full_name: str
    email: str
    mobile_number: str
    role: str
    is_active: bool
    email_verified: bool
    created_at: datetime
    last_login_at: Optional[datetime] = None
    failed_attempts: int = 0


class AdminUsersResponse(BaseModel):
    items: List[AdminUserItem]
    total: int
    page: int
    page_size: int


class AdminUserStatusUpdateRequest(BaseModel):
    is_active: bool


class AdminAuthLogItem(BaseModel):
    id: str
    user_id: Optional[str] = None
    user_email: Optional[str] = None
    event_type: str
    status: str
    failure_reason: Optional[str] = None
    ip_address: Optional[str] = None
    user_agent: Optional[str] = None
    created_at: datetime


class AdminAuthLogsResponse(BaseModel):
    items: List[AdminAuthLogItem]
    total: int
    page: int
    page_size: int


class AdminQRChallengeItem(BaseModel):
    id: str
    user_id: str
    user_email: str
    challenge_ref_prefix: str
    status: str
    created_at: datetime
    expires_at: datetime
    consumed_at: Optional[datetime] = None


class AdminQRChallengesResponse(BaseModel):
    items: List[AdminQRChallengeItem]
    total: int
    page: int
    page_size: int


class AdminOTPRecordItem(BaseModel):
    id: str
    user_id: str
    user_email: str
    challenge_id: str
    attempts: int
    is_verified: bool
    expires_at: datetime
    created_at: datetime
    last_sent_at: datetime


class AdminOTPRecordsResponse(BaseModel):
    items: List[AdminOTPRecordItem]
    total: int
    page: int
    page_size: int


class AdminSecurityMonitoringResponse(BaseModel):
    stats: AdminDashboardStats
    suspicious_ips: List[dict]
    recent_failures: List[AdminAuthLogItem]
