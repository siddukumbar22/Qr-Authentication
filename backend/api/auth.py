"""Authentication routes: register, login, QR generate/confirm/status, OTP verify/resend, me, logout."""

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from api.deps import check_rate_limit, get_current_session_and_user, get_pending_transaction
from database.session import get_db
from models.entities import OTPVerification, QRChallenge, User, UserSession
from schemas.auth import (
    AuthUserOut,
    ForgotPasswordRequest,
    ForgotPasswordResendRequest,
    ForgotPasswordResetRequest,
    ForgotPasswordResponse,
    ForgotPasswordVerifyOtpRequest,
    ForgotPasswordVerifyOtpResponse,
    LoginRequest,
    LoginResponse,
    MessageResponse,
    OTPResendRequest,
    OTPResendResponse,
    OTPVerifyRequest,
    OTPVerifyResponse,
    QRConfirmRequest,
    QRConfirmResponse,
    QRGenerateResponse,
    QRStatusResponse,
    RegisterRequest,
    RegisterResponse,
)
from security.config import get_settings
from services.auth_service import (
    authenticate_credentials,
    complete_password_reset,
    create_authenticated_session,
    register_user,
    request_password_reset_otp,
    resend_password_reset_otp,
    revoke_session,
    verify_password_reset_otp,
)
from services.email_service import EmailDeliveryError
from services.otp_service import issue_otp_for_challenge, verify_otp_for_challenge
from services.qr_service import create_qr_challenge, ensure_utc, validate_and_consume_qr_challenge
from utils.sanitization import extract_client_ip, extract_user_agent, mask_email

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _to_user_out(user: User) -> AuthUserOut:
    return AuthUserOut(
        id=user.id,
        full_name=user.full_name,
        email=user.email,
        mobile_number=user.mobile_number,
        role=user.role,
        is_active=user.is_active,
        email_verified=user.email_verified,
        created_at=user.created_at,
    )


@router.post(
    "/register",
    response_model=RegisterResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(check_rate_limit("register", 10, 60))],
)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    err, code, user = register_user(
        db,
        full_name=payload.full_name,
        email=str(payload.email),
        mobile_number=payload.mobile_number,
        password=payload.password,
        ip_address=extract_client_ip(request),
        user_agent=extract_user_agent(request),
    )
    if err or not user:
        raise HTTPException(status_code=code, detail=err or "Registration failed.")
    return RegisterResponse(
        message="Account registered successfully. Please log in to continue.",
        user_id=user.id,
        email=user.email,
    )


@router.post(
    "/login",
    response_model=LoginResponse,
    dependencies=[Depends(check_rate_limit("login", 15, 60))],
)
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    settings = get_settings()
    err, code, user, tx_id, pending_tx_token = authenticate_credentials(
        db,
        email=str(payload.email),
        password=payload.password,
        portal=payload.portal,
        ip_address=extract_client_ip(request),
        user_agent=extract_user_agent(request),
    )
    if err or not user or not tx_id or not pending_tx_token:
        raise HTTPException(status_code=code, detail=err or "Authentication failed.")

    response.set_cookie(
        key="pending_auth_tx",
        value=pending_tx_token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        max_age=settings.PENDING_TX_EXPIRE_SECONDS,
        path="/",
    )

    return LoginResponse(
        message="Credentials verified. Proceed with QR authentication.",
        requires_qr=True,
        transaction_id=tx_id,
        masked_email=mask_email(user.email),
        user_name=user.full_name,
        role=user.role,
    )


