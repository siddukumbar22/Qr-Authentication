"""Pydantic schemas for user profile, security overview, devices, and login history."""

from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, Field


class UserProfileResponse(BaseModel):
    id: str
    full_name: str
    email: str
    mobile_number: str
    role: str
    is_active: bool
    email_verified: bool
    created_at: datetime
    last_successful_login: Optional[datetime] = None
    total_login_attempts: int
    successful_logins: int
    failed_login_attempts: int
    active_sessions_count: int


class UserProfileUpdateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    mobile_number: str = Field(..., min_length=7, max_length=24)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str = Field(..., min_length=8, max_length=128)


class LoginHistoryItem(BaseModel):
    id: str
    event_type: str
    status: str
    failure_reason: Optional[str] = None
    ip_address: Optional[str] = None
    user_agent: Optional[str] = None
    created_at: datetime


class LoginHistoryResponse(BaseModel):
    items: List[LoginHistoryItem]
    total: int
    page: int
    page_size: int


class DeviceSessionItem(BaseModel):
    id: str
    ip_address: Optional[str] = None
    user_agent: Optional[str] = None
    created_at: datetime
    expires_at: datetime
    revoked_at: Optional[datetime] = None
    is_current: bool
    is_active: bool


class DeviceSessionListResponse(BaseModel):
    sessions: List[DeviceSessionItem]
