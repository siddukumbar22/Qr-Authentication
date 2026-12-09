"""Pydantic schemas for authentication, QR challenges, OTP verification, and sessions."""

from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, EmailStr, Field, field_validator


class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    mobile_number: str = Field(..., min_length=7, max_length=24)
    password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str = Field(..., min_length=8, max_length=128)

    @field_validator("confirm_password")
    @classmethod
    def passwords_match(cls, v: str, info):
        password = info.data.get("password")
        if password is not None and v != password:
            raise ValueError("Passwords do not match.")
        return v


class RegisterResponse(BaseModel):
    message: str
    user_id: str
    email: str


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)
    portal: Literal["user", "admin"] = "user"


class LoginResponse(BaseModel):
    message: str
    requires_qr: bool = True
    transaction_id: str
    masked_email: str
    user_name: str
    role: str


class QRGenerateResponse(BaseModel):
    challenge_id: str
    qr_image_base64: str
    expires_at: datetime
    expires_in_seconds: int
    status: str


class QRConfirmRequest(BaseModel):
    challenge_token: str = Field(..., min_length=16, max_length=256)


class QRConfirmResponse(BaseModel):
    message: str
    status: str
    masked_email: str
    otp_expires_in_seconds: int
    email_sent: bool = True


class QRStatusResponse(BaseModel):
    challenge_id: str
    status: str
    expires_at: datetime
    remaining_seconds: int
    otp_required: bool = False
    masked_email: Optional[str] = None
    otp_expires_at: Optional[datetime] = None
    otp_remaining_seconds: Optional[int] = None
    resend_cooldown_seconds: Optional[int] = None


class OTPVerifyRequest(BaseModel):
    challenge_id: str = Field(..., min_length=10, max_length=64)
    otp_code: str = Field(..., pattern=r"^\d{6}$")


class OTPVerifyResponse(BaseModel):
    message: str
    authenticated: bool
    user: "AuthUserOut"


class OTPResendRequest(BaseModel):
    challenge_id: str = Field(..., min_length=10, max_length=64)


class OTPResendResponse(BaseModel):
    message: str
    masked_email: str
    otp_expires_at: datetime
    otp_remaining_seconds: int
    resend_cooldown_seconds: int
    email_sent: bool = True


class AuthUserOut(BaseModel):
    id: str
    full_name: str
    email: str
    mobile_number: str
    role: str
    is_active: bool
    email_verified: bool
    created_at: datetime


class MessageResponse(BaseModel):
    message: str


class ForgotPasswordRequest(BaseModel):
    email: EmailStr
    portal: Literal["user", "admin"] = "user"


class ForgotPasswordResponse(BaseModel):
    message: str
    reset_id: str
    masked_email: str
    otp_expires_in_seconds: int
    resend_cooldown_seconds: int


class ForgotPasswordResendRequest(BaseModel):
    reset_id: str = Field(..., min_length=10, max_length=64)


class ForgotPasswordVerifyOtpRequest(BaseModel):
    reset_id: str = Field(..., min_length=10, max_length=64)
    otp_code: str = Field(..., pattern=r"^\d{6}$")


class ForgotPasswordVerifyOtpResponse(BaseModel):
    message: str
    verified: bool
    reset_token: str


class ForgotPasswordResetRequest(BaseModel):
    reset_id: str = Field(..., min_length=10, max_length=64)
    reset_token: str = Field(..., min_length=16, max_length=256)
    new_password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str = Field(..., min_length=8, max_length=128)

    @field_validator("confirm_password")
    @classmethod
    def new_passwords_match(cls, v: str, info):
        new_password = info.data.get("new_password")
        if new_password is not None and v != new_password:
            raise ValueError("New passwords do not match.")
        return v


OTPVerifyResponse.model_rebuild()