@router.post(
    "/qr/generate",
    response_model=QRGenerateResponse,
    dependencies=[Depends(check_rate_limit("qr_generate", 15, 60))],
)
def generate_qr(
    request: Request,
    tx_ctx: tuple[User, dict] = Depends(get_pending_transaction),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    user, payload = tx_ctx
    challenge, qr_image_base64, _raw = create_qr_challenge(
        db,
        user=user,
        transaction_id=payload["tx_id"],
        ip_address=extract_client_ip(request),
        user_agent=extract_user_agent(request),
    )
    return QRGenerateResponse(
        challenge_id=challenge.id,
        qr_image_base64=qr_image_base64,
        expires_at=challenge.expires_at,
        expires_in_seconds=settings.QR_EXPIRE_SECONDS,
        status=challenge.status,
    )


@router.post(
    "/qr/confirm",
    response_model=QRConfirmResponse,
    dependencies=[Depends(check_rate_limit("qr_confirm", 20, 60))],
)
def confirm_qr(
    payload: QRConfirmRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    ip = extract_client_ip(request)
    ua = extract_user_agent(request)
    err, code, challenge = validate_and_consume_qr_challenge(
        db,
        challenge_token=payload.challenge_token,
        ip_address=ip,
        user_agent=ua,
    )
    if err or not challenge:
        raise HTTPException(status_code=code, detail=err or "QR validation failed.")

    user = db.query(User).filter(User.id == challenge.user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    try:
        otp_err, otp_code, _otp_rec = issue_otp_for_challenge(
            db,
            user=user,
            challenge=challenge,
            ip_address=ip,
            user_agent=ua,
            is_resend=False,
        )
    except EmailDeliveryError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    if otp_err:
        raise HTTPException(status_code=otp_code, detail=otp_err)

    settings = get_settings()
    return QRConfirmResponse(
        message="QR challenge verified. A 6-digit OTP has been sent to your registered email.",
        status=challenge.status,
        masked_email=mask_email(user.email),
        otp_expires_in_seconds=settings.OTP_EXPIRE_SECONDS,
        email_sent=True,
    )


@router.get("/qr/status/{challenge_id}", response_model=QRStatusResponse)
def get_qr_status(
    challenge_id: str,
    tx_ctx: tuple[User, dict] = Depends(get_pending_transaction),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    user, payload = tx_ctx
    challenge = (
        db.query(QRChallenge)
        .filter(
            QRChallenge.id == challenge_id,
            QRChallenge.user_id == user.id,
            QRChallenge.transaction_id == payload["tx_id"],
        )
        .first()
    )
    if not challenge:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="QR challenge not found.")

    now = datetime.now(timezone.utc)
    expires_at = ensure_utc(challenge.expires_at)
    remaining = max(0, int((expires_at - now).total_seconds()))

    if challenge.status == "pending" and remaining == 0:
        challenge.status = "expired"
        db.commit()

    otp_required = challenge.status == "verified"
    otp_expires_at = None
    otp_remaining = None
    resend_cooldown = None

    if otp_required:
        latest_otp = (
            db.query(OTPVerification)
            .filter(OTPVerification.challenge_id == challenge.id, OTPVerification.user_id == user.id)
            .order_by(OTPVerification.created_at.desc())
            .first()
        )
        if latest_otp:
            otp_exp = ensure_utc(latest_otp.expires_at)
            otp_expires_at = otp_exp
            otp_remaining = max(0, int((otp_exp - now).total_seconds()))
            elapsed_since_send = (now - ensure_utc(latest_otp.last_sent_at)).total_seconds()
            resend_cooldown = max(0, int(settings.OTP_RESEND_COOLDOWN_SECONDS - elapsed_since_send))

    return QRStatusResponse(
        challenge_id=challenge.id,
        status=challenge.status,
        expires_at=expires_at,
        remaining_seconds=remaining,
        otp_required=otp_required,
        masked_email=mask_email(user.email) if otp_required else None,
        otp_expires_at=otp_expires_at,
        otp_remaining_seconds=otp_remaining,
        resend_cooldown_seconds=resend_cooldown,
    )


@router.post(
    "/otp/verify",
    response_model=OTPVerifyResponse,
    dependencies=[Depends(check_rate_limit("otp_verify", 20, 60))],
)
def verify_otp(
    payload: OTPVerifyRequest,
    request: Request,
    response: Response,
    tx_ctx: tuple[User, dict] = Depends(get_pending_transaction),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    user, tx_payload = tx_ctx
    challenge = (
        db.query(QRChallenge)
        .filter(
            QRChallenge.id == payload.challenge_id,
            QRChallenge.user_id == user.id,
            QRChallenge.transaction_id == tx_payload["tx_id"],
        )
        .first()
    )
    if not challenge:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Authentication challenge not found.")

    ip = extract_client_ip(request)
    ua = extract_user_agent(request)
    err, code = verify_otp_for_challenge(
        db,
        user=user,
        challenge=challenge,
        otp_code=payload.otp_code,
        ip_address=ip,
        user_agent=ua,
    )
    if err:
        raise HTTPException(status_code=code, detail=err)

    _session, raw_session_token, csrf_token = create_authenticated_session(
        db,
        user=user,
        ip_address=ip,
        user_agent=ua,
    )

    max_age = settings.SESSION_EXPIRE_HOURS * 3600
    response.set_cookie(
        key="session_id",
        value=raw_session_token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        max_age=max_age,
        path="/",
    )
    response.set_cookie(
        key="csrf_token",
        value=csrf_token,
        httponly=False,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        max_age=max_age,
        path="/",
    )
    response.delete_cookie(key="pending_auth_tx", path="/")

    return OTPVerifyResponse(
        message="Authentication successful.",
        authenticated=True,
        user=_to_user_out(user),
    )


@router.post(
    "/otp/resend",
    response_model=OTPResendResponse,
    dependencies=[Depends(check_rate_limit("otp_resend", 10, 60))],
)
def resend_otp(
    payload: OTPResendRequest,
    request: Request,
    tx_ctx: tuple[User, dict] = Depends(get_pending_transaction),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    user, tx_payload = tx_ctx
    challenge = (
        db.query(QRChallenge)
        .filter(
            QRChallenge.id == payload.challenge_id,
            QRChallenge.user_id == user.id,
            QRChallenge.transaction_id == tx_payload["tx_id"],
        )
        .first()
    )
    if not challenge:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Authentication challenge not found.")
    if challenge.status != "verified":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="QR challenge must be verified first.")

    try:
        err, code, otp_record = issue_otp_for_challenge(
            db,
            user=user,
            challenge=challenge,
            ip_address=extract_client_ip(request),
            user_agent=extract_user_agent(request),
            is_resend=True,
        )
    except EmailDeliveryError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    if err or not otp_record:
        raise HTTPException(status_code=code, detail=err or "Could not resend OTP.")

    return OTPResendResponse(
        message="A new 6-digit OTP has been sent to your registered email.",
        masked_email=mask_email(user.email),
        otp_expires_at=otp_record.expires_at,
        otp_remaining_seconds=settings.OTP_EXPIRE_SECONDS,
        resend_cooldown_seconds=settings.OTP_RESEND_COOLDOWN_SECONDS,
        email_sent=True,
    )


@router.get("/me", response_model=AuthUserOut)
def get_me(ctx: tuple[UserSession, User] = Depends(get_current_session_and_user)):
    return _to_user_out(ctx[1])


@router.post("/logout", response_model=MessageResponse)
def logout(
    request: Request,
    response: Response,
    ctx: tuple[UserSession, User] = Depends(get_current_session_and_user),
    db: Session = Depends(get_db),
):
    session, user = ctx
    revoke_session(
        db,
        session=session,
        user=user,
        ip_address=extract_client_ip(request),
        user_agent=extract_user_agent(request),
    )
    response.delete_cookie(key="session_id", path="/")
    response.delete_cookie(key="csrf_token", path="/")
    response.delete_cookie(key="pending_auth_tx", path="/")
    return MessageResponse(message="Logged out successfully.")


@router.post(
    "/forgot-password",
    response_model=ForgotPasswordResponse,
    dependencies=[Depends(check_rate_limit("forgot_password", 5, 60))],
)
def forgot_password_request(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    settings = get_settings()
    try:
        err, code, reset_rec, user = request_password_reset_otp(
            db,
            email=str(payload.email),
            portal=payload.portal,
            ip_address=extract_client_ip(request),
            user_agent=extract_user_agent(request),
        )
    except EmailDeliveryError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    if err or not reset_rec or not user:
        raise HTTPException(status_code=code, detail=err or "Could not send password reset OTP.")

    return ForgotPasswordResponse(
        message="A 6-digit password reset OTP has been sent to your registered email.",
        reset_id=reset_rec.id,
        masked_email=mask_email(user.email),
        otp_expires_in_seconds=settings.OTP_EXPIRE_SECONDS,
        resend_cooldown_seconds=settings.OTP_RESEND_COOLDOWN_SECONDS,
    )


@router.post(
    "/forgot-password/resend",
    response_model=ForgotPasswordResponse,
    dependencies=[Depends(check_rate_limit("forgot_password_resend", 5, 60))],
)
def forgot_password_resend(
    payload: ForgotPasswordResendRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    settings = get_settings()
    try:
        err, code, reset_rec, user = resend_password_reset_otp(
            db,
            reset_id=payload.reset_id,
            ip_address=extract_client_ip(request),
            user_agent=extract_user_agent(request),
        )
    except EmailDeliveryError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    if err or not reset_rec or not user:
        raise HTTPException(status_code=code, detail=err or "Could not resend password reset OTP.")

    return ForgotPasswordResponse(
        message="A new 6-digit password reset OTP has been sent to your registered email.",
        reset_id=reset_rec.id,
        masked_email=mask_email(user.email),
        otp_expires_in_seconds=settings.OTP_EXPIRE_SECONDS,
        resend_cooldown_seconds=settings.OTP_RESEND_COOLDOWN_SECONDS,
    )


@router.post(
    "/forgot-password/verify-otp",
    response_model=ForgotPasswordVerifyOtpResponse,
    dependencies=[Depends(check_rate_limit("forgot_password_verify", 15, 60))],
)
def forgot_password_verify_otp(
    payload: ForgotPasswordVerifyOtpRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    err, code, reset_token = verify_password_reset_otp(
        db,
        reset_id=payload.reset_id,
        otp_code=payload.otp_code,
        ip_address=extract_client_ip(request),
        user_agent=extract_user_agent(request),
    )
    if err or not reset_token:
        raise HTTPException(status_code=code, detail=err or "OTP verification failed.")

    return ForgotPasswordVerifyOtpResponse(
        message="OTP verified. Please enter your new password.",
        verified=True,
        reset_token=reset_token,
    )


@router.post(
    "/forgot-password/reset",
    response_model=MessageResponse,
    dependencies=[Depends(check_rate_limit("forgot_password_reset", 10, 60))],
)
def forgot_password_reset(
    payload: ForgotPasswordResetRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    err, code = complete_password_reset(
        db,
        reset_id=payload.reset_id,
        reset_token=payload.reset_token,
        new_password=payload.new_password,
        confirm_password=payload.confirm_password,
        ip_address=extract_client_ip(request),
        user_agent=extract_user_agent(request),
    )
    if err:
        raise HTTPException(status_code=code, detail=err)

    return MessageResponse(message="Password has been reset successfully. You can now log in with your new password.")
